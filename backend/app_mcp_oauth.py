"""v3: 대시보드를 보는 사용자 각자의 Tableau 권한으로 조회하는 버전.

v2는 서비스 계정(PAT) 하나를 모든 사용자가 공유했음. v3는 사용자(세션)마다
Tableau MCP 서버에 OAuth 2.1로 따로 로그인하고, 그 사람의 권한으로 만들어진 MCP 도구를 사용함.

흐름
1. 확장 프로그램이 /session/start 호출
2. 토큰이 없으면 auth_url을 돌려주고, 프런트엔드가 새 창으로 Tableau 로그인
3. 로그인 후 /oauth/callback/{session_id}로 돌아오면 세션의 MCP 도구가 준비됨
4. 이후 /ask는 그 세션의 도구로 실행

Tableau MCP 서버 실행 예시 (PAT 관련 값은 넣지 않음)
    SERVER=https://your-tableau-server.com
    SITE_NAME=your_site
    TRANSPORT=http
    PORT=3927
    OAUTH_ISSUER=http://127.0.0.1:3927
    INCLUDE_TOOLS=list-datasources,get-datasource-metadata,query-datasource
    node node_modules/@tableau/mcp-server/build/index.js

실행: python app_mcp_oauth.py
"""

import asyncio
import html
import logging
import time
import uuid
from typing import Dict, Optional

from fastapi import HTTPException, Query, Request
from fastapi.responses import HTMLResponse, StreamingResponse
from langchain_mcp_adapters.client import MultiServerMCPClient
from langgraph.prebuilt import create_react_agent
from mcp.client.auth.oauth2 import OAuthClientProvider, TokenStorage
from mcp.shared.auth import OAuthClientInformationFull, OAuthClientMetadata, OAuthToken

import settings
from agent import (MCP_STEP_MESSAGES, AskRequest, build_messages, cache_results, get_llm,
                   limit_calls, stream_agent)
from web import create_app

logger = logging.getLogger("assistant")

TABLEAU_MCP_URL = settings.TABLEAU_MCP_URL or "http://127.0.0.1:3927/tableau-mcp"
USED_TOOLS = ("list-datasources", "get-datasource-metadata", "query-datasource")
CACHED_TOOLS = ("list-datasources", "get-datasource-metadata")

# 로그인을 끝내지 않은 세션은 10분, 로그인한 세션은 마지막 사용 후 8시간이 지나면 정리함
PENDING_TTL = 10 * 60
READY_TTL = 8 * 60 * 60
CLEANUP_INTERVAL = 5 * 60
OAUTH_TIMEOUT = 300.0

app = create_app()


class MemoryTokenStorage(TokenStorage):
    """세션별 OAuth 토큰 저장소. 서버를 재시작하면 로그인이 풀림(운영에서는 Redis 등으로 교체)."""

    def __init__(self):
        self._tokens: Optional[OAuthToken] = None
        self._client_info: Optional[OAuthClientInformationFull] = None

    async def get_tokens(self) -> Optional[OAuthToken]:
        return self._tokens

    async def set_tokens(self, tokens: OAuthToken) -> None:
        self._tokens = tokens

    async def get_client_info(self) -> Optional[OAuthClientInformationFull]:
        return self._client_info

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        self._client_info = client_info


class Session:
    """대시보드를 보는 사용자 한 명의 로그인 상태와 MCP 도구."""

    def __init__(self, session_id: str):
        self.id = session_id
        self.status = "initializing"  # initializing | auth_required | ready | error
        self.auth_url: Optional[str] = None
        self.error: Optional[str] = None
        self.tools = None
        self.tool_cache: Dict[str, object] = {}
        self.storage = MemoryTokenStorage()
        self.last_used = time.time()
        self._code_received = asyncio.Event()
        self._code: Optional[str] = None
        self._state: Optional[str] = None

    def touch(self) -> None:
        self.last_used = time.time()

    def to_dict(self) -> dict:
        return {"session_id": self.id, "status": self.status, "auth_url": self.auth_url, "error": self.error}

    async def on_redirect(self, auth_url: str) -> None:
        # 서버에서는 브라우저를 열 수 없으므로 URL만 저장하고, 프런트엔드가 새 창으로 염
        self.auth_url = auth_url
        self.status = "auth_required"
        logger.info("세션 %s 로그인 필요", self.id)

    async def wait_for_code(self):
        # /oauth/callback 이 호출될 때까지 기다림
        await self._code_received.wait()
        return self._code, self._state

    def receive_code(self, code: str, state: Optional[str]) -> None:
        self._code, self._state = code, state
        self._code_received.set()


SESSIONS: Dict[str, Session] = {}


def cleanup_sessions() -> None:
    now = time.time()
    expired = [
        sid for sid, s in SESSIONS.items()
        if (s.status != "ready" and now - s.last_used > PENDING_TTL)
        or (s.status == "ready" and now - s.last_used > READY_TTL)
    ]
    for sid in expired:
        del SESSIONS[sid]
    if expired:
        logger.info("만료 세션 %d개 정리", len(expired))


