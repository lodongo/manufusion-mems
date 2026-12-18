# Asset Engineering Library (FMEA, maintenance activities, task safety)

MEMS Admin → Modules → Asset Management → Metadata → **Asset Engineering Library**.

## What it holds

- **Sectors** (24) and **assets** found in them (82 asset types), each built from **assemblies**.
- **Assemblies** (102), **all authored**: 19 cross-sector core (batch 1), 29 grown from the v2 catalogue (batch 2) and 54 written in full in batch 3. No assembly is listed-only.
- For every assembly:
  - function, performance standard, operating context, components, disciplines and hazardous energy sources (SAF `hazardousEnergy` codes);
  - **FMEA**: failure mode, mechanism, causes, local and end effect, detection methods, severity, occurrence and detection ratings, RPN and criticality. Each row is linked to the universal failure mode master;
  - **coverage of all 19 maintenance subcategories** (MT01.01 … MT03.08): each subcategory has activities, or a recorded engineering reason why it does not apply (for example, a structure has no hidden protective function to proof-test). An authored assembly with a subcategory that has neither is rejected on build, upload, Admin save and publication;
  - **activities** that address named failure modes, with nature, objective, trigger and reference frequency;
  - **tasks** for each activity: machine state, ordered steps with hold points, acceptance criteria, tools, spares, PPE, duration, crew and disciplines. Isolation and reinstatement steps are generated from the energy sources;
  - **SAF decision tree** answers on every task, with the verdict (activity class, reason, exception flag), the question path and the permits required by the class and additional classes;
  - **risk assessment** per hazard on every task: SAF hazard, energy source, exposure, consequence, injuries, impact, initial rating (P × S × E × A), mitigations from the SAF control library in hierarchy order (HC01 elimination … HC05 PPE) with a task-specific instruction, verification and status, the score after each mitigation is closed, and the residual score when all are closed.

Totals after batch 3: 486 failure modes, 2,302 activities, 2,362 tasks (1,019 from the v2 catalogue), 13,685 steps, 1,855 measurements, 6,771 hazard risk assessments and 21,952 mitigations. Coverage is 102 of 102 assemblies complete, with 395 justified not-applicable subcategories. No residual risk is intolerable on the default matrix, every failure mode has at least one activity, and the build reports zero warnings.

## One true reference and 100% coverage

The library is the single reference for the asset catalogue: assemblies, FMEA, activities, tasks and task risk assessment. The retired Universal Maintenance Program draft modules (`maintenanceProgramMaster`, `maintenanceProgramExternal`, `maintenanceProgramV2`, the bundled `maintenanceProgramData` release and its unused Admin browser) were removed; the controlled 19-subcategory classification (`src/shared/maintenanceProgramClassification.ts`) stays.

- `subcategoryExclusions` (schema 1.1): up to 19 entries of `{subcategoryCode, reason}`; the reason is 30–600 characters. A subcategory cannot have activities and an exclusion at the same time, and appears once.
- `statistics.coverage`: covered, notApplicable, missing and complete (read-only, recomputed).
- Build gate: `node --import tsx tools/asset-engineering/build.ts` fails when any assembly is planned or has a coverage gap. `AEL_ALLOW_INCOMPLETE=1` is for authoring only. A depth lint rejects objectives and steps under 20 characters.
- Admin: the assemblies table has a Coverage column; each assembly has a Coverage section (one row per subcategory: covered, not applicable with its reason, or missing). Users with write access declare or edit a not-applicable reason with field verification; removing it is a draft change that goes through the usual submit and approval.
- Long-interval renewals (10 years and longer, or mileage or hour counts beyond the frequency master) use the condition-based frequency, triggered by the inspection activity.

## Maintenance depends on the library (2026-12-16)

