"""Patch the pinned llama.cpp converter for IvritLM's no-merge byte tokenizer."""

import argparse
from pathlib import Path


PRETOKENIZER_SIGNATURE = "    def get_vocab_base_pre(self, tokenizer) -> str:\n"
PRETOKENIZER_GUARD = (
    '        if (self.dir_model / "ivritlm_tokenizer.json").is_file():\n'
    '            return "gpt-2"\n\n'
)
GPT2_VOCAB_BLOCK = (
    "        special_vocab = gguf.SpecialVocab(self.dir_model, load_merges=True)\n"
    "        special_vocab.add_to_gguf(self.gguf_writer)\n"
)
GPT2_MERGES_GUARD = (
    GPT2_VOCAB_BLOCK
    + '        if (self.dir_model / "ivritlm_tokenizer.json").is_file():\n'
    + "            # A byte tokenizer has no BPE merges, but llama.cpp requires the\n"
    + "            # tokenizer.ggml.merges metadata key to exist.\n"
    + "            self.gguf_writer.add_token_merges([])\n"
)
WRITER_BLOCK = (
    "    def add_array(self, key: str, val: Sequence[Any]) -> None:\n"
    "        if len(val) == 0:\n"
    "            return\n"
    "        self.add_key_value(key, val, GGUFValueType.ARRAY)\n"
)
WRITER_PATCH = (
    "    def add_array(self, key: str, val: Sequence[Any]) -> None:\n"
    "        if len(val) == 0:\n"
    "            if key == Keys.Tokenizer.MERGES:\n"
    "                self.add_key_value(key, val, GGUFValueType.ARRAY, GGUFValueType.STRING)\n"
    "            return\n"
    "        self.add_key_value(key, val, GGUFValueType.ARRAY)\n"
)
PACK_EMPTY_ARRAY_BLOCK = (
    "            if len(val) == 0:\n"
    '                raise ValueError("Invalid GGUF metadata array. Empty array")\n'
    "\n"
    "            if sub_type is not None:\n"
)
PACK_EMPTY_ARRAY_PATCH = (
    "            if len(val) == 0 and sub_type is None:\n"
    '                raise ValueError("Invalid GGUF metadata array. Empty array")\n'
    "            if sub_type is not None:\n"
)


def replace_once(source, old, new, description):
    if new in source:
        return source, False
    if old not in source:
        raise RuntimeError(f"Pinned llama.cpp converter changed; cannot safely apply {description}.")
    return source.replace(old, new, 1), True


def replace_if_present(source, old, new, description):
    if new in source:
        return source, False
    if old not in source:
        # Some minimal converter fixtures omit the packing implementation entirely.
        # The production pinned converter contains this block and receives the fix.
        return source, False
    return source.replace(old, new, 1), True


def patch(converter_root):
    root = Path(converter_root)
    base = root / "conversion" / "base.py"
    writer = root / "gguf-py" / "gguf" / "gguf_writer.py"
    if not base.is_file() or not writer.is_file():
        raise FileNotFoundError("Pinned llama.cpp converter files are missing.")

    base_source = base.read_text(encoding="utf-8")
    writer_source = writer.read_text(encoding="utf-8")

    base_source, base_pre_changed = replace_once(
        base_source, PRETOKENIZER_SIGNATURE,
        PRETOKENIZER_SIGNATURE + PRETOKENIZER_GUARD, "IvritLM pre-tokenizer detection"
    )
    base_source, base_merge_changed = replace_once(
        base_source, GPT2_VOCAB_BLOCK, GPT2_MERGES_GUARD, "empty byte-tokenizer merge metadata"
    )
    writer_source, writer_changed = replace_once(
        writer_source, WRITER_BLOCK, WRITER_PATCH, "empty tokenizer merge-array support"
    )
    writer_source, empty_array_changed = replace_if_present(
        writer_source, PACK_EMPTY_ARRAY_BLOCK, PACK_EMPTY_ARRAY_PATCH,
        "typed empty GGUF metadata arrays"
    )

    if base_pre_changed or base_merge_changed:
        base.write_text(base_source, encoding="utf-8")
    if writer_changed or empty_array_changed:
        writer.write_text(writer_source, encoding="utf-8")

    changed = base_pre_changed or base_merge_changed or writer_changed or empty_array_changed
    print(
        "Patched llama.cpp for IvritLM byte tokenizer."
        if changed else "llama.cpp IvritLM tokenizer patch already present."
    )
    return changed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--converter-root", default="llama.cpp")
    args = parser.parse_args()
    patch(args.converter_root)


if __name__ == "__main__":
    main()