async def cleanup_loop():
    while True:
        await asyncio.sleep(CLEANUP_INTERVAL)
        try:
            cleanup_sessions()
        except Exception:
            logger.exception("세션 정리 실패")


@app.on_event("startup")
async def start_cleanup():
    asyncio.create_task(cleanup_loop())


async def connect(session: Session) -> None:
    """세션 전용 OAuth 정보로 MCP 서버에 연결함.
    토큰이 없으면 로그인이 끝날 때까지(최대 OAUTH_TIMEOUT초) 여기서 기다림."""
    try:
        # 세션마다 redirect_uri를 다르게 등록해서(RFC 7591), 콜백 경로만 보고 어느 세션인지 알 수 있게 함
        metadata = OAuthClientMetadata(
            redirect_uris=[f"{settings.BACKEND_PUBLIC_URL}/oauth/callback/{session.id}"],
            client_name="Tableau AI Assistant",
            grant_types=["authorization_code", "refresh_token"],
            response_types=["code"],
        )
        auth = OAuthClientProvider(
            server_url=TABLEAU_MCP_URL,
            client_metadata=metadata,
            storage=session.storage,
            redirect_handler=session.on_redirect,
            callback_handler=session.wait_for_code,
            timeout=OAUTH_TIMEOUT,
        )
        client = MultiServerMCPClient({"tableau": {"transport": "http", "url": TABLEAU_MCP_URL, "auth": auth}})
        tools = await client.get_tools()

        session.tools = [t for t in tools if t.name in USED_TOOLS]
        session.status = "ready"
        session.auth_url = None
        logger.info("세션 %s 로그인 완료, 도구 %s", session.id, [t.name for t in session.tools])
    except Exception as e:
        session.status = "error"
        session.error = str(e)
        logger.warning("세션 %s 연결 실패: %s", session.id, e)


@app.post("/session/start")
async def start_session():
    session = Session(str(uuid.uuid4()))
    SESSIONS[session.id] = session
    asyncio.create_task(connect(session))

    # 첫 응답에 auth_url을 담아 보내기 위해 최대 5초 기다림
    for _ in range(50):
        if session.auth_url or session.status in ("ready", "error"):
            break
        await asyncio.sleep(0.1)
    return session.to_dict()


@app.get("/session/status")
async def session_status(session_id: str = Query(...)):
    session = SESSIONS.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="세션이 없습니다. 확장 프로그램을 새로고침하세요.")
    session.touch()
    return session.to_dict()


@app.get("/oauth/callback/{session_id}")
async def oauth_callback(session_id: str, code: Optional[str] = None,
                         state: Optional[str] = None, error: Optional[str] = None):
    session = SESSIONS.get(session_id)
    if not session:
        return HTMLResponse("<h3>세션이 없습니다. 확장 프로그램을 새로고침한 뒤 다시 시도하세요.</h3>", status_code=404)
    if error:
        session.status = "error"
        session.error = error
        return HTMLResponse(f"<h3>로그인에 실패했습니다: {html.escape(error)}</h3><p>창을 닫고 다시 시도하세요.</p>")
    if not code:
        return HTMLResponse("<h3>인증 코드가 없습니다.</h3>", status_code=400)

    session.receive_code(code, state)
    return HTMLResponse(
        "<h3>Tableau 로그인이 끝났습니다.</h3><p>대시보드로 돌아가면 자동으로 이어집니다.</p>"
        "<script>setTimeout(() => window.close(), 1500);</script>"
    )


@app.post("/ask")
async def ask(request: AskRequest, http_request: Request):
    session = SESSIONS.get(request.session_id or "")
    if not session:
        raise HTTPException(status_code=401, detail="세션이 없습니다. 다시 로그인하세요.")
    if session.status == "auth_required":
        raise HTTPException(status_code=401, detail="Tableau 로그인이 아직 끝나지 않았습니다.")
    if session.status == "error":
        raise HTTPException(status_code=502, detail=f"세션 연결 오류: {session.error}")
    if session.status != "ready" or session.tools is None:
        raise HTTPException(status_code=503, detail="세션을 준비하고 있습니다. 잠시 후 다시 시도하세요.")
    session.touch()

    logger.info("세션 %s 질문: %s | 데이터 원본: %s", session.id, request.message, request.context_datasources)
    try:
        llm = get_llm(request.provider)
    except ValueError as e:
        logger.error(e)
        return {"answer": "AI 모델 설정에 문제가 있습니다. 서버의 API 키를 확인하세요."}

    tools = []
    for t in session.tools:
        if t.name == "query-datasource":
            tools.append(limit_calls(t))
        elif t.name in CACHED_TOOLS:
            tools.append(cache_results(t, session.tool_cache))
        else:
            tools.append(t)

    agent = create_react_agent(llm, tools)
    return StreamingResponse(
        stream_agent(agent, build_messages(request), MCP_STEP_MESSAGES, http_request),
        media_type="text/event-stream",
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=settings.BACKEND_HOST, port=settings.BACKEND_PORT)
