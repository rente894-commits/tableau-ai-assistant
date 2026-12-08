"""FastAPI 앱 생성과 공통 라우트."""

import logging
import uuid

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
# Gemini가 지원하지 않는 JSON Schema 키(additionalProperties 등)에 대한 경고가
# 도구 수만큼 반복 출력되어 로그를 가리므로 꺼 둠. 동작에는 영향 없음.
logging.getLogger("langchain_google_genai").setLevel(logging.ERROR)


def create_app(**kwargs) -> FastAPI:
    app = FastAPI(**kwargs)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.ALLOWED_ORIGINS,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    return app


def add_open_session_routes(app: FastAPI) -> None:
    """로그인이 필요 없는 버전(v1, v2)용 세션 엔드포인트.

    프런트엔드는 시작할 때 /session/start를 호출하므로, 바로 ready를 돌려줘서
    세 버전 모두 같은 화면으로 쓸 수 있게 함.
    """

    @app.post("/session/start")
    async def start_session():
        return {"session_id": str(uuid.uuid4()), "status": "ready", "auth_url": None, "error": None}

    @app.get("/session/status")
    async def session_status(session_id: str):
        return {"session_id": session_id, "status": "ready", "auth_url": None, "error": None}
