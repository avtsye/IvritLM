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


def test_dashboard_has_all_primary_workflow_forms():
    html = Path("site/index.html").read_text(encoding="utf-8")
    for form_id in ("train-form", "text-form", "pretrain-form", "chat-form"):
        assert f'id="{form_id}"' in html
    for section_id in ("overview", "sources", "corpus", "training", "models", "activity"):
        assert f'id="{section_id}"' in html

def test_dashboard_never_persists_github_access_tokens():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert "localStorage.setItem(APP_ID_KEY" in javascript
    assert "localStorage.setItem(\"access_token\"" not in javascript
    assert "localStorage.setItem(\"github_token\"" not in javascript
    assert "sessionStorage" not in javascript


def test_dashboard_dispatches_workflows_directly():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert "/actions/workflows/" in javascript
    assert "window.open" not in javascript
    assert "workflow_dispatch" not in javascript
