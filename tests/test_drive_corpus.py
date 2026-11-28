from scripts.build_drive_corpus import fetch_text


class _Response:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        return None


class _Session:
    def __init__(self, content):
        self.content = content

    def get(self, *args, **kwargs):
        return _Response(self.content)


def test_short_nonempty_text_file_is_included():
    item = {"id": "file-1", "name": "short.txt", "mimeType": "text/plain", "size": "5"}
    assert fetch_text(_Session("שלום".encode("utf-8")), item) == "שלום"


def test_oversized_google_doc_export_is_rejected(monkeypatch):
    import scripts.build_drive_corpus as corpus

    monkeypatch.setattr(corpus, "MAX_FILE_BYTES", 4)
    item = {
        "id": "doc-1",
        "name": "document",
        "mimeType": corpus.GOOGLE_DOC_MIME,
    }
    try:
        fetch_text(_Session(b"12345"), item)
    except RuntimeError as exc:
        assert "extraction limit" in str(exc)
    else:
        raise AssertionError("Oversized Google Docs export must fail explicitly.")
