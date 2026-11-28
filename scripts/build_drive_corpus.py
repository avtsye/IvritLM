"""Build a deduplicated training corpus from every supported text document
inside DRIVE_FOLDER_ID, recursively. Generated model folders are excluded.
"""
import argparse
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path

from scripts import drive_storage

FOLDER_MIME = "application/vnd.google-apps.folder"
GOOGLE_DOC_MIME = "application/vnd.google-apps.document"
SKIP_FOLDER_NAMES = {"IvritLM Models"}
SKIP_FILE_NAMES = {"latest.json"}
TEXT_EXTENSIONS = {
    ".txt", ".md", ".markdown", ".rst", ".html", ".htm", ".csv",
    ".xml", ".json", ".yaml", ".yml", ".log", ".text", ".tsv", ".pdf", ".docx",
}
TEXT_MIME_PREFIXES = ("text/",)
TEXT_MIMES = {
    "application/json", "application/xml", "application/x-yaml",
    "application/javascript", "application/ld+json",
}
MAX_FILE_BYTES = 100 * 1024 * 1024


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag.lower() in {"script", "style", "noscript", "svg"}:
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag.lower() in {"script", "style", "noscript", "svg"} and self.hidden:
            self.hidden -= 1

    def handle_data(self, data):
        if not self.hidden and data.strip():
            self.parts.append(data.strip())


