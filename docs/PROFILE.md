# Candidate profile and resume facts

Northstar stores the current browser form profile for compatibility and a versioned structured profile for evidence-aware workflows. The contract is in [`profile.schema.json`](../profile.schema.json); `profile.mjs` validates it before server storage.

## Local endpoints

- `GET /api/profile` returns the structured profile and current revision.
- `PUT /api/profile` validates and saves a profile. A changed profile increments its revision and retains up to 20 prior snapshots.
- `GET /api/profile/history` lists saved revisions; the profile screen can restore one as a new revision. Snapshots are local in `data/workspace.json`.

The structured record supports identity and work authorization, links, education, grouped skills with proficiency, project stacks/links/verified metrics, evidence bullets for projects and experience, optional achievements, and search preferences. The profile screen can add skills, projects, experience, achievements, work authorization answers, and notice period. Leave a fact empty when it has not been provided. Resume selection returns existing entry and bullet IDs; it does not generate or rewrite claims. Profile facts may cite user confirmation, a resume, or a source URL. Editing a resume-derived legacy profile field changes its provenance to direct user confirmation.

## Resume variants

The deterministic `sde` and `ml` templates set section order and emphasis tags. `selectResumeBullets(profile, variant, jobKeywords)` returns only IDs already present in the validated profile. The fact-only preview filters tagged bullets and offers selectable-text, single-column PDF and DOCX exports. Both formats are cached by profile revision, selected job, variant, and tags under ignored `data/resume-exports/`. Exported text is checked against profile fact tokens. A local completeness meter flags missing profile sections; it is not a third-party ATS score. Cover-letter drafts use at most two existing evidence bullets, have a 180-word limit, remain editable, and are never sent automatically. Employer-specific ATS behavior is not guaranteed.

Resume uploads remain in ignored local `data/resumes/`; PDF/DOCX parsing produces suggestions that must be checked before they are added. The extraction code does not OCR scanned documents. Metrics, achievements, employer names, and dates must be confirmed by the user before they are used in application materials.
