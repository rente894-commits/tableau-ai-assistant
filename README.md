# Tableau AI Assistant

Tableau 대시보드 안에서 데이터에 대해 질문하면, 실제 데이터를 조회해서 글과 차트로 답해 주는 대시보드 확장 프로그램.

대시보드를 보다가 추가적인 질문이 생기면 보통은 원본 데이터를 따로 열어 다시 쪼개 봐야 함. 이 확장 프로그램은 대시보드에서 클릭한 값과 데이터 원본 정보를 함께 넘겨서, 그 자리에서 원인을 조회하고 차트로 보여 줌.

- 프런트엔드: React, Tableau Extensions API, Chart.js
- 백엔드: Python, FastAPI, LangGraph, Gemini
- 데이터 조회: Tableau MCP 서버(`@tableau/mcp-server`), VizQL Data Service

## 동작 방식

1. 확장 프로그램이 질문과 함께 대시보드의 데이터 원본 이름, 사용자가 클릭한 값을 전송.
2. 에이전트가 MCP 도구 3개를 순서대로 사용.
   - `list-datasources`: 데이터 원본 LUID 찾기
   - `get-datasource-metadata`: 필드와 파라미터 확인
   - `query-datasource`: 집계 데이터 조회
3. 진행 단계와 답변을 SSE로 스트리밍. 화면에 "지금 무엇을 조회하는 중인지"가 실시간으로 표시됨.
4. 답변의 Chart.js 설정을 차트로 렌더링. bar, line 외에 sankey, treemap, heatmap, boxplot도 지원하고, 끝에 후속 질문 2개를 추천.

## 버전별 변화

| 버전 | 파일 | 데이터 조회 방식 | 권한 |
| --- | --- | --- | --- |
| v1 | `backend/app_rest.py` | REST API, VizQL Data Service를 호출하는 도구를 직접 구현 | 서비스 계정(PAT) 공유 |
| v2 | `backend/app_mcp.py` | Tableau 공식 MCP 서버의 도구 사용 | 서비스 계정(PAT) 공유 |
| v3 | `backend/app_mcp_oauth.py` | MCP 서버 + 사용자별 OAuth 2.1 로그인 | 대시보드를 보는 사용자 본인 권한 |

- v1에서 v2로 바꾼 이유: 필터 형식 보정, 메타데이터 해석 같은 부분을 직접 유지보수하는 비용이 컸고, 공식 MCP 서버가 같은 기능을 도구로 제공함.
- v2에서 v3로 바꾼 이유: 서비스 계정 하나를 공유하면 사용자가 원래 볼 수 없는 데이터까지 조회될 수 있음. v3는 사용자마다 따로 로그인해서 Tableau에 설정된 권한이 그대로 적용됨.

## 구현하면서 신경 쓴 부분

- 조회 횟수 제한: 프롬프트로 "최대 3회"라고 해도 모델이 필터를 바꿔 가며 계속 재시도하는 경우가 발생. 그래서 `query-datasource`를 코드에서 감싸 두 가지를 셈. 데이터가 나온 호출은 3회, 빈 결과를 포함한 전체 시도는 6회까지. 필터 실수로 빈 결과가 나온 시도 때문에 정상 조회 기회가 줄지 않게 하면서, 무한 재시도는 차단. (`backend/agent.py`의 `limit_calls`)
- 메타데이터 캐시: 같은 데이터 원본에 대해 질문할 때마다 목록과 메타데이터를 다시 조회하던 것을 세션 단위로 캐시. (`cache_results`)
- 연결 종료 감지: 사용자가 창을 닫으면 다음 단계로 넘어가지 않게 해서 불필요한 호출과 과금을 줄임.
- 빈 결과가 자주 나오던 패턴을 프롬프트에 반영.
  - 날짜 파라미터가 있는 데이터 원본은 값을 넣지 않으면 0건이 나옴.
  - datetime 필드에 SET 필터로 날짜를 걸면 시분초 때문에 일치하지 않음.
- 세션 정리(v3): 로그인을 끝내지 않은 세션은 10분, 쓰지 않는 세션은 8시간 뒤 정리.

## 폴더 구조

```
.
├── ai-assistant.trex        Tableau 대시보드 확장 프로그램 매니페스트
├── package.json             React 앱, @tableau/mcp-server(v2 stdio 실행용)
├── public/
├── src/App.js               채팅 화면, 차트 렌더링, 세션 처리
└── backend/
    ├── settings.py          환경변수
    ├── agent.py             프롬프트, 호출 제한, 캐시, SSE 스트리밍 (v1 ~ v3 공통)
    ├── web.py               FastAPI 앱 생성, CORS
    ├── tableau_rest.py      REST API, VizQL Data Service 클라이언트 (v1, 스크립트)
    ├── app_rest.py          v1
    ├── app_mcp.py           v2
    ├── app_mcp_oauth.py     v3
    ├── scripts/list_datasources.py   데이터 원본, 프로젝트 LUID 확인
    └── tests/test_agent.py
```

## 실행 방법

준비물: Node.js 18 이상, Python 3.10 이상, Tableau Server(또는 Tableau Cloud) 계정, Gemini API 키

```bash
# 1. 프런트엔드
npm install
cp .env.example .env          # Windows: copy .env.example .env
npm start                     # http://localhost:3000

# 2. 백엔드
cd backend
python -m venv .venv
.venv\Scripts\activate        # macOS, Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # GEMINI_API_KEY, Tableau 접속 정보 입력 (Windows: copy)

python app_mcp.py             # v2 (v1: app_rest.py, v3: app_mcp_oauth.py)
```

v3는 Tableau MCP 서버를 HTTP 모드로 따로 실행해야 함. 설정 예시는 `backend/app_mcp_oauth.py` 상단에 있음.

마지막으로 Tableau 대시보드에서 확장 프로그램 개체를 추가하고 `ai-assistant.trex`를 선택.
