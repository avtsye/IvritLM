# IvritLM management dashboard

## Purpose

The static dashboard in `site/` is served through Raw.githack:

https://raw.githack.com/avtsye/IvritLM/main/site/index.html

It does not authenticate users, store credentials, request a GitHub App Client ID, or hold an access token. It reads the latest public GitHub Actions runs through the unauthenticated GitHub REST API.

## Operating model

The dashboard separates requests from privileged operations:

1. **GitHub Issues** are used for source requests, training/evaluation requests, bug reports, and feature suggestions. Issue Forms collect structured information and keep a traceable discussion.
2. **GitHub Actions** remain the execution environment for source intake, text ingestion, pretraining, chat tuning, Drive audit, evaluation, and experiments. The dashboard links to the official workflow pages.
3. A maintainer reviews each request and starts the appropriate workflow from GitHub. An Issue does not automatically execute code, start training, or trust user-provided data.
4. Workflow logs and artifacts are visible from the linked run page, subject to GitHub repository visibility and account permissions.

## Authentication and permissions

- The dashboard is public and read-only. No password, personal access token, GitHub App, Client ID, or browser credential is required.
- Creating an Issue requires a GitHub account signed in on GitHub. The user does not authenticate to the dashboard.
- Starting a workflow requires the signed-in GitHub account to have the necessary repository Actions permissions (normally write access).
- Repository owners and collaborators manage access through GitHub repository permissions. The dashboard cannot grant permanent access or bypass GitHub authorization.
- Google Drive credentials remain in GitHub Actions repository secrets and are never exposed to the dashboard.

## Safety and data handling

- Do not paste private, confidential, copyrighted, or sensitive material into public Issues.
- Issue forms request source URLs and descriptions, not raw datasets or credentials.
- An Issue is a request for human review, not approval to train.
- Workflow dispatch is intentionally manual. Public Issue content is untrusted input and must never be executed automatically.
- Review source rights, privacy, provenance, and quality before training.

## Workflow entry points

- Source intake: `.github/workflows/train.yml`
- Text ingestion: `.github/workflows/ingest-text.yml`
- Base training: `.github/workflows/pretrain.yml`
- Chat tuning: `.github/workflows/chat-tuning.yml`
- Drive audit: `.github/workflows/drive-audit.yml`
- Evaluation: `.github/workflows/evaluate.yml`
- Experiments: `.github/workflows/experiments.yml`

## Public API limitations

Recent run history is read without authentication. GitHub may rate-limit anonymous API requests; if the dashboard cannot refresh, use the direct Actions link. No private repository information or secrets are queried.
