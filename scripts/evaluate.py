"""Deterministic held-out evaluation for a trained IvritLM byte-token checkpoint."""
import argparse
import hashlib
import json
import math
from pathlib import Path

import torch

from ivritlm.config import ModelConfig
from ivritlm.model import IvritLM
from ivritlm.tokenizer import ByteTokenizer


def evaluate(checkpoint_path, corpus_path, output_path, context_limit=512, max_batches=200):
    state = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
    if state.get("tokenizer_type") != "utf8-byte-v1":
        raise ValueError("This evaluator currently supports utf8-byte-v1 checkpoints only.")
    config = ModelConfig(**state["model_config"])
    model = IvritLM(config)
    model.load_state_dict(state["model_state_dict"])
    model.eval()

    corpus = Path(corpus_path).read_text(encoding="utf-8-sig").strip()
    if len(corpus) < config.context_length * 2:
        raise ValueError("Evaluation corpus is too short for a held-out split.")
    digest = hashlib.sha256(corpus.encode("utf-8")).hexdigest()
    ids = torch.tensor(ByteTokenizer().encode(corpus), dtype=torch.long)
    split = max(config.context_length + 2, int(ids.numel() * 0.95))
    validation = ids[split:]
    if validation.numel() <= config.context_length + 1:
        raise ValueError("Held-out validation partition is too small.")
    batch_losses = []
    with torch.no_grad():
        count = min(max_batches, max(1, (validation.numel() - 1) // config.context_length))
        for index in range(count):
            start = (index * config.context_length) % (validation.numel() - config.context_length - 1)
            x = validation[start:start + config.context_length].unsqueeze(0)
            y = validation[start + 1:start + config.context_length + 1].unsqueeze(0)
            _, loss = model(x, y)
            batch_losses.append(float(loss.item()))
    mean_loss = sum(batch_losses) / len(batch_losses)
    result = {
        "evaluation_type": "held-out-next-byte-prediction",
        "checkpoint_global_step": int(state.get("global_step", 0)),
        "checkpoint_tokenizer": state["tokenizer_type"],
        "corpus_sha256": digest,
        "corpus_characters": len(corpus),
        "validation_tokens": int(validation.numel()),
        "batches": len(batch_losses),
        "mean_loss": mean_loss,
        "perplexity": math.exp(min(mean_loss, 20)),
        "warning": "This is a small internal benchmark, not a measure of general language understanding or conversational quality."
    }
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    Path(output_path).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False))
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", required=True)
    parser.add_argument("--corpus", required=True)
    parser.add_argument("--output", default="artifacts/pretraining/evaluation.json")
    parser.add_argument("--max-batches", type=int, default=200)
    args = parser.parse_args()
    evaluate(args.checkpoint, args.corpus, args.output, max_batches=args.max_batches)


if __name__ == "__main__":
    main()
