import ipaddress
import os
import re
import threading
import time
from collections import defaultdict, deque
from urllib.parse import urlsplit

import requests
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="site", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 256 * 1024
OWNER = "avtsye"
REPO = "IvritLM"
GH_TOKEN = os.environ.get("GH_TOKEN", "")
API = "https://api.github.com"
ALLOWED_WORKFLOWS = {"train.yml", "pretrain.yml", "ingest-text.yml", "chat-tuning.yml"}
ALLOWED_ORIGINS = {"https://raw.githack.com"}
TIMEOUT = (5, 25)
DISPATCH_LIMIT = 3
DISPATCH_WINDOW = 1800
_dispatch_events = defaultdict(deque)
_dispatch_lock = threading.Lock()


@app.before_request
def handle_api_preflight():
    if request.method == "OPTIONS" and request.path.startswith("/api/"):
        origin = request.headers.get("Origin", "")
        if origin not in ALLOWED_ORIGINS:
            return jsonify({"error": "Origin is not allowed."}), 403
        return ("", 204)


@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin", "")
    if origin in ALLOWED_ORIGINS and request.path.startswith("/api/"):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Admin-Key"
        response.headers["Access-Control-Max-Age"] = "600"
        response.headers["Vary"] = "Origin"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store" if request.path.startswith("/api/") else "no-cache"
    return response


def github(path, method="GET", payload=None):
    if not GH_TOKEN:
        return None, (503, {"error": "שרת הניהול עדיין לא הוגדר: חסר GH_TOKEN ב־Render."})
    try:
        response = requests.request(
            method, API + path,
            headers={
                "Accept": "application/vnd.github+json",
                "Authorization": "Bearer " + GH_TOKEN,
                "X-GitHub-Api-Version": "2022-11-28",
            },
            json=payload, timeout=TIMEOUT,
        )
    except requests.RequestException:
        app.logger.exception("GitHub API request failed")
        return None, (502, {"error": "לא ניתן להתחבר כעת ל־GitHub. יש לנסות שוב מאוחר יותר."})
    try:
        data = response.json() if response.content else {}
    except ValueError:
        data = {}
    if not response.ok:
        status = response.status_code if response.status_code in (401, 403, 404, 422) else 502
        message = data.get("message", "GitHub API error") if isinstance(data, dict) else "GitHub API error"
        return None, (status, {"error": message})
    return data, None


