# Security notes

## Local API

- Northstar binds `127.0.0.1` only. Unknown `Host` headers are rejected.
- Every mutating call (`POST`, `PUT`, `PATCH`, `DELETE`) must send the
  `x-northstar-csrf` header that matches the `northstar_csrf` cookie
  (double-submit token). The cookie is set with `SameSite=Strict`.
- Requests with an `Origin` header must come from `http://127.0.0.1:PORT` or
  `http://localhost:PORT`.
- Browser UI built DOM strings are escaped with `escapeHtml` or written with
  `textContent`. Profile photos accept only `data:image/...` URLs.

## Secret vault

Provider keys are encrypted with AES-256-GCM. The master key is taken from
`LLM_VAULT_KEY` when set. Otherwise it is stored behind the operating system
protector: Windows DPAPI (`ProtectedData`, CurrentUser), macOS Keychain, or
Linux libsecret. A legacy plaintext `data/llm-vault.master` file is migrated
into OS protection on the next run. Hosted deployments must set
`LLM_VAULT_KEY`.

## Git history (personal data from the initial commit)

The first pushed commit contains personal profile information. This repository
does not rewrite history automatically. To remove it:

1. Rotate any credentials or tokens that existed when the history was pushed.
2. Install `git-filter-repo` and back up the repository.
3. Remove the file or replace personal fields in every revision, for example:
   `git filter-repo --path data/workspace.json --invert-paths` and
   `git filter-repo --replace-text replacements.txt`.
4. Force-push the rewritten branches and tags: `git push --force --all` and
   `git push --force --tags`.
5. Ask every collaborator to re-clone. GitHub may keep cached commits; contact
   GitHub Support to purge them if the data is sensitive.

## Automated actions

All automated actions write to `audit_log` (or the workspace audit list in
legacy JSON mode). No automated action runs when `settings.paused` is true.
No scraping, login automation, CAPTCHA/MFA bypass, or invented profile facts.
