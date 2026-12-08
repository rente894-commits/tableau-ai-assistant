"""v1 ~ v3가 함께 쓰는 에이전트 코드.

- 시스템 프롬프트와 LLM 생성
- 도구 호출 제한과 캐시
- LangGraph 실행 이벤트를 SSE로 바꿔 보내는 스트리밍
"""

import json
import logging
import time
from typing import Dict, List, Optional

from fastapi import Request
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_core.tools import StructuredTool
from pydantic import BaseModel

import settings

logger = logging.getLogger("assistant")


class ChatMessage(BaseModel):
    role: str
    content: str


class AskRequest(BaseModel):
    message: str
    session_id: Optional[str] = None
    history: List[ChatMessage] = []
    context_datasources: List[str] = []
    selected_marks_context: str = ""
    provider: Optional[str] = "gemini-flash"


SYSTEM_PROMPT = """당신은 Tableau 데이터를 분석하는 분석가입니다.
지정된 데이터 원본을 바꾸지 말고, 주어진 데이터 안에서 원인을 찾으십시오.

[현재 대시보드]
- 데이터 원본 이름: {context_datasources}
- 사용자가 클릭한 값: {selected_marks_context}

[도구 사용 순서] 전체 3~4회 호출 안에서 끝내십시오.
1. `list-datasources`를 filter="name:eq:{context_datasources}"로 호출해 LUID를 찾습니다.
   filter는 부분 검색이 아니라 완전 일치 조건입니다.
2. `get-datasource-metadata`로 실제 필드명과 타입을 확인합니다. query-datasource보다 먼저 호출해야 합니다.
   응답에 parameters 목록이 있는지도 확인하십시오. `p_start_date`, `p_end_date`처럼 날짜나 기간 파라미터가 있으면
   값을 채우지 않을 때 결과가 0건이 되도록 만들어진 경우가 많습니다. 이런 파라미터가 있으면
   3단계 첫 호출부터 `query.parameters`에 값을 넣으십시오.
3. `query-datasource`로 실제 데이터를 조회합니다. 데이터가 반환된 호출은 최대 3회까지만 허용됩니다.
   빈 결과는 이 횟수에서 빠지지만 전체 시도 횟수에도 상한이 있습니다. 한도를 넘으면 안내 메시지만 돌아오며,
   그때는 더 시도하지 말고 지금까지 확보한 데이터로 결론을 내리십시오.
   - 인자: {{"datasourceLuid": "...", "query": {{"fields": [...], "filters": [...], "parameters": [...]}}}}
   - fields: {{"fieldCaption": "필드명", "function": "SUM"}} 형태. fieldCaption은 메타데이터 문자열과 정확히 같아야 합니다.
   - filters: 기본은 {{"field": {{"fieldCaption": "필드명"}}, "filterType": "SET", "values": [...]}} 형태입니다.
   - parameters: {{"parameterCaption": "파라미터명", "value": "값"}} 형태. 날짜 범위 파라미터는
     데이터가 확실히 있을 만큼 넓게(예: 2020-01-01 ~ 2030-12-31) 첫 호출부터 지정하십시오.

[데이터 조회 시 주의]
- 클릭한 값에 원본에 없는 가상 필드(예: 'Click Rate')가 있으면 filters에 넣지 마십시오.
- 대시보드 날짜 문자열은 메타데이터에 있는 날짜 필드 형식으로 바꿔 쓰고('12/1/2023' -> '2023-12-01'),
  원인 분석에는 원본 측정값(`Sales`, `Profit` 등)에 SUM을 걸어 사용하십시오.
- `Order ID`, `Customer Id`처럼 고유값이 수천 개인 필드는 차원으로 넣지 마십시오.
  `Category`, `Sub-Category` 수준의 차원을 쓰고, 날짜 흐름은 function: "MONTH" 등으로 집계하십시오.
- datetime 필드에서 특정 하루를 조건으로 걸 때는 SET 필터 대신 아래 형태를 쓰십시오.
  시분초가 포함된 필드는 SET 필터로 정확히 일치하지 않아 0건이 됩니다.
  {{"field": {{"fieldCaption": "필드명"}}, "filterType": "QUANTITATIVE_DATE", "quantitativeFilterType": "RANGE",
    "minDate": "2025-09-15", "maxDate": "2025-09-16"}}
  이미 월 단위 텍스트로 집계된 필드(예: YM)는 SET 필터를 그대로 씁니다.
- 빈 결과({{"data": []}})가 나오면 다른 필드 조합을 시도하기 전에 파라미터를 채웠는지부터 확인하십시오.

[출력 규칙]
1. HTML <div>, <script> 태그는 쓰지 않습니다. 마크다운 제목은 ##, ### 까지만 씁니다.
2. 한국어 설명을 먼저 쓰고, 그 아래 Chart.js 설정 JSON을 ```json 코드블록에 넣습니다.
3. 도구가 돌려준 실제 값만 사용하고 데이터를 만들어내지 않습니다.

[추가 차트 타입] 기본 bar/line/pie/doughnut/radar/scatter/bubble 외에 데이터에 더 맞으면 사용합니다.
- sankey(흐름): {{"type":"sankey","data":{{"datasets":[{{"data":[{{"from":"A","to":"B","flow":120}}]}}]}}}}
- treemap(구성비): {{"type":"treemap","data":{{"datasets":[{{"tree":[{{"category":"A","value":500}}],"key":"value","groups":["category"]}}]}}}}
- matrix(히트맵): {{"type":"matrix","data":{{"datasets":[{{"data":[{{"x":"월","y":"오전","v":42}}]}}]}}}}
- boxplot/violin(분포, 이상치): {{"type":"boxplot","data":{{"labels":["A","B"],"datasets":[{{"data":[[12,15,30],[8,9,11]]}}]}}}}
- annotation 플러그인: 평균선 같은 보조선은 `options.plugins.annotation.annotations`
- datalabels 플러그인: 기본은 꺼져 있습니다. 수치를 표시할 차트에만 `options.plugins.datalabels.display: true`

[후속 질문] 답변 끝에 방금 조회한 필드와 기간을 활용한 구체적인 후속 질문 2개를 아래 형식으로 붙입니다.
"더 알려줘" 같은 일반적인 질문은 쓰지 않습니다.
```suggestions
["질문1", "질문2"]
```
"""

