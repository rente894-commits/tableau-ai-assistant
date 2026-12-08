"""v2: 직접 만든 도구 대신 Tableau 공식 MCP 서버(@tableau/mcp-server)의 도구를 쓰는 에이전트.

서버가 시작될 때 MCP 클라이언트를 하나 만들고 모든 요청이 공유함(PAT 한 개).
실행: python app_mcp.py
"""

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent

import settings
from agent import MCP_STEP_MESSAGES, AskRequest, build_messages, get_llm, limit_calls, stream_agent
from web import add_open_session_routes, create_app

logger = logging.getLogger("assistant")

USED_TOOLS = ("list-datasources", "get-datasource-metadata", "query-datasource")


def find_mcp_entry() -> Path:
    """로컬에 설치된 @tableau/mcp-server의 실행 파일을 찾음."""
    if settings.TABLEAU_MCP_ENTRY_JS:
        candidates = [Path(settings.TABLEAU_MCP_ENTRY_JS)]
    else:
        relative = Path("node_modules", "@tableau", "mcp-server", "build", "index.js")
        candidates = [settings.BASE_DIR / relative, settings.BASE_DIR.parent / relative]

    for path in candidates:
        if path.exists():
            return path
    tried = "\n".join(f"  - {p}" for p in candidates)
    raise RuntimeError(
        f"Tableau MCP 서버 파일을 찾지 못했습니다.\n{tried}\n"
        "프로젝트 루트에서 npm install을 실행하거나 TABLEAU_MCP_ENTRY_JS에 경로를 지정하세요."
    )


def mcp_config() -> dict:
    if settings.TABLEAU_MCP_URL:
        return {"tableau": {"transport": "http", "url": settings.TABLEAU_MCP_URL}}

    # Windows에서는 npx를 asyncio 서브프로세스로 띄우면 조용히 실패하는 경우가 있어
    # node로 build/index.js를 직접 실행함.
    return {"tableau": {
        "transport": "stdio",
        "command": "node",
        "args": [str(find_mcp_entry())],
        # env를 넘기면 부모 프로세스 환경을 상속하지 않으므로 os.environ을 기본으로 깔아 둠
        "env": {
            **os.environ,
            "SERVER": settings.TABLEAU_SERVER_URL,
            "SITE_NAME": settings.TABLEAU_SITE_NAME,
            "PAT_NAME": settings.TABLEAU_TOKEN_NAME,
            "PAT_VALUE": settings.TABLEAU_TOKEN_VALUE,
            "INCLUDE_TOOLS": ",".join(USED_TOOLS),
        },
    }}


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Tableau MCP 서버 연결 중")
    client = MultiServerMCPClient(mcp_config())
    tools = await client.get_tools()
    app.state.tools = [t for t in tools if t.name in USED_TOOLS]
    logger.info("MCP 도구: %s", [t.name for t in app.state.tools])
    yield


app = create_app(lifespan=lifespan)
add_open_session_routes(app)


@app.post("/ask")
async def ask(request: AskRequest, http_request: Request):
    logger.info("질문: %s | 데이터 원본: %s", request.message, request.context_datasources)
    try:
        llm = get_llm(request.provider)
    except ValueError as e:
        logger.error(e)
        return {"answer": "AI 모델 설정에 문제가 있습니다. 서버의 API 키를 확인하세요."}

    # 호출 횟수는 요청마다 따로 세야 하므로 query-datasource는 매번 새로 감쌈
    tools = [limit_calls(t) if t.name == "query-datasource" else t for t in app.state.tools]
    agent = create_react_agent(llm, tools)
    return StreamingResponse(
        stream_agent(agent, build_messages(request), MCP_STEP_MESSAGES, http_request),
        media_type="text/event-stream",
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=settings.BACKEND_HOST, port=settings.BACKEND_PORT)