Assessment, PM, assembly activities, site activity safety and equipment safety now take their activities, tasks and safety requirements from the library. All of them read through `backend/assetCatalogue.ts`, which routes library-linked assemblies to `backend/assetEngineeringCatalogue.ts`. That adapter reads only the active verified release from the database and fails closed when it is unavailable.

- **Structure links.** Equipment gets a library asset type (`engineeringAsset`). Loading it creates the asset's library assemblies, or links existing records of the same name. An assembly record links to one library assembly (`catalogueAssembly:{source:'ael',assetCode,assemblyCode,...}`). Changing a link needs a reason, and earlier links are kept in `catalogueAssemblyHistory` and `engineeringAssetHistory`. These need Organization design write rights at the record, use optimistic preconditions and are audited (`org.structure.library_asset`, `org.structure.library_link`). No new inherited (V3) links are created.
- **Migration.** The organization super administrator previews equipment and assemblies with suggested library targets (match scores; the equipment asset type is preferred), adjusts the targets, and applies them in batches of up to 300 with a reason of at least 15 characters (`org.structure.library_migration`). Earlier site activity configurations and PM preferences are marked `catalogueSuperseded` and kept. Generated schedules and work orders keep their stored definitions.
- **Shape.** Library activities map to the consumer fields: MNT recurrence units (condition- and demand-based intervals need site evidence), PM activity modes, run or non-run machine state, risk level from the highest initial score, mandatory discipline, steps as instructions, and acceptance criteria as completion evidence. Each task keeps its SAF decision answers (the authored verdict), risk scenarios with P·S·E·A ratings, SAF hazard, injury and mitigation codes, and permits, PPE and isolation energy.
- **Assessment.** The adopted source version is the verified release id. Adopting an activity pre-fills tasks, durations, outcomes, steps, tools, crew, machine status, isolation energy and permits. The equipment safety register receives the library risk scenarios for review. Under **+ Add activity**, an activity of the same assembly from another subcategory can be copied as an additional local activity; the order's classification stays authoritative, and its safety is completed in the equipment register. A blank local activity is still available.
- **PM.** Local PM catalogue snapshots refresh when the active library release changes.

Next phases (agreed 2026-12-16): bring the V3 asset dictionary (classes, attributes, profiles, categories) into the library and write each V3 assembly type in full; then switch the asset register, structure, PM, work orders and safety equipment to library codes through an audited, previewed super-admin migration that keeps history, and retire the V3 catalogue.

## Schema 1.1 additions

- Every activity has an **activity type** (AT01–AT15, the universal maintenance program types, with their v2 identifiers).
- Steps carry a title, **phase** (prepare, isolate, execute, test, close), **minutes** and crew, a **critical** flag (cannot be skipped), the expected result and the **SAF hazards present at that step**. Time every step or none; when every step is timed the task duration is their sum.
- Tasks carry **measurements** (name, unit, data type, method, as-found/as-left, trend; limits come from the installed equipment specification), the expected end state, competencies, applicability (equipment classes, conditions, exclusions), **follow-up rules** (defect → linked work request, failed critical control → stop and hold, recurrence → RCA; always human-reviewed) and references.
- Two machine states: authorized **controlled test** and **no equipment intervention** (records, data, read-only).
- The library header holds the **workflow defaults by subcategory** (mandatory safety controls are always non-bypassable) and the **technical reference library**. Both are reviewed and edited in the Admin Standards tab.
- Records imported from an external catalogue keep their **source** (catalogue, version and stable UUIDs) so a later import is an upsert.

## The v2 catalogue import

`tools/asset-engineering/sources/ump-v2.json.gz` is a compact extract of the MEMS Universal Maintenance Program v2 export (2026.12.10-draft.1). To load a newer export, run `node --import tsx tools/asset-engineering/extract-v2.ts <export.json>`, then the build. `import-v2.ts` maps every v2 component to an assembly. It keeps the v2 content and completes what v2 left to the site:
- initial ratings per hazard from the matching SAF hazard profile and the machine state;
- the energy source of each risk;
- an isolation step naming the assembly's actual energy and proofs;
- the decision-tree answers and verdict (isolated work is Full LOTO; assemblies with nothing to isolate, such as a roof, use stopped-not-isolated access);
- engineering controls from the SAF pack where v2 listed none or the residual stayed intolerable;
- FMEA links by wording, then component, then criticality.
The build reports the link basis and the controls added.

