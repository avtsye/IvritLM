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
- **Admin dashboard:** static files are served through Raw.githack. The dashboard is token-free and public. Operators fill in workflow parameters on the dashboard; it opens a prefilled GitHub Issue for one approval click. An owner-only GitHub Actions dispatcher validates the request and automatically starts the selected workflow. The dashboard also reads public workflow history. No GitHub App, Client ID, PAT, Render service, or browser credential is required. Since the repository is public, the Issue payload (including any pasted text) is public too; only submit material that may be published.
- **Independent language modules:** the training workflows support module IDs so checkpoints and Drive registry manifests can be kept separate; verify workflow inputs before starting a new module.
- **GGUF:** exports through a GPT-2-compatible bridge and the pinned llama.cpp converter. A valid GGUF header alone is not runtime proof; the complete workflow must load and run inference before publishing.
- **Evaluation:** pretraining calculates next-byte loss and perplexity on a holdout and stores a report beside the model version. A Tiny/Small/Medium experiment workflow compares model sizes on the same Drive corpus. This is not yet a comprehensive Hebrew language or conversational benchmark.
- **Compute:** GitHub-hosted CPU is suitable only for tiny experiments. Real pretraining needs a substantially larger approved corpus and suitable compute.

## Dashboard and workflow operation

Open the [Raw.githack dashboard](https://raw.githack.com/avtsye/IvritLM/main/site/index.html).

The dashboard uses two separate GitHub surfaces:
- **Issues** for source requests, training/evaluation requests, bug reports, and feature suggestions.
- **Actions** for manually starting source intake, text ingestion, pretraining, chat tuning, Drive audit, evaluation, and experiments.

Opening Issues requires a GitHub account. Starting workflows requires the account to have repository Actions permissions. The dashboard itself requires no login or token and cannot grant permissions. Public Issue content is never executed automatically; a maintainer reviews requests before starting workflows.

The four Google Drive values remain stored as GitHub repository Actions secrets. Never put them in the dashboard or an Issue.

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

- `.github/workflows/` — CI, source intake, smoke training, and manual training/evaluation workflows.
- `.github/ISSUE_TEMPLATE/` — structured request forms for the management dashboard.
- `data/smoke/` — synthetic test text only; not training data.
- `docs/` — architecture, data policy, operations, and maintenance guides.
- `ivritlm/` — tokenizer, Transformer, configuration, and training loop.
- `scripts/` — training, Drive storage/authentication, and GGUF export.
- `site/` — static Raw.githack management dashboard.
- `tests/` — automated tests.

## Limitations and next milestones

The baseline still uses bytes rather than efficient subword tokens, and the hosted workflow is CPU-only and bounded. Teacher-student distillation and a full task-based Hebrew evaluation suite are not implemented yet. The GGUF bridge is an initial GPT-2-compatible export path; it is not a claim of runtime-validated compatibility until conversion and runtime tests pass. The current system is an experimental pipeline, not a trained, production-ready Hebrew assistant. A full-scale Hebrew subword tokenizer, meaningful evaluation suite, GPU training path, and demonstrated conversational quality remain future work.

Training from scratch is data- and compute-intensive. GitHub Actions is used for repeatable tests and bounded CPU experiments, not promised free GPU training. Code, dataset, and checkpoint licenses are separate questions.
