Phase 0 — Repository audit and safe defaults
Audited current stack, persistence, data sources, application flow, mail, scheduling, and deployment gaps.
Removed personal profile defaults from the current source tree; documented historical repository exposure without rewriting history.
Added local setup template, Node 22 requirement, lint/test tooling, regression tests, and dependency security update.
Validation: `npm test` passed (5 tests), `npm run lint` passed, `npm audit` found 0 vulnerabilities, and `git diff --check` passed.

Phase 1 — Profile and resume engine (in progress)
Added a versioned structured profile schema, validated local profile/read/history endpoints, and direct-user provenance for profile edits.
Added an editor for grouped skills/projects/experience plus deterministic SDE/ML previews that select existing evidence IDs only.
The preview can be printed or saved as PDF through the browser; resume extraction still requires explicit fact selection.
Remaining: nested field editing, profile history restore UI, DOCX export/artifact caching, and broader unit/E2E coverage.