## Source of truth: GitHub

- `backend/assetEngineeringData/library.json`: header, sectors and assets.
- `backend/assetEngineeringData/assemblies/<CODE>/assembly.json` (header, components, FMEA) and `assemblies/<CODE>/activities/<ACTIVITY>.json` (one file per activity, each well under 1 MB, so GitHub shows and edits them). Folder and file names must equal the codes. Edit in GitHub and open a PR.
- `tools/asset-engineering/`: the authoring kit used to write batch content. It contains:
  - `content/*.ts`, the compact authored content;
  - `profiles.ts`, the task hazard profiles that bind maintenance methods to SAF hazards, energy, controls and decision-tree facts;
  - `build.ts`, which regenerates the JSON. Run it with `node --import tsx tools/asset-engineering/build.ts`.
- Derived values are recomputed on every publication, upload and Admin save, so they never need to be edited by hand: RPN, criticality, scores, bands, score after closure, residual, verdict, permits, roll-ups and statistics. Record codes (assemblies, failure modes, activities, tasks, risks) are stable: existing codes are kept and new records get the next free number.

## Database and runtime

- On start-up in development, the bundled source is validated against the controlled masters. These are the SAF hazards, energy, mitigations, injuries, impacts, permits, PPE and activity classes, plus maintenance subcategories, disciplines, frequencies and the failure mode master. It is then published as an immutable, checksum-verified release under `module_workspaces/AST/engineering_library/pointer`, with one gzip part per assembly, and read back before it is marked verified.
- Runtime reads come only from the database; there is no bundled-file fallback.
- If the active release is a GitHub release, a new GitHub release replaces it. If the active release was published in MEMS Admin, a newer GitHub release is not activated automatically: a MEMS administrator activates it, with a reason.
- `/health?masterSync=1` reports `engineeringLibrary` verification for the deployed revision.

## Review and control in MEMS Admin

- **Browse** any release or draft: assemblies, assets and sectors (rich tables), then assembly → FMEA, components and activities → activity → tasks → task (decision tree, steps, risks) → hazard risk (initial, mitigations in hierarchy order, residual).
- **Download** a release or a draft as a complete library JSON, and the **JSON schema** (draft 2020-12; derived fields are marked `readOnly`).
- **Drafts**: create from the active release, then create, edit and delete at every level: library header, sectors, assets, assemblies, components, failure modes, activities, tasks, steps, risks and mitigations. Every form is verified before it is applied; the server validates and recalculates on save.
- **Upload JSON**: a complete library file becomes a new draft. Each assembly is validated and rejected assemblies are listed. It never goes live directly.
- **Workflow** (changed 2026-12-18, no approval step): validate → publish. A MEMS administrator publishes a validated draft directly, with a reason; it becomes the active release. Any earlier verified release can be reactivated (rollback) with a reason. Every write is audited; at most 8 drafts are open at once.

## Limits

Not yet covered: some batch-2 assemblies have no activity in a few subcategories (the build lists them as warnings); later batches author those and the remaining planned assemblies. Reference engineering content only. Installed equipment manuals, OEM limits, site isolation procedures, the organization risk matrix and legal requirements govern at adoption. Nothing in the library authorizes execution. Planned assemblies are authored in later batches. Asset classes and their assembly mappings are now part of the library (see the sections below).

## One library: V3 merged without loss, migrated and deleted (2026-12-18, schema 2.0.0)

