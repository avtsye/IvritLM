import json
import torch

from ivritlm.config import ModelConfig, TrainConfig
from ivritlm.model import IvritLM
from ivritlm.training import train
from scripts.evaluate import evaluate


def test_training_creates_untouched_holdout_evaluation(tmp_path):
    corpus = tmp_path / "corpus.txt"
    corpus.write_text(("שלום עולם. זהו טקסט אימון ובדיקה בעברית. " * 300), encoding="utf-8")
    output = tmp_path / "out"
    config = ModelConfig(context_length=16, d_model=32, n_heads=4, n_layers=1, dropout=0.0)
    train(str(corpus), str(output), config,
          TrainConfig(steps=1, batch_size=2, learning_rate=0.001, validation_fraction=0.05))
    result = evaluate(output / "checkpoint.pt", corpus, output / "evaluation.json", max_batches=4)
    saved = json.loads((output / "evaluation.json").read_text(encoding="utf-8"))
    assert result["validation_tokens"] > 0
    assert saved["evaluation_type"] == "held-out-next-byte-prediction"
    assert saved["perplexity"] >= 1
