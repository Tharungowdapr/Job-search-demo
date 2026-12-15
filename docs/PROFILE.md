# Candidate profile and resume facts

Northstar stores the current browser form profile for compatibility and a versioned structured profile for evidence-aware workflows. The contract is in [`profile.schema.json`](../profile.schema.json); `profile.mjs` validates it before server storage.

## Local endpoints

- `GET /api/profile` returns the structured profile and current revision.
- `PUT /api/profile` validates and saves a profile. A changed profile increments its revision and retains up to 20 prior snapshots.
- `GET /api/profile/history` lists saved revisions. Snapshots are local in `data/workspace.json`.

The structured record supports identity and work authorization, links, education, grouped skills with proficiency, evidence bullets for projects and experience, optional achievements, and search preferences. Leave a fact empty when it has not been provided. Resume selection returns existing entry and bullet IDs; it does not generate or rewrite claims. Profile facts may cite user confirmation, a resume, or a source URL. Editing a resume-derived legacy profile field changes its provenance to direct user confirmation.

## Resume variants

The deterministic `sde` and `ml` templates set section order and emphasis tags. `selectResumeBullets(profile, variant, jobKeywords)` returns only IDs already present in the validated profile. This is the safe selection primitive for a later model-based tailoring stage. It does not yet render or export PDF/DOCX, and the current profile screen has not yet been replaced with the full structured editor.

Resume uploads remain in ignored local `data/resumes/`; PDF/DOCX parsing produces suggestions that must be checked before they are added. The extraction code does not OCR scanned documents. Metrics, achievements, employer names, and dates must be confirmed by the user before they are used in application materials.
