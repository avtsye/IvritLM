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


def test_dashboard_has_only_the_new_primary_workflows():
    html = Path("site/index.html").read_text(encoding="utf-8")
    for form_id in ("source-form", "text-form", "pretrain-form", "chat-form", "experiments-form"):
        assert f'id="{form_id}"' in html
    for section_id in ("home", "data", "training", "tools", "activity"):
        assert f'id="{section_id}"' in html
    for legacy_id in ("train-form", "model-registry-list", "stat-service", "text-submit-btn"):
        assert f'id="{legacy_id}"' not in html


def test_dashboard_does_not_persist_github_access_tokens():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    assert 'localStorage.setItem(CLIENT_KEY' in javascript
    assert "access_token" not in javascript or "data.access_token" in javascript
    assert "sessionStorage" not in javascript
    assert "localStorage.setItem(\"github_token\"" not in javascript


def test_dashboard_dispatches_the_repository_workflows_directly():
    javascript = Path("site/app.js").read_text(encoding="utf-8")
    for workflow in ("train.yml", "ingest-text.yml", "pretrain.yml", "chat-tuning.yml", "drive-audit.yml", "evaluate.yml", "experiments.yml"):
        assert f'"{workflow}"' in javascript
    assert "/actions/workflows/" in javascript
    assert "window.open" not in javascript
