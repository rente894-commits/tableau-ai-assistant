"""v1: Tableau REST API와 VizQL Data Service를 직접 호출하는 도구로 만든 에이전트.

PAT(서비스 계정) 한 개로 모든 사용자가 같은 권한을 사용함.
실행: python app_rest.py
"""

import logging
from typing import Any, Dict, List, Optional

from fastapi import Request
from fastapi.responses import StreamingResponse
from langchain_core.tools import tool
from langgraph.prebuilt import create_react_agent

import settings
from agent import AskRequest, build_messages, get_llm, stream_agent
from tableau_rest import TableauRestClient
from web import add_open_session_routes, create_app

logger = logging.getLogger("assistant")

MAX_RESPONSE_BYTES = 200_000
DATE_HINTS = ("Date", "Datetime", "시각", "YM")

app = create_app()
add_open_session_routes(app)

_client: Optional[TableauRestClient] = None


def client() -> TableauRestClient:
    global _client
    if _client is None:
        _client = TableauRestClient()
    return _client


@tool
def search_datasources(query: Optional[str] = "") -> str:
    """Tableau 서버의 데이터 원본을 이름으로 검색해 이름과 LUID를 반환함."""
    query = (query or "").lower()
    try:
        datasources = client().list_datasources()
    except Exception as e:
        logger.warning("데이터 원본 목록 조회 실패: %s", e)
        return f"데이터 원본 목록 조회 실패: {e}"

    results = []
    for ds in datasources:
        if settings.TABLEAU_TARGET_PROJECT_ID and ds.get("project", {}).get("id") != settings.TABLEAU_TARGET_PROJECT_ID:
            continue
        name = ds.get("name", "")
        if query in name.lower():
            results.append(f"- 데이터 이름: {name}, LUID: {ds.get('id')}")

    if not results:
        return ("검색된 데이터 원본이 없습니다. 다른 키워드로 다시 검색하지 말고, "
                "사용자에게 '해당 데이터에 접근할 권한이 없거나 데이터를 찾을 수 없습니다.'라고 답한 뒤 종료하십시오.")
    return "\n".join(results)


@tool
def get_datasource_metadata(datasource_luid: str) -> str:
    """Tableau 데이터 원본의 필드 정보(이름, 타입)를 가져옴."""
    res = client().read_metadata(datasource_luid)
    return res.text


def _normalize_filters(filters: List[dict]) -> List[dict]:
    """모델이 만든 필터를 VizQL Data Service의 SET 필터 형식으로 맞춤."""
    normalized = []
    for f in filters:
        field = f.get("field") if isinstance(f.get("field"), dict) else {}
        caption = f.get("fieldCaption") or field.get("fieldCaption")
        if not caption:
            normalized.append(f)
            continue

        field_obj = {"fieldCaption": caption}
        function = f.get("function") or field.get("function")
        if function:
            field_obj["function"] = function

        values = []
        for value in f.get("values", []):
            text = str(value)
            if any(h in caption for h in DATE_HINTS) and "-" in text:
                values.append(text)
            elif function and str(function).upper() in ("YEAR", "MONTH"):
                try:
                    values.append(int(value))
                except ValueError:
                    values.append(value)
            else:
                values.append(value)

        normalized.append({"filterType": "SET", "field": field_obj, "values": values})
    return normalized


@tool
def query_datasource_data(datasource_luid: str, fields: List[dict], filters: Optional[List[dict]] = None) -> str:
    """Tableau 데이터 원본의 데이터를 집계해서 조회함.
    fields의 각 항목은 'fieldCaption'과 'function'만 가질 수 있음."""
    query: Dict[str, Any] = {"fields": [
        {k: f[k] for k in ("fieldCaption", "function") if k in f} for f in fields
    ]}
    if filters:
        query["filters"] = _normalize_filters(filters)

    res = client().query_datasource(datasource_luid, query)
    if res.status_code != 200:
        logger.warning("VizQL 조회 실패 HTTP %s: %s", res.status_code, res.text[:500])
        return res.text
    if len(res.text) > MAX_RESPONSE_BYTES:
        # 집계 없이 원본 행을 통째로 가져오면 토큰 한도를 넘으므로 모델에 다시 요청하게 함
        return (f"결과가 너무 큽니다({len(res.text)} bytes). 원본 행 전체가 아니라 "
                "function(SUM, COUNT, AVG 등)을 넣어 집계된 데이터만 다시 요청하십시오.")
    return res.text


