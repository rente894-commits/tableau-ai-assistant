"""환경변수 설정. 값은 backend/.env 에서 읽음 (.env.example 참고)."""

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def _env(name: str, default: str = "") -> str:
    return (os.getenv(name) or default).strip()


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "y")


# Tableau
TABLEAU_SERVER_URL = _env("TABLEAU_SERVER_URL").rstrip("/")
TABLEAU_SITE_NAME = _env("TABLEAU_SITE_NAME")
TABLEAU_API_VERSION = _env("TABLEAU_API_VERSION", "3.24")
TABLEAU_TOKEN_NAME = _env("TABLEAU_TOKEN_NAME")
TABLEAU_TOKEN_VALUE = _env("TABLEAU_TOKEN_VALUE")
TABLEAU_VERIFY_SSL = _env_bool("TABLEAU_VERIFY_SSL", True)
TABLEAU_TARGET_PROJECT_ID = _env("TABLEAU_TARGET_PROJECT_ID")

# Tableau MCP 서버
# 값이 있으면 HTTP로 접속하고, 없으면 로컬에 설치된 @tableau/mcp-server를 stdio로 띄움 (v2).
TABLEAU_MCP_URL = _env("TABLEAU_MCP_URL")
TABLEAU_MCP_ENTRY_JS = _env("TABLEAU_MCP_ENTRY_JS")

# LLM
GEMINI_API_KEY = _env("GEMINI_API_KEY")
GEMINI_MODEL_FLASH = _env("GEMINI_MODEL_FLASH", "gemini-3.5-flash")
GEMINI_MODEL_PRO = _env("GEMINI_MODEL_PRO", "gemini-3.1-pro-preview")

# 백엔드
BACKEND_HOST = _env("BACKEND_HOST", "127.0.0.1")
BACKEND_PORT = int(_env("BACKEND_PORT", "8080"))
# v3 OAuth 콜백 주소를 만들 때 사용. 사용자 브라우저에서 접근 가능한 주소여야 함.
BACKEND_PUBLIC_URL = _env("BACKEND_PUBLIC_URL", f"http://{BACKEND_HOST}:{BACKEND_PORT}").rstrip("/")
ALLOWED_ORIGINS = [o.strip() for o in _env("ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
