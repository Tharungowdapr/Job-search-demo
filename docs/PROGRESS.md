Phase 0 — Repository audit and safe defaults
Audited current stack, persistence, data sources, application flow, mail, scheduling, and deployment gaps.
Removed personal profile defaults from the current source tree; documented historical repository exposure without rewriting history.
Added local setup template, Node 22 requirement, lint/test tooling, regression tests, and dependency security update.
Validation: `npm test` passed (5 tests), `npm run lint` passed, `npm audit` found 0 vulnerabilities, and `git diff --check` passed.

Phase 1 — Profile and resume engine (in progress)
Added a versioned structured profile schema, validated local profile/read/history/restore endpoints, and direct-user fact provenance.
Added an editor for skills/projects/experience, tagged SDE/ML fact selection, profile version restore, and browser print-to-PDF preview.
Resume extraction still requires explicit fact selection; profile claims are selected from stored facts without model rewriting.
Remaining: DOCX export/artifact caching, complete nested-field editing, cover letter generation, and broader unit/E2E coverage.