The separately uploaded V3 asset catalogue is merged into the library and removed. It was imported once from the uploaded seed (manifest sha256 `e993a328…`, 177 verified parts) into `backend/assetEngineeringData/`, where a round trip rebuilt every V3 section byte-for-byte equivalent. The seed and the one-time importer were then deleted (see Final cleanup); the JSON files in `backend/assetEngineeringData/` are the only source.

| Part | Content |
| --- | --- |
| `TAXONOMY` | 18 groups, 123 categories, 383 subcategories, 35 attribute domains, 879 attributes, 247 profiles |
| `CLASSES-<category>` (123) | 2,066 asset classes with their V3 codes, attributes, useful life, accounting, maintenance scope and 21,008 assembly mappings; 176 classes curated to an engineering asset type |
| `CANDIDATE-ASM-T-nnnn` (998) | candidate assembly types with 16,906 activities and 62,728 tasks, 19/19 coverage (4,075 justified not-applicable reasons; statutory MT02.05 generated by rule) |
| `CANDIDATES-CATALOGUE` | 49 technical families, 114 templates, 29 hazard profiles, 161 risk scenario profiles |
| `PREVIEW-V4` | 61 V4 preview activities, reference only |

- The asset register, organization design, maintenance assessment, PM, SAF, finance and tools reconciliation read the dictionary and candidates from the active verified release (`libraryDictionary.ts`, `libraryCandidateCatalogue.ts`). Candidate activities pass through the same enrichment and live MNT/HRM/SAF alignment as before. Nothing authorizes execution.
- Equipment with an engineering asset type loads its authored assemblies; equipment without one loads the assemblies mapped to its asset class (candidates, linked with class and mapping codes).
- The release is pre-built in the Docker image (`tools/asset-engineering/release.ts`) and published to the database on start.
- One-time migration (`backend/libraryMigration.ts`, version `2026.12.18-one-library`) runs on start after the release verifies: exact relink of V3-linked assemblies, matching of unlinked assemblies at score ≥ 50 (weaker matches stay unlinked), deletion of V3-derived PM schedules, preferences, site setups, snapshots and unstarted PM work orders (executed orders are kept and flagged; audit and finance postings are never deleted), then deletion of the V3 stores and organization copies. It is gated, leased, idempotent per organization and audited. Status: MEMS Admin, PRC · Asset catalog · Migration, and `/health?masterSync=1` → `libraryMigration`.
- Removed: `assetCatalogueV3.ts`, `assetCatalogueV4Candidates.ts`, the V3 upload/activate/export routes, the organization import route, the Admin V3 and V4 screens and the manual migration screen.

## Whole-asset classes load their activities (2026-12-18)

Every asset class is now accounted for in one of three ways:

| How it is maintained | Classes |
| --- | --- |
| Mapped assemblies | 1,838 |
| Whole asset (tools, moulds, dies) | 124 |
| Specialist review | 104 |

- Each whole-asset class maps to one whole-asset assembly type, given as `maintenanceScope.wholeAssetMaintenanceTypeCode`.
- `classAssemblyMappings` presents that type as a single mapping, `<classCode>-WHOLE`. The defaults panel, equipment loading, maintenance assessment and PM therefore load it like any other assembly. Review is required, and nothing authorizes execution.
- The library build checks three things for every whole-asset class: the type exists, the class maps no other assemblies, and its scope is `WHOLE_ASSET`.
- The release statistics count each group: `classesWithAssemblies`, `wholeAssetClasses` and `specialistClasses`.
- **Equipment with a whole-asset class and no asset type:** shows the load action and loads its whole-asset assembly automatically.
- **Equipment with a specialist-review class:** is marked as loaded with nothing to load, so it is not shown as pending.
- Admin, PRC · Asset catalog: the Asset classes tab shows coverage counts and a "Maintained by" column.

## Class links to asset types, and switching equipment (2026-12-18)

Links a class to an engineering asset type so its equipment gets the full, authored assemblies instead of the generic candidate assemblies.

