# Asset Engineering Library (FMEA, maintenance activities, task safety)

MEMS Admin → Modules → Asset Management → Metadata → **Asset Engineering Library**.

## What it holds

- **Sectors** (24) and **assets** found in them (77 asset types in this batch), each built from **assemblies**.
- **Assemblies** (95 listed): 19 are authored in depth in batch 1 (cross-sector core); the rest are listed as `PLANNED` with their function and components so every asset is already traceable to its assemblies.
- For every authored assembly:
  - function, performance standard, operating context, components, disciplines and hazardous energy sources (SAF `hazardousEnergy` codes);
  - **FMEA**: failure mode, mechanism, causes, local and end effect, detection methods, severity, occurrence and detection ratings, RPN and criticality. Each row is linked to the universal failure mode master;
  - **activities** in every one of the 19 maintenance subcategories (MT01.01 … MT03.08). Each activity addresses named failure modes, with nature, objective, trigger and reference frequency;
  - **tasks** for each activity: machine state, ordered steps with hold points, acceptance criteria, tools, spares, PPE, duration, crew and disciplines. Isolation and reinstatement steps are generated from the energy sources;
  - **SAF decision tree** answers on every task, with the verdict (activity class, reason, exception flag), the question path and the permits required by the class and additional classes;
  - **risk assessment** per hazard on every task: SAF hazard, energy source, exposure, consequence, injuries, impact, initial rating (P × S × E × A), mitigations from the SAF control library in hierarchy order (HC01 elimination … HC05 PPE) with a task-specific instruction, verification and status, the score after each mitigation is closed, and the residual score when all are closed.

Batch 1 totals: 136 failure modes, 395 activities, 430 tasks, 1,887 steps, 800 hazard risk assessments and 3,283 mitigations. No residual risk is intolerable on the default matrix.

## Source of truth: GitHub

- `backend/assetEngineeringData/library.json`: header, sectors and assets.
- `backend/assetEngineeringData/assemblies/<CODE>.json`: one file per assembly. Edit these in GitHub and open a PR.
- `tools/asset-engineering/`: the authoring kit used to write batch content. It contains:
  - `content/*.ts`, the compact authored content;
  - `profiles.ts`, the task hazard profiles that bind maintenance methods to SAF hazards, energy, controls and decision-tree facts;
  - `build.ts`, which regenerates the JSON. Run it with `node --import tsx tools/asset-engineering/build.ts`.
- Derived values are recomputed on every publication, upload and Admin save, so they never need to be edited by hand: RPN, criticality, scores, bands, score after closure, residual, verdict, permits, roll-ups and statistics. Record codes (assemblies, failure modes, activities, tasks, risks) are stable: existing codes are kept and new records get the next free number.

## Database and runtime

- On start-up in development, the bundled source is validated against the controlled masters. These are the SAF hazards, energy, mitigations, injuries, impacts, permits, PPE and activity classes, plus maintenance subcategories, disciplines, frequencies and the failure mode master. It is then published as an immutable, checksum-verified release under `module_workspaces/AST/engineering_library/pointer`, with one gzip part per assembly, and read back before it is marked verified.
- Runtime reads come only from the database; there is no bundled-file fallback.
- If the active release is a GitHub release, a new GitHub release replaces it. If the active release was approved in MEMS Admin, a newer GitHub release waits as **pending review**; a super administrator activates it with a recorded reason.
- `/health?masterSync=1` reports `engineeringLibrary` verification for the deployed revision.

## Review and control in MEMS Admin

- **Browse** any release or draft: assemblies, assets and sectors (rich tables), then assembly → FMEA, components and activities → activity → tasks → task (decision tree, steps, risks) → hazard risk (initial, mitigations in hierarchy order, residual).
- **Download** a release or a draft as a complete library JSON, and the **JSON schema** (draft 2020-12; derived fields are marked `readOnly`).
- **Drafts**: create from the active release, then create, edit and delete at every level: library header, sectors, assets, assemblies, components, failure modes, activities, tasks, steps, risks and mitigations. Every form is verified before it is applied; the server validates and recalculates on save.
- **Upload JSON**: a complete library file becomes a new draft. Each assembly is validated and rejected assemblies are listed. It never goes live directly.
- **Workflow**: validate → submit (writer) → approve or return (super administrator). A person who created, edited or submitted the draft cannot approve it, and approval publishes exactly the submitted checksum. Any earlier verified release can be reactivated (rollback) with a reason. Every write is audited; at most 8 drafts are open at once.

## Limits

Reference engineering content only. Installed equipment manuals, OEM limits, site isolation procedures, the organization risk matrix and legal requirements govern at adoption. Nothing in the library authorizes execution. Planned assemblies are authored in later batches. Mapping to the organization’s existing V3 asset class and assembly codes follows once the catalogue export is supplied.