def valid_public_https_url(value):
    if not isinstance(value, str) or len(value) > 2048:
        return False
    try:
        parsed = urlsplit(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            return False
        host = parsed.hostname.rstrip(".").lower()
        if host == "localhost" or host.endswith(".localhost") or host.endswith(".local"):
            return False
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None
        if address and (not address.is_global):
            return False
        return True
    except ValueError:
        return False


def validate_dispatch(workflow, inputs):
    if not isinstance(workflow, str) or workflow not in ALLOWED_WORKFLOWS or not isinstance(inputs, dict):
        return "בקשת Workflow לא תקינה."
    schemas = {
        "train.yml": {"source_url", "source_kind", "license_ack"},
        "pretrain.yml": {"corpus_path", "data_approved", "steps", "batch_size", "module_id", "module_name", "context_length", "d_model", "layers", "heads"},
        "ingest-text.yml": {"text_content", "license_ack"},
        "chat-tuning.yml": {"chat_jsonl", "steps", "batch_size", "data_approved", "module_id", "module_name"},
    }
    if set(inputs) != schemas[workflow]:
        return "שדות הבקשה אינם תואמים לתהליך שנבחר."
    if workflow in ("pretrain.yml", "chat-tuning.yml"):
        module_id, module_name = inputs["module_id"], inputs["module_name"]
        if (not isinstance(module_id, str) or
                (module_id != "default" and not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,39}", module_id))):
            return "מזהה מודול חייב להיות default או slug באנגלית קטנה באורך 2–40 תווים."
        if not isinstance(module_name, str) or not module_name.strip() or len(module_name.strip()) > 80:
            return "שם המודול חייב להכיל 1–80 תווים."
    if workflow == "pretrain.yml":
        try:
            context, width = int(inputs["context_length"]), int(inputs["d_model"])
            layers, heads = int(inputs["layers"]), int(inputs["heads"])
        except (TypeError, ValueError):
            return "הגדרות הארכיטקטורה חייבות להיות מספרים שלמים."
        if not 32 <= context <= 512 or not 32 <= width <= 256:
            return "אורך הקשר חייב להיות 32–512 ורוחב המודל 32–256."
        if not 1 <= layers <= 8 or not 1 <= heads <= 16 or width % heads:
            return "מספר השכבות חייב להיות 1–8, מספר הראשים 1–16, והרוחב חייב להתחלק במספר הראשים."
    if workflow == "train.yml":
        url, kind = inputs["source_url"], inputs["source_kind"]
        if inputs["license_ack"] != "yes" or kind not in ("github", "web") or not valid_public_https_url(url):
            return "כתובת המקור, סוג המקור או אישור הזכויות אינם תקינים."
        parsed = urlsplit(url)
        if kind == "github":
            if parsed.hostname != "github.com" or not re.fullmatch(r"/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?", parsed.path):
                return "יש להזין מאגר GitHub ציבורי בפורמט owner/repository."
        elif parsed.hostname == "github.com":
            return "יש לבחור בסוג מאגר GitHub עבור כתובת זו."
    elif workflow == "pretrain.yml":
        if inputs["data_approved"] != "yes":
            return "נדרש אישור בדיקת הקורפוס."
        path = inputs["corpus_path"]
        if not isinstance(path, str) or len(path) > 240:
            return "נתיב הקורפוס אינו תקין."
        if path and (not re.fullmatch(r"[A-Za-z0-9._/-]+\.txt", path) or path.startswith("/") or ".." in path.split("/")):
            return "נתיב הקורפוס חייב להיות יחסי לקובץ TXT בתוך המאגר."
    elif workflow == "ingest-text.yml":
        value = inputs["text_content"]
        if inputs["license_ack"] != "yes" or not isinstance(value, str) or not 100 <= len(value) <= 40000:
            return "הטקסט אינו תקין או חסר אישור זכויות."
    elif workflow == "chat-tuning.yml":
        value = inputs["chat_jsonl"]
        if inputs["data_approved"] != "yes" or not isinstance(value, str) or not 1 <= len(value) <= 60000:
            return "נתוני אימון השיחה אינם תקינים או חסר אישור."
    if workflow in ("pretrain.yml", "chat-tuning.yml"):
        try:
            steps, batch = int(inputs["steps"]), int(inputs["batch_size"])
        except (TypeError, ValueError):
            return "צעדי האימון וגודל האצווה חייבים להיות מספרים שלמים."
        if not 1 <= steps <= 1000 or not 1 <= batch <= 16:
            return "צעדי האימון חייבים להיות 1–1,000 וגודל האצווה 1–16."
    return None


@app.get("/")
def index():
    return send_from_directory("site", "index.html")


@app.get("/api/health")
def health():
    return jsonify({
        "ok": True,
        "configured": bool(GH_TOKEN),
        "github_token_configured": bool(GH_TOKEN),
        "authentication_required": False,
    })


@app.get("/api/runs")
def runs():
    data, error = github(f"/repos/{OWNER}/{REPO}/actions/runs?per_page=8")
    if error:
        return jsonify(error[1]), error[0]
    return jsonify(data)


@app.post("/api/dispatch")
def dispatch():
    if not request.is_json:
        return jsonify({"error": "יש לשלוח בקשת JSON."}), 415
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or set(body) != {"workflow", "inputs"}:
        return jsonify({"error": "מבנה הבקשה אינו תקין."}), 400
    workflow, inputs = body["workflow"], body["inputs"]
    problem = validate_dispatch(workflow, inputs)
    if problem:
        return jsonify({"error": problem}), 400

    client_ip = request.remote_addr or "unknown"
    now = time.monotonic()
    with _dispatch_lock:
        events = _dispatch_events[client_ip]
        while events and now - events[0] >= DISPATCH_WINDOW:
            events.popleft()
        if len(events) >= DISPATCH_LIMIT:
            return jsonify({"error": "הגעת למכסת ההפעלות הזמנית. אפשר לנסות שוב בעוד כחצי שעה."}), 429

    active_runs = []
    for run_status in ("queued", "in_progress"):
        active, active_error = github(
            f"/repos/{OWNER}/{REPO}/actions/runs?status={run_status}&per_page=100"
        )
        if active_error:
            return jsonify(active_error[1]), active_error[0]
        active_runs.extend(active.get("workflow_runs", []))
    if active_runs:
        return jsonify({"error": "כבר מתבצעת או ממתינה ריצה במאגר. יש להמתין לסיומה לפני הפעלה נוספת."}), 409

    _, error = github(
        f"/repos/{OWNER}/{REPO}/actions/workflows/{workflow}/dispatches",
        "POST", {"ref": "main", "inputs": inputs},
    )
    if error:
        return jsonify(error[1]), error[0]
    with _dispatch_lock:
        _dispatch_events[client_ip].append(now)
    return jsonify({"ok": True}), 202


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify({"error": "הבקשה גדולה מהמותר (256 KiB)."}), 413


@app.errorhandler(400)
def bad_request(_error):
    return jsonify({"error": "בקשת HTTP לא תקינה."}), 400


@app.get("/<path:path>")
def static_files(path):
    return send_from_directory("site", path)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "10000")))
