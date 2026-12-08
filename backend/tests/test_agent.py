import asyncio
import json
import sys
from pathlib import Path

from langchain_core.tools import StructuredTool
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from agent import AskRequest, ChatMessage, build_messages, cache_results, is_empty_result, limit_calls  # noqa: E402


class Args(BaseModel):
    q: str = ""


def make_tool(name, responses):
    """호출될 때마다 responses를 차례로 돌려주는 가짜 도구."""
    calls = []

    async def run(q: str = ""):
        calls.append(q)
        return responses[min(len(calls) - 1, len(responses) - 1)]

    tool = StructuredTool(name=name, description="test", args_schema=Args, coroutine=run)
    return tool, calls


def run(coro):
    return asyncio.run(coro)


def test_is_empty_result():
    assert is_empty_result("")
    assert is_empty_result('{"data": []}')
    assert is_empty_result("[]")
    assert is_empty_result([{"type": "text", "text": '{"data": []}'}])
    assert not is_empty_result('{"data": [{"Sales": 10}]}')
    assert not is_empty_result("결과 없음")


def test_limit_calls_counts_only_non_empty_results():
    data = json.dumps({"data": [{"Sales": 1}]})
    tool, calls = make_tool("query-datasource", [data])
    limited = limit_calls(tool, max_calls=2, max_attempts=10, limit_message="LIMIT")

    assert run(limited.coroutine(q="a")) == data
    assert run(limited.coroutine(q="b")) == data
    assert run(limited.coroutine(q="c")) == "LIMIT"
    assert len(calls) == 2


def test_limit_calls_stops_endless_empty_retries():
    tool, calls = make_tool("query-datasource", ['{"data": []}'])
    limited = limit_calls(tool, max_calls=3, max_attempts=4, limit_message="LIMIT")

    results = [run(limited.coroutine(q=str(i))) for i in range(6)]
    assert results[:4] == ['{"data": []}'] * 4
    assert results[4:] == ["LIMIT", "LIMIT"]
    assert len(calls) == 4


def test_cache_results_reuses_same_arguments():
    tool, calls = make_tool("get-datasource-metadata", ["meta"])
    cache = {}
    cached = cache_results(tool, cache)

    assert run(cached.coroutine(q="ds1")) == "meta"
    assert run(cached.coroutine(q="ds1")) == "meta"
    assert run(cached.coroutine(q="ds2")) == "meta"
    assert calls == ["ds1", "ds2"]


def test_build_messages_adds_history_and_hint():
    request = AskRequest(
        message="12월 매출이 왜 줄었나요?",
        history=[ChatMessage(role="user", content="안녕"), ChatMessage(role="assistant", content="네")],
        context_datasources=["Superstore"],
    )
    messages = build_messages(request)

    assert len(messages) == 4
    assert "Superstore" in messages[0].content
    assert messages[-1].content.endswith("12월 매출이 왜 줄었나요?")
    assert "Superstore" in messages[-1].content


class FakeChunk:
    def __init__(self, content):
        self.content = content
        self.tool_calls = None


class FakeAgent:
    """LangGraph astream_events 형태의 이벤트를 흉내 냄."""

    async def astream_events(self, inputs, version, config):
        yield {"event": "on_tool_start", "name": "query-datasource", "data": {"input": {"q": "x"}}}
        yield {"event": "on_tool_end", "name": "query-datasource", "data": {}}
        yield {"event": "on_chat_model_stream", "name": "llm", "data": {"chunk": FakeChunk("매출이 ")}}
        yield {"event": "on_chat_model_stream", "name": "llm", "data": {"chunk": FakeChunk("줄었습니다.")}}


def test_stream_agent_event_order():
    from agent import MCP_STEP_MESSAGES, stream_agent

    async def collect():
        return [json.loads(line[len("data: "):]) async for line in stream_agent(FakeAgent(), [], MCP_STEP_MESSAGES)]

    events = run(collect())
    assert [e["type"] for e in events] == ["step", "step", "step", "answer_chunk", "answer_chunk", "answer"]
    assert "1번째 조회" in events[1]["content"]
    assert events[1]["debug"] == {"q": "x"}
    assert events[-1]["content"] == "매출이 줄었습니다."