DATASOURCE_HINT = (
    "[참고: 대시보드에서 확인된 데이터 원본 이름은 {names} 입니다. "
    "list-datasources를 filter=\"name:eq:<데이터원본이름>\"으로 호출해 LUID를 찾은 뒤 "
    "바로 get-datasource-metadata로 넘어가십시오.]\n"
)

# MCP 도구별로 화면 진행 로그에 보여줄 문구
MCP_STEP_MESSAGES = {
    "list-datasources": {
        "start": "데이터 원본을 찾는 중입니다.",
        "end": "데이터 원본을 찾았습니다.",
    },
    "get-datasource-metadata": {
        "start": "필드 구성(차원, 측정값)을 확인하는 중입니다.",
        "end": "필드 구성을 확인했습니다.",
    },
    "query-datasource": {
        "start": "VizQL Data Service로 데이터를 조회하는 중입니다.",
        "end": "조회 결과를 받았습니다.",
    },
}

QUERY_MAX_CALLS = 3
QUERY_MAX_ATTEMPTS = 6
QUERY_LIMIT_MESSAGE = (
    "query-datasource 호출 한도를 넘었습니다. 더 호출해도 실행되지 않습니다. "
    "지금까지 조회한 데이터로 결론과 Chart.js 설정을 작성해 답변을 마무리하십시오."
)


def get_llm(provider: Optional[str]):
    from langchain_google_genai import ChatGoogleGenerativeAI

    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY가 설정되지 않았습니다. backend/.env를 확인하세요.")
    model = settings.GEMINI_MODEL_PRO if provider == "gemini-pro" else settings.GEMINI_MODEL_FLASH
    return ChatGoogleGenerativeAI(model=model, google_api_key=settings.GEMINI_API_KEY, temperature=0)


def build_messages(request: AskRequest, system_prompt: str = SYSTEM_PROMPT, hint: str = DATASOURCE_HINT) -> list:
    datasources = ", ".join(request.context_datasources) if request.context_datasources else "알 수 없음"
    marks = request.selected_marks_context or "선택된 값 없음 (전체 데이터 기준)"

    messages = [SystemMessage(content=system_prompt.format(
        context_datasources=datasources,
        selected_marks_context=marks,
    ))]
    for msg in request.history:
        if msg.role == "user":
            messages.append(HumanMessage(content=msg.content))
        elif msg.role == "assistant":
            messages.append(AIMessage(content=msg.content))

    prefix = hint.format(names=request.context_datasources) if request.context_datasources else ""
    messages.append(HumanMessage(content=prefix + request.message))
    return messages


def is_empty_result(content) -> bool:
    """조회 결과가 비어 있는지 판단함. 빈 결과는 호출 횟수 제한에서 빼기 위해 사용."""
    text = content
    if isinstance(content, list):
        text = " ".join(c.get("text", "") if isinstance(c, dict) else str(c) for c in content)
    if not text or not str(text).strip():
        return True
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        return False
    if isinstance(parsed, list):
        return len(parsed) == 0
    if isinstance(parsed, dict) and isinstance(parsed.get("data"), list):
        return len(parsed["data"]) == 0
    return False


def _copy_tool(tool, coroutine) -> StructuredTool:
    return StructuredTool(
        name=tool.name,
        description=tool.description,
        args_schema=tool.args_schema,
        coroutine=coroutine,
        response_format=getattr(tool, "response_format", "content"),
        handle_tool_error=getattr(tool, "handle_tool_error", True),
    )


