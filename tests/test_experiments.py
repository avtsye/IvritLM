from scripts.run_experiments import run


def test_experiment_runner_compares_presets_on_same_corpus(tmp_path):
    corpus = tmp_path / "corpus.txt"
    corpus.write_text(("שלום עולם. טקסט עברי לבדיקה של ניסוי מודלים. " * 300), encoding="utf-8")
    result = run(corpus, tmp_path / "experiments", steps=1, max_preset="tiny", context_length=16)
    assert result["ranking_by_validation_loss"] == ["tiny"]
    assert (tmp_path / "experiments" / "comparison.json").is_file()
