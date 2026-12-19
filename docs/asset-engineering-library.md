# Asset Engineering Library

The Asset Engineering Library is the single reference for the asset catalogue. It covers asset classes and their attributes, assemblies, failure modes, maintenance activities, tasks, and the risk assessment for each task. The asset register, organization design, maintenance assessment, preventive maintenance and safety all read from it.

- **Admin:** MEMS Admin → PRC · Asset catalog.
- **Library editor:** AST · Engineering library.

## What it holds

| Layer | Content |
| --- | --- |
| Asset dictionary | 18 groups, 123 categories, 383 subcategories, 879 attributes in 35 domains, 247 attribute profiles, 2,066 asset classes |
| Asset types | 94 engineering asset types in 24 sectors, each built from fully written assemblies |
| Fully written assemblies | 110 assemblies: 530 failure modes, 2,427 activities, 2,487 tasks, 14,346 steps, 6,984 task risk assessments, 22,846 mitigations |
| Standard assembly types | 998 types (ASM-T-nnnn): 16,906 activities and 62,728 tasks, mapped to classes 21,008 times |
| Safety catalogue | 29 hazard profiles, 161 risk scenario profiles, 49 technical families, 114 templates |
| Reference activities | 61 reference maintenance activities (REF-ACT-nnnnn), kept for planning reference; they are not mapped and not used by maintenance |

**Coverage**

- Every assembly covers all 19 maintenance subcategories (MT01.01 … MT03.08). A subcategory either has activities or records an engineering reason (30–600 characters) why it does not apply. This applies to fully written assemblies and standard types alike.
- Every asset class is accounted for in one of four ways:
  - 1,838 by mapped assemblies;
  - 124 as whole assets, such as tools and moulds, which load a single whole-asset assembly type;
  - 100 outside engineering maintenance, with a recorded basis (intangible rights, biological assets, software, land, capitalised development);
  - 4 by a specialist plan.
- The build fails if any assembly has a coverage gap, or if any class is unassigned.

### Fully written assemblies

Each fully written assembly records the following:

- **Context:** function, performance standard, operating context, components, disciplines and hazardous energy sources (SAF codes).
- **FMEA** (failure modes and effects): mode, mechanism, causes, local and end effect, detection, severity, occurrence and detection ratings, RPN and criticality. Each row is linked to the universal failure mode master.
- **Activities:** each addresses named failure modes and carries an activity type (AT01–AT15), nature, objective, trigger and reference frequency.
- **Tasks**, each with:
  - machine state and ordered steps (phase, minutes, crew, critical flag, hold points, expected result, hazards present at the step);
  - measurements, acceptance criteria, tools, spares, PPE, duration, crew, competencies, applicability and follow-up rules;
  - isolation and reinstatement steps, generated from the assembly's energy sources.
- **SAF decision tree** on every task: the answers, the verdict (activity class, reason, exception flag), the question path and the permits required.
- **Risk assessment** for each hazard on every task:
  - SAF hazard, energy source, exposure, consequence, injuries and impact;
  - initial rating (P × S × E × A);
  - mitigations from the SAF control library in hierarchy order (HC01 elimination … HC05 PPE), each with a task-specific instruction, verification and the score after it is closed;
  - the residual score once all mitigations are closed.
  - No residual risk is intolerable on the default matrix.

### Asset classes

Each class has:

- its taxonomy codes, name, description, synonyms and useful-life range;
- profiles, attributes (required and class-specific) and setup guidance (mandatory fields, usual service providers);
- an identity specification;
- an accounting integration (suggested asset, depreciation and accumulated depreciation GL accounts; finance approval required);
- its maintenance scope and its mapped assemblies;
- optionally, the engineering asset type it is linked to.

When a class is linked, new equipment of that class loads the asset type's fully written assemblies, and the class's standard assemblies stay as reference. A mapped assembly is a typical configuration: the installed equipment decides which assemblies are fitted and in what quantity.

Every class has a decided engineering basis. 346 classes are linked to an asset type; the others use their own standard assemblies. A class is linked only when the asset type is the same machine: its assemblies are all present on the equipment and nothing it needs is missing. A class keeps its standard assemblies when the asset type is a wider system, a different technology, a partial function, or would plan work that does not apply (for example pressure vessel inspections on an atmospheric tank). Each decision and its basis is listed in `docs/catalogues/class-asset-type-review.csv`.

### Standard assembly types

- Every standard type is complete to the same depth as a fully written assembly:
  - **Failure modes (FMEA):** each failure indicator maps to a failure class (`failureClasses` and `failureIndicators` in `standard-types/catalogue.json`). Each class is linked to the failure characteristic and failure mode masters. Each mode has a mechanism, causes, local and end effects, detection methods, severity, occurrence, detection and RPN. Every mode is addressed by at least one activity.
  - **Tasks:** machine state, timed steps (prepare, isolate and prove zero energy at a hold point, execute, test, reinstate, record), acceptance criteria, follow-up, crew, PPE and permits. The duration is the sum of the steps.
  - **Risk assessments:** each task has its own risks with hazard, energy source, exposure, consequence, injuries, initial rating, controls in hierarchy order with instructions and verification, and a residual rating. No residual is above the tolerable limit.
  - **Safety decision:** the SAF decision tree is answered for every task and gives its safety class.
- The depth is produced by `backend/standardTypeDepth.ts` from the type's own content and the controlled masters. It is the same every time, so it is not stored twice. Hand-written failure modes, steps, risks or decisions in a type's file are kept as written.
- `standard-depth.json` records the totals. The build and the release both fail if any type is incomplete or the totals differ.
- A MEMS administrator can accept a type as the engineering reference for classes that have no full asset type. Acceptance never authorizes execution.

