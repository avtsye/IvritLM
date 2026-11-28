# IvritLM

**IvritLM** is an experimental, open-source Hebrew-first language model trained from randomly initialized weights.

> **Status: early prototype.** The repository contains a small decoder-only Transformer, a UTF-8 byte tokenizer baseline, incremental training code, Google Drive checkpoint persistence, and an initial GGUF export path. No useful or production-ready model has been trained or published. The bundled Hebrew text is synthetic smoke-test material only.

## Current implementation

- **Model:** PyTorch decoder-only Transformer with causal self-attention and tied token/output embeddings. The training loop supports gradient accumulation and automatic CUDA mixed-precision selection (BF16 where supported, otherwise FP16); CPU runs default to full precision.
- **Initialization:** random weights for the first run; later runs restore and continue the previous checkpoint.
- **Tokenizer:** deterministic UTF-8 byte tokenizer (258 IDs, including BOS/EOS). It handles Hebrew reliably but is inefficient; a trained Hebrew subword tokenizer is still a major outstanding milestone.
- **Incremental training:** restores model weights, optimizer state, global step, and RNG state; each run adds the requested number of optimizer steps. Training reserves separate train, validation, and untouched final holdout partitions. Metrics include loss, perplexity, elapsed time, and estimated tokens/second.
- **Persistence:** Google Drive stores checkpoints, tokenizer metadata, manifests, metrics, GGUF files, and corpus candidates. GitHub Actions artifacts are a 14-day secondary copy.
- **Source intake:** bounded public GitHub repositories, web pages, pasted text, and TXT files can be converted into Hebrew corpus candidates, deduplicated, provenance-tracked, and saved to Drive. Before every pretraining run, `scripts/build_drive_corpus.py` recursively scans the configured Drive folder, imports supported text files, PDF, DOCX, and Google Docs, normalizes and deduplicates content, and creates a run-specific corpus plus provenance manifest. Generated model archives and root metadata are excluded. The newest cumulative `IvritLM Corpora/hebrew-corpus-*.txt` snapshot is included and split back into source documents; older snapshots are skipped so history is not duplicated. A file-read error aborts the run rather than silently training on a partial corpus. Scanned-image PDFs are not OCRed. Rights must be reviewed manually.
- **Admin dashboard:** static files are served through raw.githack. The dashboard reads public workflow history from GitHub and opens GitHub Actions workflow pages for manual execution. It includes source intake, full-Drive pretraining, training precision controls, evaluation and experiment entry points. There is no Render server and no GitHub token in browser code.
- **Independent language modules:** the dashboard can create isolated modules by ID. Each module has its own checkpoint, GGUF, model configuration, and Drive registry manifest; `default` continues the original IvritLM checkpoint.
- **GGUF:** exports through a GPT-2-compatible bridge and the pinned llama.cpp converter. A valid GGUF header alone is not runtime proof; the complete workflow must load and run inference before publishing.
- **Evaluation:** every pretraining run calculates next-byte loss and perplexity on an untouched final 5% holdout and stores the report beside the model version. A reproducible Tiny/Small/Medium experiment workflow compares model sizes on the same Drive corpus. This is not yet a comprehensive Hebrew language or conversational benchmark.
- **Compute:** GitHub-hosted CPU is suitable only for tiny experiments. Real pretraining needs a substantially larger approved corpus and suitable compute.

## Dashboard and workflow operation

Open the [Raw.githack dashboard](https://raw.githack.com/avtsye/IvritLM/main/site/index.html). The dashboard remains a static Raw.githack page and uses a least-privilege GitHub App Device Flow for direct operations. Configure an app with Actions read/write and Contents read, install it only on this repository, enable Device Flow, and enter its public Client ID in the dashboard. The dashboard dispatches workflows, displays job steps, downloads logs and artifacts, and can cancel or retry runs. The short-lived access token exists only in page memory and is never persisted. Only the allowlisted GitHub account avtsye can use the control panel. See the Hebrew GitHub App setup guide at docs/GITHUB_APP_SETUP.he.md.

The four Google Drive values remain stored as GitHub repository Actions secrets. No `GH_TOKEN`, `ADMIN_KEY`, or Render environment is required.

## One-time Google Drive setup

See [the Hebrew setup guide](docs/TRAINING.he.md) or [the English guide](docs/TRAINING.md). The workflow uses a Google OAuth refresh token stored as GitHub Actions secrets; credentials are never committed to this repository. Full recursive reading of existing Drive files requires the refresh token to have been granted the `drive.readonly` scope in addition to `drive.file`; an older token authorized only for `drive.file` must be re-authorized before the new full-Drive scan can work.

## Where the model is stored

- **Model source code:** `ivritlm/` in this repository.
- **Latest durable checkpoint:** Google Drive, referenced by root-level `latest.json`.
- **Versioned Drive layout:** `IvritLM Models/<module-version>/`.
- **GGUF exports:** stored in the same versioned folder.
- **Tokenizer, metrics, and run manifests:** stored alongside the checkpoint and GGUF.

The actual trained weights are not committed to this Git repository and are not hosted by the dashboard page.

## Repository map

- `.github/workflows/` — CI, source intake, smoke training, and manual incremental pretraining.
- `configs/` — experiment configuration examples.
- `data/smoke/` — synthetic test text only; not training data.
- `docs/` — architecture, data policy, operations, and maintenance guides.
- `ivritlm/` — tokenizer, Transformer, configuration, and training loop.
- `scripts/` — training, Drive storage/authentication, and GGUF export.
- `tests/` — automated tests.

## Limitations and next milestones

The baseline still uses bytes rather than efficient subword tokens, and the hosted workflow is CPU-only and bounded. Teacher-student distillation and a full task-based Hebrew evaluation suite are not implemented yet. The GGUF bridge is an initial GPT-2-compatible export path; it is not a claim of runtime-validated compatibility until conversion and runtime tests pass. The current system is an experimental pipeline, not a trained, production-ready Hebrew assistant. A full-scale Hebrew subword tokenizer, meaningful evaluation suite, GPU training path, and demonstrated conversational quality remain future work.

Training from scratch is data- and compute-intensive. GitHub Actions is used for repeatable tests and bounded CPU experiments, not promised free GPU training. Code, dataset, and checkpoint licenses are separate questions.
