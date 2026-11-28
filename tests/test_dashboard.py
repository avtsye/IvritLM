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
    for marker in ("Client ID", "Personal Access Token", "התחברות GitHub", 'id="login-button"', 'id="client-id"'):
        assert marker not in html
    for marker in ("localStorage", "sessionStorage", "access_token", "Authorization", "device/code", "login/device"):
        assert marker not in javascript


def test_issue_requests_do_not_auto_dispatch_workflows():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert "workflow_dispatch" not in javascript
    assert "repository_dispatch" not in javascript
    assert "window.open" not in javascript


def test_dashboard_has_site_side_workflow_form_and_prefills_github_issue():
    html = Path("site/index.html").read_text(encoding="utf-8")
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert 'id="dashboard-request-form"' in html
    assert 'id="dashboard-workflow"' in html
    assert "Submit new issue" in javascript
    assert "IVRITLM_DASHBOARD_REQUEST:" in javascript
    assert "URLSearchParams" in javascript
    assert "encodeBase64Utf8" in javascript


def test_dashboard_dispatch_bridge_is_owner_only_and_uses_allowlisted_workflows():
    workflow = Path(".github/workflows/dashboard-dispatch.yml").read_text(encoding="utf-8")
    assert "types: [opened]" in workflow
    assert "if: github.actor == 'avtsye'" in workflow
    assert "actions: write" in workflow
    assert "github.rest.actions.createWorkflowDispatch" in workflow
    for name in ("train.yml", "ingest-text.yml", "pretrain.yml", "chat-tuning.yml", "evaluate.yml", "experiments.yml", "drive-audit.yml"):
        assert f'"{name}"' in workflow
    assert "workflow_id: request.workflow" in workflow
    assert 'ref: "main"' in workflow