## Source of truth: GitHub

`backend/assetEngineeringData/` holds the following:

| Path | Content |
| --- | --- |
| `library.json` | library header, sectors and asset types |
| `assemblies/<CODE>/assembly.json` and `assemblies/<CODE>/activities/<ACTIVITY>.json` | fully written assemblies, one file per activity |
| `taxonomy.json` | groups, categories, subcategories, attribute domains, attributes, profiles, design principles, coding scheme and maintenance model |
| `classes/<GROUP>/<CATEGORY>.json` | asset classes |
| `standard-types/catalogue.json` and `standard-types/<ASM-T-nnnn>.json` | standard assembly types with their technical families, templates, hazard and risk profiles |
| `reference-activities.json` | reference maintenance activities |
| `class-maintenance-scope.json` | the basis for each class without assemblies |
| `class-link-proposals.json` | suggested class → asset type links for review in MEMS Admin (none open) |

- Folder and file names must equal the record codes. Edit in GitHub and open a pull request.
- `tools/asset-engineering/` is the authoring kit:
  - `content/*.ts` holds the authored content;
  - `profiles.ts` holds the task hazard profiles, which bind maintenance methods to SAF hazards, energy, controls and decision facts;
  - `programme.ts` imports the MEMS Universal Maintenance Program (`sources/maintenance-programme.json.gz`) into the matching assemblies;
  - `build.ts` regenerates the JSON (`node --import tsx tools/asset-engineering/build.ts`).
- **Derived values** are recomputed on every publication and save: RPN, criticality, scores, bands, residual, verdict, permits, roll-ups and statistics.
- **Record codes** are permanent; new records take the next free number.

## Database and runtime

- **Publication:** on start-up in development, the source is validated against the controlled masters (SAF, maintenance classification, disciplines, frequencies and failure modes). It is then published as an immutable, checksum-verified release with one part per assembly, class category and standard type. Every part is read back before the release is marked verified.
- **Reads:** runtime reads come only from the database. Only verified releases built with the current part layout are served or activated.
- **New GitHub releases:** a new GitHub release replaces an active GitHub release. A release published in MEMS Admin stays active until an administrator activates another, with a reason.
- **Health:** `/health?masterSync=1` reports `engineeringLibrary` verification for the deployed revision. The deploy workflow requires it.

## Organization design and maintenance

- **Equipment asset type:** equipment gets a library asset type. Loading it creates the asset type's assemblies, or links existing records of the same name.
- **No asset type:** equipment without an asset type loads the assemblies mapped to its asset class.
- **Switching asset type:** switching existing equipment to another asset type shows a preview first, then needs a reason. It relinks matching assemblies, adds missing ones and keeps the rest.
- **Assembly link:** an assembly record links to one library assembly. Changing the link needs a reason, and earlier links are kept in history. All writes use preconditions and are audited.
- **Maintenance reads:** assessment, PM, assembly activities, site activity safety and equipment safety read through `backend/assetCatalogue.ts`. Library activities map to the consumer fields: recurrence, PM activity modes, machine state, risk level, mandatory discipline, steps and acceptance criteria. Each task keeps its decision answers, risk scenarios, hazard, injury and mitigation codes, permits, PPE and isolation energy.
- **Adding activities:** under **+ Add activity**, an activity of the same assembly can be added as a local activity, or a blank local activity created. PM snapshots refresh when the active library release changes.

## MEMS Admin

**PRC · Asset catalog** (MEMS Admin) has these tabs:

| Tab | Purpose |
| --- | --- |
| Browse (default) | Card drill-down: asset group → category → subcategory → asset class → assembly → activity → task. Tabs appear only where a level holds more than one kind of content (see below). The action bar (back, tappable path, search, tabs) stays fixed; only the content scrolls, and long lists load as you scroll. |
| Coverage | Per asset group: classes on a full asset type, standard types accepted or not yet accepted, outside engineering, specialist plan and unassigned. |
| Asset classes | The class register (rich table). |
| Class links | Every linked class, plus any suggested or changed link. Actions: Apply, Change link, Dismiss. |
| Standard types | Standard assembly types. Actions: Accept, Revoke. |
| Tools reconciliation | Matches the maintenance tools catalogue against asset classes. |

Where tabs appear in Browse:

- a class has Asset type, Standard assemblies, Attributes, Scope and Asset type link;
- a fully written assembly has Activities, Failure modes, Components and Not applicable;
- a standard type has Activities, Failure modes and Not applicable; its tasks show details (with safety class and permits), steps and risks;
- a task has Details, Steps and Risks.

Link and acceptance changes apply directly. Each requires a reason of 10–500 characters and is audited (`asset.engineering.class_links.apply`, `…dismiss`, `asset.engineering.standard_types.accept`, `…revoke`).

**AST · Engineering library** handles fully written content:

- **Browse:** browse any release or draft down to the hazard risk level.
- **Download:** download a release or draft as JSON, and the JSON schema.
- **Drafts:** edit drafts at every level; every form is verified and the server validates on save.
- **Upload:** upload a complete library JSON as a new draft.
- **Publish:** publish a validated draft (validate → publish, with a reason). It becomes the active release.
- **Activate:** reactivate any verified release with a reason.
- **Limits:** every write is audited; at most 8 drafts are open at once.

## Limits

The library is reference engineering content:

- Installed equipment manuals, OEM limits, site isolation procedures, the organization risk matrix and legal requirements govern at adoption.
- Durations are planning estimates.
- Standard type failure ratings, steps and risk ratings are engineering defaults for the type; site conditions and the installed equipment govern.
- Measurement limits come from the installed equipment specification.
- Nothing in the library authorizes execution.