- **Proposals:** `class-link-proposals.json` lists 201 curated proposals (99 high, 102 medium), each with a reason. It is published as the release part `CLASS-LINK-PROPOSALS`. The build rejects a proposal if:
  - the class is unknown or already linked;
  - the asset type is unknown;
  - the class appears twice;
  - the confidence is missing or not valid;
  - the reason is shorter than 20 characters.
- **Review:** MEMS Admin, PRC · Asset catalog · **Class links**.
  - A MEMS administrator applies, changes or removes a link directly, with a reason (no approval step since 2026-12-18).
  - Proposals that don't apply are dismissed. Pending changes can be withdrawn.
  - Every step is audited and kept in the link history.
- **Effect:** applied links are stored in `module_workspaces/AST/class_asset_links` and overlay the release value through `libraryDictionary`. They persist across library releases. Proposals and pending changes have no effect until approved.
- **New equipment:** equipment whose class is linked gets the asset type automatically and loads its authored assemblies. This happens only if it has no assemblies yet. History event: `from_class`.
- **Existing equipment:** Organization design shows the linked asset type and a preview of the switch. Matching assemblies (name score of 50 or more) are relinked, missing ones are added, and the rest keep their current link. A reason is required whenever existing assemblies are relinked. Earlier site activity setups are kept as superseded history.

## Every class accounted for (2026-12-18)

`class-maintenance-scope.json` records how each class without assemblies or a whole-asset type is maintained. The build merges the basis into the class's `maintenanceScope` (scope, basisCode, basisName, managedBy, reason). It fails if any such class has no basis, if a listed class has assemblies, or if a basis is incomplete.

| Basis | Classes | Kept in service by |
| --- | --- | --- |
| Intangible asset or right | 40 | Finance and legal: renewal, compliance, amortisation, impairment |
| Biological asset (husbandry or agronomy) | 28 | Farm and plantation management |
| Software (IT service management) | 20 | IT: patching, upgrades, backup, access review, licence renewal |
| Land or land right | 11 | Estates (buildings, roads and fencing on the land are separate classes) |
| Specialist plan per item | 4 | Engineering: local plan per item, or reclassification |
| Capitalised development cost | 1 | Finance and mine planning |

**Coverage:** of the 2,066 classes, 1,838 are maintained by assemblies, 124 as a whole asset, 100 outside engineering maintenance and 4 by a specialist plan. 0 are unassigned, and the build keeps it that way. The Admin Asset classes tab shows coverage counts, a "Maintained by" column and a "Scope basis" column. The class detail and the asset register's maintenance reference show the basis and reason.

## Batch 4 content and generic type approval (2026-12-18)

### Batch 4: eight new fully written assemblies

Each has FMEA, activities with step-by-step tasks, risk assessments, and coverage of all 19 subcategories.

| Code | Assembly |
| --- | --- |
| AEL-GLU-01 | Hot-melt adhesive system |
| AEL-BWS-01 | Bottle washer |
| AEL-COD-01 | Coding and marking unit |
| AEL-FFS-01 | Form-fill-seal sealing unit |
| AEL-FLM-01 | Media filter, softener and UV train |
| AEL-CLR-01 | Commercial display cooler |
| AEL-TRL-01 | Trailer and semi-trailer |
| AEL-LIN-01 | Laboratory and test instrument |

### Batch 4: twelve new asset types (AEL-AST-0185 to 0196)

Each is built only from fully written assemblies:

- 0185 Electric motor
- 0186 Geared drive unit
- 0187 Case packer, cartoner and erector
- 0188 Bottle and crate washer
- 0189 Coding and marking station
- 0190 Form-fill-seal machine
- 0191 Water filtration and softening plant
- 0192 Commercial display cooler
- 0193 Trailer
- 0194 Agricultural tractor
- 0195 Laboratory and test instrument
- 0196 SCADA and control room

