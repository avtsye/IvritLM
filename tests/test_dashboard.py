import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path


class IdCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key == "id" and value:
                self.ids.append(value)


def test_dashboard_dom_ids_are_unique_and_match_javascript():
    html = Path("site/index.html").read_text(encoding="utf-8")
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    parser = IdCollector()
    parser.feed(html)

    duplicates = [item for item, count in Counter(parser.ids).items() if count > 1]
    assert not duplicates, f"Duplicate dashboard IDs: {duplicates}"

    referenced = set(re.findall(r'\$\("([^"]+)"\)', javascript))
    missing = sorted(referenced - set(parser.ids))
    assert not missing, f"JavaScript references missing dashboard IDs: {missing}"


def test_dashboard_has_issue_templates_and_actions_entry_points():
    html = Path("site/index.html").read_text(encoding="utf-8")
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    for template in ("source-request.yml", "training-request.yml", "bug-report.yml", "feature-request.yml"):
        assert f"template={template}" in html
    for workflow in ("train.yml", "ingest-text.yml", "pretrain.yml", "chat-tuning.yml", "evaluate.yml", "experiments.yml", "drive-audit.yml"):
        assert f"actions/workflows/{workflow}" in html
    for section_id in ("home", "requests", "actions", "activity", "help"):
        assert f'id="{section_id}"' in html
    assert "actions/runs?per_page=12" in javascript


def test_dashboard_contains_no_authentication_or_token_storage():
    html = Path("site/index.html").read_text(encoding="utf-8")
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    forbidden = ("Client ID", "Personal Access Token", "התחברות GitHub", "id="login-button"", "id="client-id"")
    for marker in forbidden:
        assert marker not in html
    for marker in ("localStorage", "sessionStorage", "access_token", "Authorization", "device/code", "login/device"):
        assert marker not in javascript


def test_issue_requests_do_not_auto_dispatch_workflows():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert "workflow_dispatch" not in javascript
    assert "repository_dispatch" not in javascript
    assert "window.open" not in javascript
