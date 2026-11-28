import json

import server


def client(monkeypatch):
    monkeypatch.setattr(server, "GH_TOKEN", "test-github-token")
    return server.app.test_client()


def test_health_does_not_expose_secrets(monkeypatch):
    c = client(monkeypatch)
    response = c.get("/api/health")
    assert response.status_code == 200
    body = response.get_json()
    assert body["configured"] is True
    assert "test-admin-key" not in response.get_data(as_text=True)
    assert "test-github-token" not in response.get_data(as_text=True)


def test_runs_are_public(monkeypatch):
    c = client(monkeypatch)
    monkeypatch.setattr(server, "github", lambda *args: ({"workflow_runs": []}, None))
    assert c.get("/api/runs").status_code == 200


def test_dispatch_rejects_unknown_workflow(monkeypatch):
    c = client(monkeypatch)
    response = c.post("/api/dispatch", json={"workflow": "../secrets", "inputs": {}})
    assert response.status_code == 400


def test_dispatch_rejects_extra_input_fields(monkeypatch):
    c = client(monkeypatch)
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "", "data_approved": "yes", "steps": "10",
                          "batch_size": "2", "unexpected": "value"}})
    assert response.status_code == 400


def test_dispatch_rejects_invalid_corpus_path(monkeypatch):
    c = client(monkeypatch)
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "../private.txt", "data_approved": "yes",
                          "steps": "10", "batch_size": "2", "module_id": "default",
                          "module_name": "IvritLM", "context_length": "128",
                          "d_model": "128", "layers": "4", "heads": "4"}})
    assert response.status_code == 400


def test_dispatch_accepts_valid_pretrain_and_calls_github(monkeypatch):
    c = client(monkeypatch)
    calls = []
    monkeypatch.setattr(server, "github", lambda *args: (calls.append(args) or ({}, None)))
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "", "data_approved": "yes", "steps": "10",
                          "batch_size": "2", "module_id": "default", "module_name": "IvritLM",
                          "context_length": "128", "d_model": "128", "layers": "4", "heads": "4"}})
    assert response.status_code == 202
    dispatch_call = next(call for call in calls if call[0].endswith("/pretrain.yml/dispatches"))
    assert dispatch_call[2]["inputs"]["module_id"] == "default"


def test_dispatch_rejects_private_or_non_https_sources(monkeypatch):
    c = client(monkeypatch)
    for url in ("http://example.com", "https://127.0.0.1/admin", "https://localhost/"):
        response = c.post("/api/dispatch", json={"workflow": "train.yml", "inputs": {
                              "source_url": url, "source_kind": "web", "license_ack": "yes"}})
        assert response.status_code == 400


def test_cors_preflight_is_limited_to_raw_githack(monkeypatch):
    c = client(monkeypatch)
    allowed = c.options("/api/runs", headers={"Origin": "https://raw.githack.com"})
    denied = c.options("/api/runs", headers={"Origin": "https://attacker.example"})
    assert allowed.status_code == 204
    assert denied.status_code == 403



def test_dispatch_rejects_invalid_module_id(monkeypatch):
    c = client(monkeypatch)
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "", "data_approved": "yes", "steps": "10",
                          "batch_size": "2", "module_id": "../other", "module_name": "bad",
                          "context_length": "128", "d_model": "128", "layers": "4", "heads": "4"}})
    assert response.status_code == 400


def test_dispatch_accepts_new_module_id(monkeypatch):
    c = client(monkeypatch)
    calls = []
    monkeypatch.setattr(server, "github", lambda *args: (calls.append(args) or ({}, None)))
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "", "data_approved": "yes", "steps": "10",
                          "batch_size": "2", "module_id": "hebrew-assistant",
                          "module_name": "Hebrew Assistant", "context_length": "256",
                          "d_model": "192", "layers": "6", "heads": "6"}})
    assert response.status_code == 202
    dispatch_call = next(call for call in calls if call[0].endswith("/pretrain.yml/dispatches"))
    assert dispatch_call[2]["inputs"]["module_id"] == "hebrew-assistant"



def test_dispatch_rejects_incompatible_architecture(monkeypatch):
    c = client(monkeypatch)
    response = c.post("/api/dispatch", headers={"X-Admin-Key": "test-admin-key"},
                      json={"workflow": "pretrain.yml", "inputs": {
                          "corpus_path": "", "data_approved": "yes", "steps": "10",
                          "batch_size": "2", "module_id": "tiny-model", "module_name": "Tiny",
                          "context_length": "128", "d_model": "130", "layers": "4", "heads": "8"}})
    assert response.status_code == 400
