from pathlib import Path

from scripts.patch_llama_cpp import patch


def test_patch_is_idempotent_and_emits_empty_merge_metadata(tmp_path: Path):
    root = tmp_path / "llama.cpp"
    (root / "conversion").mkdir(parents=True)
    (root / "gguf-py" / "gguf").mkdir(parents=True)
    (root / "conversion" / "base.py").write_text(
        "    def get_vocab_base_pre(self, tokenizer) -> str:\n"
        "        return \"gpt-2\"\n\n"
        "    def _set_vocab_gpt2(self) -> None:\n"
        "        special_vocab = gguf.SpecialVocab(self.dir_model, load_merges=True)\n"
        "        special_vocab.add_to_gguf(self.gguf_writer)\n",
        encoding="utf-8",
    )
    (root / "gguf-py" / "gguf" / "gguf_writer.py").write_text(
        "    def add_array(self, key: str, val: Sequence[Any]) -> None:\n"
        "        if len(val) == 0:\n"
        "            return\n"
        "        self.add_key_value(key, val, GGUFValueType.ARRAY)\n",
        encoding="utf-8",
    )

    assert patch(root) is True
    base = (root / "conversion" / "base.py").read_text(encoding="utf-8")
    writer = (root / "gguf-py" / "gguf" / "gguf_writer.py").read_text(encoding="utf-8")
    assert 'return "gpt-2"' in base
    assert "self.gguf_writer.add_token_merges([])" in base
    assert "GGUFValueType.STRING" in writer
    assert patch(root) is False