def list_children(session, parent_id):
    token = None
    while True:
        params = {
            "q": f"'{parent_id}' in parents and trashed = false",
            "pageSize": 1000,
            "orderBy": "name",
            "fields": "nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,description)",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
        if token:
            params["pageToken"] = token
        response = session.get(f"{drive_storage.API}/files", params=params)
        response.raise_for_status()
        payload = response.json()
        yield from payload.get("files", [])
        token = payload.get("nextPageToken")
        if not token:
            break


def walk(session, parent_id, parent_path=""):
    for item in list_children(session, parent_id):
        name = item.get("name", "")
        path = f"{parent_path}/{name}".lstrip("/")
        if item.get("mimeType") == FOLDER_MIME:
            version_parts = name.split(".")
            is_version_folder = len(version_parts) == 3 and all(part.isdigit() for part in version_parts)
            is_model_folder = name.startswith("module-") or is_version_folder
            if name not in SKIP_FOLDER_NAMES and not is_model_folder:
                yield from walk(session, item["id"], path)
        elif name not in SKIP_FILE_NAMES and not (name.startswith("latest") and name.endswith(".json")) and not (name.startswith("manifest-") and name.endswith(".json")):
            yield item, path


def fetch_text(session, item):
    mime = item.get("mimeType", "")
    name = item.get("name", "")
    if mime == GOOGLE_DOC_MIME:
        response = session.get(
            f"{drive_storage.API}/files/{item['id']}/export",
            params={"mimeType": "text/plain"},
        )
        response.raise_for_status()
        raw = response.content
    else:
        suffix = Path(name).suffix.lower()
        if not (suffix in TEXT_EXTENSIONS or mime.startswith(TEXT_MIME_PREFIXES) or mime in TEXT_MIMES):
            return None
        size = int(item.get("size") or 0)
        if size > MAX_FILE_BYTES:
            raise RuntimeError(f"File exceeds the {MAX_FILE_BYTES} byte extraction limit.")
        response = session.get(
            f"{drive_storage.API}/files/{item['id']}",
            params={"alt": "media", "supportsAllDrives": "true"},
        )
        response.raise_for_status()
        raw = response.content
    if len(raw) > MAX_FILE_BYTES:
        raise RuntimeError(f"Downloaded file exceeds the {MAX_FILE_BYTES} byte extraction limit.")
    suffix = Path(name).suffix.lower()
    if suffix == ".pdf":
        from io import BytesIO
        from pypdf import PdfReader
        reader = PdfReader(BytesIO(raw))
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        text = re.sub(r"\n{3,}", "\n\n", text).strip()
        return text if text.strip() else None
    if suffix == ".docx":
        from io import BytesIO
        from docx import Document
        document = Document(BytesIO(raw))
        text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        text = re.sub(r"\n{3,}", "\n\n", text).strip()
        return text if text.strip() else None
    if len(raw) > MAX_FILE_BYTES:
        raise RuntimeError(f"Downloaded file exceeds the {MAX_FILE_BYTES} byte extraction limit.")
    for encoding in ("utf-8-sig", "utf-16", "windows-1255", "cp1252"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        return None
    if Path(name).suffix.lower() in {".html", ".htm"} or mime == "text/html":
        parser = VisibleText()
        parser.feed(text)
        text = "\n".join(parser.parts)
    text = text.replace("\x00", "")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text if text.strip() else None


def main():
    parser = argparse.ArgumentParser(description="Collect all supported Drive text documents into one deduplicated corpus.")
    parser.add_argument("--output", default="artifacts/pretraining/corpus.txt")
    parser.add_argument("--manifest", default="artifacts/pretraining/drive-corpus-manifest.json")
    parser.add_argument("--append-path", default="", help="Optional repository TXT file to include in addition to Drive.")
    args = parser.parse_args()

    session = drive_storage.drive_session()
    root_id = drive_storage.folder_id()
    records = []
    seen = set()
    scanned = accepted = duplicates = skipped = 0
    total_chars = 0
    errors = []

    sources = list(walk(session, root_id))
    cumulative = [(item, path) for item, path in sources
                  if item.get("name", "").startswith("hebrew-corpus-")
                  and path.startswith("IvritLM Corpora/")]
    if len(cumulative) > 1:
        newest = max(cumulative, key=lambda pair: pair[0].get("modifiedTime", ""))
        sources = [(item, path) for item, path in sources
                   if not (item.get("name", "").startswith("hebrew-corpus-")
                           and path.startswith("IvritLM Corpora/"))]
        sources.append(newest)

    for item, relative_path in sources:
        scanned += 1
        try:
            content = fetch_text(session, item)
        except Exception as exc:
            skipped += 1
            errors.append({"path": relative_path, "error": str(exc)[:300]})
            print(json.dumps({"event": "drive_file_error", "path": relative_path, "error": str(exc)[:300]}, ensure_ascii=False))
            continue
        if not content:
            skipped += 1
            continue
        documents = [(content, relative_path)]
        if item.get("name", "").startswith("hebrew-corpus-") and relative_path.startswith("IvritLM Corpora/"):
            documents = []
            for part in re.split(r"(?m)(?=^### )", content):
                part = part.strip()
                if not part:
                    continue
                heading, separator, body = part.partition("\n")
                if separator and heading.startswith("### "):
                    documents.append((body.strip(), heading[4:].strip()))
            if not documents:
                documents = [(content, relative_path)]

        for document_text, document_path in documents:
            normalized = re.sub(r"\s+", " ", document_text).strip()
            if not normalized:
                skipped += 1
                continue
            digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
            if digest in seen:
                duplicates += 1
                continue
            seen.add(digest)
            records.append({
                "name": document_path.rsplit("/", 1)[-1],
                "path": document_path,
                "file_id": item["id"],
                "mime_type": item.get("mimeType", ""),
                "modified_time": item.get("modifiedTime"),
                "web_view_link": item.get("webViewLink"),
                "sha256": digest,
                "text": document_text,
            })
            accepted += 1
            total_chars += len(document_text)

    if errors:
        preview = "; ".join(str(item["path"]) + ": " + str(item["error"]) for item in errors[:5])
        raise SystemExit("Drive scan aborted: " + str(len(errors)) + " files could not be read; refusing to train on an incomplete corpus. " + preview)

    append_path = Path(args.append_path) if args.append_path else None
    if append_path:
        if not append_path.is_file() or append_path.suffix.lower() != ".txt":
            raise SystemExit("--append-path must be an existing repository .txt file")
        content = append_path.read_text(encoding="utf-8-sig").strip()
        digest = hashlib.sha256(re.sub(r"\s+", " ", content).strip().encode("utf-8")).hexdigest()
        if content and digest not in seen:
            records.append({"name": append_path.name, "path": str(append_path), "file_id": None,
                            "mime_type": "text/plain", "modified_time": None, "web_view_link": None,
                            "sha256": digest, "text": content})
            accepted += 1
            total_chars += len(content)
        elif digest in seen:
            duplicates += 1

    if not records:
        raise SystemExit("No usable text documents were found in DRIVE_FOLDER_ID. Check the folder and Drive read permissions.")

    output = Path(args.output)
    manifest_path = Path(args.manifest)
    output.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    chunks = []
    for record in records:
        chunks.append(f"### {record['path']}\n\n{record['text']}")
    corpus = "\n\n".join(chunks).strip() + "\n"
    output.write_text(corpus, encoding="utf-8")
    corpus_hash = hashlib.sha256(output.read_bytes()).hexdigest()
    manifest = {
        "source": "google-drive-recursive-scan",
        "drive_folder_id": root_id,
        "scanned_files": scanned,
        "accepted_unique_documents": accepted,
        "duplicates": duplicates,
        "skipped_or_unreadable": skipped,
        "total_characters": total_chars,
        "corpus_bytes": output.stat().st_size,
        "corpus_sha256": corpus_hash,
        "documents": [{k: v for k, v in r.items() if k != "text"} for r in records],
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"event": "drive_corpus_ready", **{k: manifest[k] for k in (
        "scanned_files", "accepted_unique_documents", "duplicates",
        "skipped_or_unreadable", "total_characters", "corpus_bytes", "corpus_sha256"
    )}}, ensure_ascii=False))


if __name__ == "__main__":
    main()
