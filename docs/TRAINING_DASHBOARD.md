# IvritLM management dashboard

## Static dashboard

The dashboard is served through Raw.githack:

https://raw.githack.com/avtsye/IvritLM/main/site/index.html

It is a public static page. It does not ask for a GitHub password, personal access token, GitHub App Client ID, or store credentials in the browser. It reads recent public Actions runs through the unauthenticated GitHub REST API.

## Start a workflow from the dashboard

1. Select a process in the **Workflow request form** on the dashboard.
2. Fill in its fields on the dashboard itself.
3. Press **Continue to GitHub approval**. The page builds a prefilled GitHub Issue URL and opens it in a new tab.
4. Check the prepared request and press **Submit new issue** in GitHub. This is the one approval action.
5. The `.github/workflows/dashboard-dispatch.yml` workflow starts from the `issues: opened` event. It verifies that the issue author is exactly the repository owner `avtsye`, checks a versioned payload against a strict workflow/input allowlist, then calls GitHub's workflow-dispatch API for the selected workflow on `main`.
6. The selected Actions workflow starts automatically. No second Run workflow click is needed. The dashboard's **Recent runs** area refreshes the public Actions history.

Only these workflows are accepted by the dispatcher: `train.yml`, `ingest-text.yml`, `pretrain.yml`, `chat-tuning.yml`, `evaluate.yml`, `experiments.yml`, and `drive-audit.yml`. Input types, values, sizes, and selected numeric ranges are checked before dispatch. Issues that do not contain the dashboard payload are ignored. Issues opened by anyone other than `avtsye` are not dispatched.

## Important public-data warning

The repository is public, and the approval request is a public GitHub Issue. The payload is Base64-encoded only to preserve its structure; this is **not encryption**. Any text or JSONL included in the request is visible to the public. The dashboard limits pasted text and chat JSONL to 1,800 characters because the request is transported in a prefilled URL. Never submit passwords, tokens, personal information, private data, or material that cannot be published. For larger datasets, use a public source URL or a separately reviewed storage process.

## Security and permissions

- The dashboard is not an authentication system and cannot grant access.
- The dispatcher has an explicit actor guard for `avtsye`; other users' Issues cannot start workflows.
- The dispatcher only accepts a fixed list of workflow filenames and input names. It does not execute issue text as shell code.
- The dispatcher uses the workflow's automatically provided `GITHUB_TOKEN` with the minimum required `actions: write`, `issues: write`, and `contents: read` permissions. No user-supplied token is needed.
- Target workflows continue to validate their own input values, rights acknowledgements, and required repository secrets.
- Google Drive credentials remain in GitHub Actions repository secrets and are never placed in the dashboard or Issue.

## Non-automated requests

Bug reports and feature suggestions remain ordinary GitHub Issues and do not start workflows. The legacy Issue Forms can still be used for discussions and requests that do not need immediate execution.

## Workflow history

Recent run history is read anonymously from the public GitHub Actions API. GitHub may rate-limit anonymous requests; if refresh fails, use the direct Actions link.
