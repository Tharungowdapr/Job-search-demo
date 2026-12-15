Phase 0 — Repository audit and safe defaults
Audited current stack, persistence, data sources, application flow, mail, scheduling, and deployment gaps.
Removed personal profile defaults from the current source tree; documented historical repository exposure without rewriting history.
Added local setup template, Node 22 requirement, lint/test tooling, regression tests, and dependency security update.
Validation: `npm test` passed (5 tests), `npm run lint` passed, `npm audit` found 0 vulnerabilities, and `git diff --check` passed.

Phase 1 — Profile and resume engine (in progress)
Added a versioned structured profile schema with validation for identity, education, skills, evidence bullets, preferences, and fact sources.
Added validated local profile read/write/history endpoints and deterministic SDE/ML bullet selection by existing fact IDs.
Profile edits now replace stale resume provenance with user confirmation; parser uploads still require explicit fact selection.
Remaining: structured editor and version restore UI, template preview/rendering, PDF/DOCX export, and complete fact mapping from current profile fields.
