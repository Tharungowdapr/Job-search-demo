Phase 0 — Repository audit and safe defaults
Audited current stack, persistence, data sources, application flow, mail, scheduling, and deployment gaps.
Removed personal profile defaults from the current source tree; documented historical repository exposure without rewriting history.
Added local setup template, Node 22 requirement, lint/test tooling, regression tests, and dependency security update.
Validation: `npm test` passed (5 tests), `npm run lint` passed, `npm audit` found 0 vulnerabilities, and `git diff --check` passed.

Phase 1 — Profile and resume engine (complete)
Added a versioned profile schema, validated profile/history/restore APIs, fact provenance, and structured editing for skills, projects, experience, achievements, preferences, and work authorization.
Added tagged SDE/ML selection, completeness/format checks, cached single-column selectable-text PDF/DOCX exports, and editable cover letters capped at 180 words.
PDF/DOCX text is post-checked against profile facts; resume parsing stays local and suggestions require user confirmation.
Validation: 18 unit tests pass, including exported text provenance; ESLint, targeted Prettier, syntax checks, and npm audit pass.