def limit_calls(tool, max_calls: int = QUERY_MAX_CALLS, max_attempts: int = QUERY_MAX_ATTEMPTS,
                limit_message: str = QUERY_LIMIT_MESSAGE) -> StructuredTool:
    """도구 호출 횟수를 코드에서 제한함.

    프롬프트의 횟수 제한만으로는 모델이 재시도를 멈추지 않는 경우가 있어서 두 가지를 셈.
    - 데이터가 반환된 호출: max_calls까지
    - 빈 결과를 포함한 전체 시도: max_attempts까지
    필터 실수로 빈 결과가 나온 시도는 첫 번째 횟수에서 빼되, 무한 재시도는 두 번째 상한으로 막음.
    요청마다 새로 감싸야 횟수가 요청 사이에 공유되지 않음.
    """
    response_format = getattr(tool, "response_format", "content")
    counts = {"data": 0, "attempts": 0}

    async def run(*args, **kwargs):
        counts["attempts"] += 1
        if counts["data"] >= max_calls or counts["attempts"] > max_attempts:
            logger.info("%s 호출 차단 (데이터 %d/%d, 시도 %d/%d)",
                        tool.name, counts["data"], max_calls, counts["attempts"], max_attempts)
            return (limit_message, None) if response_format == "content_and_artifact" else limit_message

        result = await tool.coroutine(*args, **kwargs)
        content = result[0] if response_format == "content_and_artifact" else result
        if not is_empty_result(content):
            counts["data"] += 1
        return result

    return _copy_tool(tool, run)


def cache_results(tool, cache: Dict[str, object]) -> StructuredTool:
    """인자가 같으면 결과도 같은 도구(데이터 원본 목록, 메타데이터)는 세션 안에서 재사용함.
    같은 데이터 원본에 대해 질문할 때마다 두 도구를 다시 부르던 시간을 줄임."""

    async def run(*args, **kwargs):
        key = f"{tool.name}:{json.dumps(kwargs, sort_keys=True, default=str)}"
        if key in cache:
            logger.info("%s 캐시 사용", tool.name)
            return cache[key]
        result = await tool.coroutine(*args, **kwargs)
        cache[key] = result
        return result

    return _copy_tool(tool, run)


def _text_of(content) -> str:
    if isinstance(content, list):
        return "".join(c.get("text", "") if isinstance(c, dict) else str(c) for c in content)
    return str(content)


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


async def stream_agent(agent, messages: list, step_messages: Dict[str, Dict[str, str]],
                       http_request: Optional[Request] = None, recursion_limit: int = 20,
                       numbered_tools: tuple = ("query-datasource",)):
    """에이전트 실행 과정을 SSE 이벤트로 보냄.

    step: 진행 로그, answer_chunk: 답변 스트리밍, answer: 최종 답변, error: 오류
    """
    started = time.time()
    final_text = ""
    call_count: Dict[str, int] = {}

    def elapsed() -> float:
        return round(time.time() - started, 1)

    try:
        yield _sse({"type": "step", "content": "질문을 읽고 조회 계획을 세우는 중입니다.", "elapsed": 0})

        async for event in agent.astream_events(
            {"messages": messages}, version="v2", config={"recursion_limit": recursion_limit}
        ):
            # 사용자가 창을 닫으면 다음 단계로 넘어가지 않음 (불필요한 호출과 과금 방지)
            if http_request is not None and await http_request.is_disconnected():
                logger.info("클라이언트 연결 종료, 실행 중단 (%.1fs)", elapsed())
                return

            kind = event["event"]

            if kind == "on_tool_start":
                name = event["name"]
                call_count[name] = call_count.get(name, 0) + 1
                args = event.get("data", {}).get("input")
                logger.info("도구 시작 %s #%d args=%s", name, call_count[name], args)

                text = step_messages.get(name, {}).get("start", f"{name} 실행 중입니다.")
                if name in numbered_tools:
                    text += f" ({call_count[name]}번째 조회)"
                try:
                    debug = json.loads(json.dumps(args, default=str))
                except (TypeError, ValueError):
                    debug = None
                yield _sse({"type": "step", "content": text, "elapsed": elapsed(), "debug": debug})

            elif kind == "on_tool_end":
                name = event["name"]
                logger.info("도구 종료 %s #%d", name, call_count.get(name, 1))
                text = step_messages.get(name, {}).get("end", f"{name} 완료")
                if name in numbered_tools:
                    text += f" ({call_count.get(name, 1)}번째 조회)"
                yield _sse({"type": "step", "content": text, "elapsed": elapsed()})

            elif kind == "on_chat_model_stream":
                chunk = event["data"]["chunk"]
                if not getattr(chunk, "tool_calls", None) and chunk.content:
                    text = _text_of(chunk.content)
                    if text:
                        final_text += text
                        yield _sse({"type": "answer_chunk", "content": text})

            elif kind == "on_chain_end" and not final_text.strip():
                # 스트리밍 청크가 오지 않은 경우 마지막 메시지에서 답변을 꺼냄
                output = event["data"].get("output", {})
                if isinstance(output, dict) and output.get("messages"):
                    last = output["messages"][-1]
                    if isinstance(last, AIMessage) and last.content:
                        final_text = _text_of(last.content)

        logger.info("응답 완료 (%.1fs)", elapsed())
        yield _sse({"type": "answer", "content": final_text, "elapsed": elapsed()})

    except Exception:
        logger.exception("에이전트 실행 실패 (%.1fs)", elapsed())
        yield _sse({"type": "error", "content": "서버에서 오류가 발생했습니다.", "elapsed": elapsed()})