**Library totals:** 110 fully written assemblies and 94 asset types. There are now 338 class link proposals (194 high, 144 medium), reviewed in Class links. Each class links only after approval.

### Generic types

The 998 assembly types merged from V3 are reviewed in MEMS Admin, PRC · Asset catalog · **Generic types**.

- **Acceptance** (no approval step since 2026-12-18): a MEMS administrator accepts types, or revokes an acceptance, directly with a reason.
- **Storage:** decisions are stored in `module_workspaces/AST/candidate_reviews`, persist across releases and are audited.
- **Where acceptance shows:** on each generic activity (`genericReview`), on the defaults panel and in the Admin detail.
- **Approval never authorizes execution.** Sites still adopt activities under their own review.

### Coverage tab

Shows, per asset group: classes on a full asset type, generic approved, generic awaiting review, outside engineering, specialist plan and unassigned.

## Final cleanup (2026-12-18)

The library is the only asset catalogue. What was removed or changed:

- **Source and tooling:** the uploaded V3 seed, the one-time importer (`import-v3.ts`) and its working file are deleted. The catalogue file tools (`tools/catalogue`) no longer have an asset mode; they enrich materials and services only. Asset classes are edited in the library data.
- **Code:** the V3 default-assembly planner and its tests, the inherited-catalogue message in Organization design and unused imports are removed. PM snapshots refresh by library release only.
- **Wording:** Organization design labels assemblies as "full library assembly" or "generic library type"; the asset defaults panel no longer mentions version-pinned candidates.
- **Records:** a follow-up step (`2026.12.18-retired-snapshots`) runs after the migration and removes the retired catalogue's maintenance-defaults copy from asset records. Each removal is a masked update guarded by the record version and audited. The asset's creation stamp is kept as history, and current defaults always come from the library. Status: `/health?masterSync=1` → `libraryMigration.snapshotCleanup`.
- **Health:** `v3Removed` now also requires the V4 staging store to be empty.
- **Docs:** the superseded V4 expansion contract is removed; V4 preview activities remain in the library as `PREVIEW-V4`.
- **Kept on purpose:** `libraryMigration.ts` (each new environment runs it once, production included), the v2 source used by the build, and the finance bundle audit script.

## MEMS Admin without approvals, and the card browser (2026-12-18)

MEMS Admin changes no longer wait for a second person. Each still needs a reason (10–500 characters), is validated and is audited (`reason_required`, `audit_trail`).

| Area | Before | Now |
| --- | --- | --- |
| Class → asset type links | submit, then a different super administrator approves | `class-links/apply` (write): applies at once; `dismiss` unchanged |
| Generic types | submit, then a different super administrator approves | `generic-types/set` (write): accept or revoke at once |
| Library releases (drafts) | submit, then a super administrator who did not edit approves | `draft/publish` (write): validates, publishes and activates; `activate` is write |
| Security documentation | independent approval, then publish | `security-docs/publish` (write) from a saved draft |

- Changes left waiting by the earlier approval step are offered again: pending links show as proposals, pending generic type requests as review required, and submitted drafts as editable.
- HR employee admin had no approval step; its role-conflict checks are a security control and are unchanged. Organization registration and application decisions are MEMS Admin's own decisions on external requests and are unchanged.

**Browse** (MEMS Admin, PRC · Asset catalog, the first tab) drills down with cards: asset group → category → subcategory → asset class → assembly → activity → task.

- Tabs appear only where a level holds more than one kind of content:
  - a class has Asset type, Generic assemblies, Attributes, Scope and Asset type link;
  - an authored assembly has Activities, Failure modes, Components and Not applicable;
  - a generic assembly has Activities and Not applicable;
  - a task has Details, Steps and Risks.
- The action bar stays on top: back, a tappable path, search at the list levels, and the tabs. Only the content scrolls, and long lists load as you scroll.
- The link and acceptance changes can be made from the class and the generic assembly cards.
