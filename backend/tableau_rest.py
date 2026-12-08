"""Tableau REST API, VizQL Data Service 호출 (PAT 인증).

v1 에이전트 도구와 scripts/list_datasources.py에서 사용.
"""

import requests
import urllib3

import settings

if not settings.TABLEAU_VERIFY_SSL:
    # 사내 자체 서명 인증서 서버용. 운영 환경에서는 TABLEAU_VERIFY_SSL=true를 권장함.
    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)


class TableauRestClient:
    def __init__(self):
        if not (settings.TABLEAU_SERVER_URL and settings.TABLEAU_TOKEN_NAME and settings.TABLEAU_TOKEN_VALUE):
            raise ValueError("TABLEAU_SERVER_URL, TABLEAU_TOKEN_NAME, TABLEAU_TOKEN_VALUE를 backend/.env에 설정하세요.")
        self.server = settings.TABLEAU_SERVER_URL
        self.api = f"{self.server}/api/{settings.TABLEAU_API_VERSION}"
        self.session = requests.Session()
        self.session.verify = settings.TABLEAU_VERIFY_SSL
        self.session.headers.update({"Accept": "application/json"})
        self.site_id = None

    def sign_in(self) -> None:
        payload = {"credentials": {
            "personalAccessTokenName": settings.TABLEAU_TOKEN_NAME,
            "personalAccessTokenSecret": settings.TABLEAU_TOKEN_VALUE,
            "site": {"contentUrl": settings.TABLEAU_SITE_NAME},
        }}
        res = self.session.post(f"{self.api}/auth/signin", json=payload, timeout=30)
        res.raise_for_status()
        creds = res.json()["credentials"]
        self.session.headers["X-Tableau-Auth"] = creds["token"]
        self.site_id = creds["site"]["id"]

    def _request(self, method: str, url: str, **kwargs) -> requests.Response:
        if self.site_id is None:
            self.sign_in()
        res = self.session.request(method, url, timeout=120, **kwargs)
        if res.status_code == 401:
            # 토큰 만료 시 한 번만 다시 로그인함
            self.sign_in()
            res = self.session.request(method, url, timeout=120, **kwargs)
        return res

    def list_datasources(self) -> list:
        if self.site_id is None:
            self.sign_in()
        res = self._request("GET", f"{self.api}/sites/{self.site_id}/datasources?pageSize=1000")
        res.raise_for_status()
        return res.json().get("datasources", {}).get("datasource", [])

    def list_projects(self) -> list:
        if self.site_id is None:
            self.sign_in()
        res = self._request("GET", f"{self.api}/sites/{self.site_id}/projects?pageSize=1000")
        res.raise_for_status()
        return res.json().get("projects", {}).get("project", [])

    def read_metadata(self, datasource_luid: str) -> requests.Response:
        url = f"{self.server}/api/v1/vizql-data-service/read-metadata"
        return self._request("POST", url, json={"datasource": {"datasourceLuid": datasource_luid}})

    def query_datasource(self, datasource_luid: str, query: dict) -> requests.Response:
        url = f"{self.server}/api/v1/vizql-data-service/query-datasource"
        return self._request("POST", url, json={"datasource": {"datasourceLuid": datasource_luid}, "query": query})