TOOLS = [search_datasources, get_datasource_metadata, query_datasource_data]

SYSTEM_PROMPT = """당신은 Tableau 데이터를 분석하는 분석가입니다.
지정된 데이터 원본을 바꾸지 말고, 주어진 데이터 안에서 원인을 찾으십시오.

[현재 대시보드]
- 데이터 원본 이름: {context_datasources}
- 사용자가 클릭한 값: {selected_marks_context}

[필드와 필터 규칙]
1. 분석을 시작할 때 `get_datasource_metadata`를 먼저 호출해 실제 필드 목록을 확인하십시오.
2. `fieldCaption`은 번역하거나 추측하지 말고 메타데이터의 문자열과 대소문자, 띄어쓰기까지 똑같이 쓰십시오.
3. filters의 field 객체에는 `fieldCaption`만 넣고, "function"이나 계산식은 넣지 마십시오.
4. 이미 계산된 필드(columnClass가 CALCULATION)는 function 없이 필드명만 요청하십시오.
5. filters는 {{"fieldCaption": "필드명", "values": ["값"]}} 형식만 쓰고, 임의의 filterType이나 operator는 넣지 마십시오.

[분석 규칙]
1. 클릭한 값에 원본에 없는 가상 필드(예: 측정값 이름='Click Rate')가 있으면 filters에 넣지 마십시오.
2. 대시보드 날짜 문자열은 메타데이터에 있는 날짜 필드 형식으로 바꿔 쓰십시오('12/1/2023' -> '2023-12-01').
3. 원인 분석에는 원본 측정값에 SUM을 걸고, `Category`, `Sub-Category` 수준의 차원을 쓰십시오.
   `Order ID`, `Customer Id`처럼 고유값이 많은 필드는 차원으로 넣지 마십시오.
4. 날짜 흐름은 {{"fieldCaption": "Order Date", "function": "MONTH"}}처럼 집계해서 조회하십시오.
   특정 월의 원인 분석이면 날짜는 filters에만 넣으십시오.
5. 빈 결과가 나오면 다른 데이터 원본을 찾지 말고 필터 조건을 고쳐 같은 데이터 원본에서 다시 조회하십시오.
6. `query_datasource_data`는 최대 2회까지만 호출하고 결론을 내리십시오.

[출력 규칙]
1. HTML <div>, <script> 태그는 쓰지 않습니다.
2. 한국어 설명을 먼저 쓰고, 그 아래 Chart.js 설정 JSON을 ```json 코드블록에 넣습니다.
3. 도구가 돌려준 실제 값만 사용합니다.
"""

DATASOURCE_HINT = (
    "[참고: 대시보드에서 확인된 데이터 원본 {names}을 대상으로 "
    "search_datasources로 LUID를 찾은 뒤 get_datasource_metadata부터 진행하십시오.]\n"
)

STEP_MESSAGES = {
    "search_datasources": {"start": "데이터 원본을 찾는 중입니다.", "end": "데이터 원본을 찾았습니다."},
    "get_datasource_metadata": {"start": "필드 구성을 확인하는 중입니다.", "end": "필드 구성을 확인했습니다."},
    "query_datasource_data": {"start": "데이터를 조회하는 중입니다.", "end": "조회 결과를 받았습니다."},
}


@app.post("/ask")
async def ask(request: AskRequest, http_request: Request):
    logger.info("질문: %s | 데이터 원본: %s", request.message, request.context_datasources)
    try:
        llm = get_llm(request.provider)
    except ValueError as e:
        logger.error(e)
        return {"answer": "AI 모델 설정에 문제가 있습니다. 서버의 API 키를 확인하세요."}

    agent = create_react_agent(llm, TOOLS)
    messages = build_messages(request, SYSTEM_PROMPT, DATASOURCE_HINT)
    return StreamingResponse(
        stream_agent(agent, messages, STEP_MESSAGES, http_request,
                     recursion_limit=50, numbered_tools=("query_datasource_data",)),
        media_type="text/event-stream",
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=settings.BACKEND_HOST, port=settings.BACKEND_PORT)
