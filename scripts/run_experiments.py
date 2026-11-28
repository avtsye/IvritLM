"""Run a reproducible model-size comparison on one fixed corpus."""
import argparse
import json
from pathlib import Path

from ivritlm.config import ModelConfig, TrainConfig
from ivritlm.training import train


PRESETS = {
    "tiny": {"d_model": 32, "n_layers": 1, "n_heads": 2},
    "small": {"d_model": 64, "n_layers": 2, "n_heads": 4},
    "medium": {"d_model": 128, "n_layers": 4, "n_heads": 4},
}


def run(corpus, output, steps=10, max_preset="small", context_length=64):
    order = ["tiny", "small", "medium"]
    selected = order[:order.index(max_preset) + 1]
    root = Path(output)
    root.mkdir(parents=True, exist_ok=True)
    results = []
    for name in selected:
        shape = PRESETS[name]
        config = ModelConfig(context_length=context_length, **shape)
        training = TrainConfig(steps=steps, batch_size=2, learning_rate=3e-4,
                               seed=42, validation_fraction=0.05, log_interval=max(1, steps // 5),
                               gradient_accumulation_steps=1, mixed_precision="auto")
        metrics = train(corpus, root / name, config, training, device_name="cuda" if __import__("torch").cuda.is_available() else "cpu")
        results.append({"preset": name, **metrics})
    comparison = {
        "corpus_sha256": results[0]["corpus_sha256"] if results else None,
        "steps_per_model": steps,
        "selection_note": "Lower validation loss is better only within this fixed corpus and compute budget; parameter count and elapsed time must also be considered.",
        "results": results,
        "ranking_by_validation_loss": [item["preset"] for item in sorted(results, key=lambda item: item["final_validation_loss"])],
    }
    (root / "comparison.json").write_text(json.dumps(comparison, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(comparison, ensure_ascii=False))
    return comparison


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--corpus", required=True)
    parser.add_argument("--output", default="artifacts/experiments")
    parser.add_argument("--steps", type=int, default=10)
    parser.add_argument("--max-preset", choices=list(PRESETS), default="small")
    parser.add_argument("--context-length", type=int, default=64)
    args = parser.parse_args()
    if not 1 <= args.steps <= 100:
        raise SystemExit("steps must be 1..100 for bounded hosted CPU experiments")
    run(args.corpus, args.output, args.steps, args.max_preset, args.context_length)


if __name__ == "__main__":
    main()
