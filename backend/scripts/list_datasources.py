"""Tableau 서버의 데이터 원본(또는 프로젝트) 목록과 LUID를 출력함.

연결 설정을 확인하거나 TABLEAU_TARGET_PROJECT_ID 값을 찾을 때 사용.

    python scripts/list_datasources.py
    python scripts/list_datasources.py --projects
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tableau_rest import TableauRestClient  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--projects", action="store_true", help="프로젝트 목록을 출력")
    args = parser.parse_args()

    client = TableauRestClient()
    client.sign_in()

    if args.projects:
        for p in client.list_projects():
            print(f"{p.get('name')}\t{p.get('id')}")
        return

    datasources = client.list_datasources()
    for ds in datasources:
        project = ds.get("project", {}).get("name", "")
        print(f"{ds.get('name')}\t{ds.get('id')}\t{project}")
    print(f"\n데이터 원본 {len(datasources)}개")


if __name__ == "__main__":
    main()
