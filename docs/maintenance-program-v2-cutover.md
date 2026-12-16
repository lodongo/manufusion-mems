# Maintenance program v2 — development-only cutover contract

> **Retired 2026-12-16.** The draft program modules and bundled release described here were removed. The Asset Engineering Library is the single reference for activities, tasks and task risk; see [asset-engineering-library.md](asset-engineering-library.md). The 19-subcategory classification remains.

All five owner decisions: complete reset (B), subcategory-configurable workflows (D), comprehensive hybrid knowledge base (D), intelligent adoption and inheritance (D), closed-loop maintenance management (D).

This draft is an additive foundation on a feature branch, NOT a completed cutover or live work authorization. The seed deliberately contains three representative tasks only; the other subcategory arrays are empty and block full release. Candidate safety mappings are incomplete pending competent site review. No database data is deleted by this commit.

## Target and cutover gates

1. Replace maintenance classification with MT01 Breakdown, MT02 Preventive, MT03 Corrective and the nineteen explicit subcategories. No visible extended activity codes; independent internal activity and task IDs. Repeated activity names in different subcategories are legitimate. Break-in, shutdown and emergency response are execution attributes, not categories. Remove legacy type options and compatibility logic at cutover; never remap or silently retain legacy records.
2. Work requests require category MT01 or MT03 and a matching subcategory at creation, including cross-module and automated requests. Persist on request, order, approval, task, reports, and all derived transactions; reject MT02 requests at server boundary. PM originates only from preventive program. Build dedicated category dashboards and scoped requests/orders; use shared order infrastructure. Reconfigure approvals, cycle, breakdown timestamp/RCA and analytics dependencies; audit every MAI maintenance-type use (unrelated trigger namespaces are distinct).
3. Expand draft JSON across all 19 subcategories with detailed task variants, resource and competency codes, step durations, applicability, measurement and acceptance criteria, references and follow-up. Enforce versioned publication and schema validation; candidate hazards and controls reference canonical SAF codes and do not constitute risk approval. No execution until actual site risk, mandatory controls, energy isolation and equipment-specific limits validated. Preserve existing SAF library, adoption, risk matrix, LOTO and Short Intervention.
4. Implement per-subcategory workflow configuration and mandatory safety gates. Expedited breakdown workflow, planned corrective workflow, adopted-task preventive workflow. Work groups, rota, assets, shared access/approval/audit infrastructure retained.
5. Intelligent adoption by organization, equipment class, assembly/subassembly, component, OEM/model, operating environment and criticality; controlled mass inheritance and equipment-specific overrides, no planner duration overrides. Closed-loop feedback, defect/RCA links, trend and strategy review, competency and resource forecasts; no automatic edits to approved safety controls or instructions.
6. Development-only reset, scoped to explicit authorized tenant with active test mode, deletion audit and dry-run dependency inventory. Existing maintenanceTestDeletion, maintenancePmScheduleDeletion and maintenanceCleanupPlatform provide guarded paths but are not a full reset. Enumerate all maintenance-owned configuration/transaction collections, nested records, pending workflows and global catalogue releases; preview counts and blockers. Resolve or reverse shared procurement, inventory, finance and posted movement dependencies through owning modules before deletion; never delete shared masters or posted entries directly. Do not run unattended migration, production reset or cross-tenant deletion. Retain supporting work groups/rota/Safety/assets/skills/tools, audit and shared records. Verify empty legacy program and no dangling dependencies before activation. No legacy compatibility retained after successful cutover.
7. Gate activation on complete catalogue coverage, validated references, all runtime consumers updated, integration tests, dependency-safe reset and verified deployment. Existing application remains unchanged until coordinated cutover.

## Current deliverables
- Canonical classification and pure request-origin validation.
- Draft nested JSON of all categories/subcategories, default workflow choices, three chain tasks with contextual instructions and SAF references.
- Validation of classification, IDs, step timing, hazard/mitigation membership and non-authorization.
- Focused unit tests. Run `node --import tsx --test backend/maintenanceProgramV2.test.ts`.

No production change or reset is authorized by this document. The actual development tenant and dependency snapshot must be verified before execution.


## Operational migration delivery sequence (December 10, 2026)

The external release is now bundled in backend/maintenanceProgramExternal.ts with pinned counts of 941 activities, 1,019 tasks, 7,258 steps, 15 activity types and 87 verified import batches. These are target manifest counts, not evidence of a successful database seed. The earlier three-sample and 320-task documents describe superseded foundations. Verify development health and actual receipts before progressing.

### Phase 1 — Metadata navigation and publication
- Admin Modules > Maintenance Management > Metadata > category > subcategory > activity type > nature > activity > task; show only the selected branch, breadcrumb/back, card counts, bounded result pages, scoped search, responsive layout, task detail sections. Preserve audited draft revision and seed controls.
- Complete technical review, actual SAF hazard/mitigation references, task acceptance limits, resources/competencies, equipment applicability and step validation. Publish immutable, approved versions; site adoption is independently gated. Candidate controls never grant execution authority.

### Phase 2 — Organization setup and adoption
- Common Setup: work groups, rota, permissions, approvals, workflow templates, asset applicability, catalog adoption, calendars, safety integration, RCA thresholds and numbering.
- Configure each of 19 subcategories independently with required/optional stages, authority, roles, time limits, approval and closure gates; mandatory safety and financial integrity controls cannot be disabled.
- Support inheritance by organization/site, equipment class, assembly, subassembly, component and model; show effective source, version, overrides and exceptions. No planner duration override.

### Phase 3 — Three operational workspaces
- MT01 Breakdown: dashboard, new breakdown request, triage, assessment, resource/material/service readiness, restoration, actual machine stop/start, RCA threshold, technical closure, downtime analytics.
- MT02 Preventive: adopted program, schedules, called occurrences, personnel allocation, maintenance windows, issuance/execution, feedback, compliance. Preventive orders bypass generic assessment; all task defaults applied; no execution before planning/readiness. Never consolidate daily occurrences; shift/hour consolidation as configured, weekly+ allowed.
- MT03 Corrective: defect backlog, new corrective request, assessment, priority, spares/services, planning/scheduling, execution, effectiveness verification and closure.
- Shared WR/WO views are read/write views of a single transaction store, not duplicated records; new WR permits MT01/MT03 only, with matching subcategory, including automated and cross-module creation. PM originates from its program only.
- Work order and request detail retains category/subcategory, activity/task version snapshots, links, audit history and common integration IDs. Update analytics, exports, search, APIs, approval conditions, notification links and every runtime consumer. Preserve non-maintenance namespaces.

### Phase 4 — Shared operations and closed-loop feedback
- Maintenance windows: seven-day Gantt, daily scope and duration, equipment and personnel loading; automatic planned occurrence placement, conflict checks and accessible mobile execution.
- Maintain SAF, LOTO, Short Intervention, procurement, inventory and finance integration and role restrictions; never bypass mandatory controls. Closure must reconcile commitments and posted material movements through their owning modules. Preserve mandatory RCA and stop/start timestamps where configured.
- Defects discovered during PM initiate linked corrective or breakdown requests based on actual condition; no automatic uncontrolled task edits. RCA and recurring failures feed reviewed strategy improvements.

### Phase 5 — Controlled reset and activation
- Inventory legacy tenant-specific programs, tasks, WRs, WOs, calls, maintenance windows, approvals, attachments and downstream references. Produce dry-run counts, exception report, backup/restore rehearsal and explicit tenant authorization. Preserve shared masters, audit and posted records; resolve dependencies first. No production or cross-tenant reset.
- Use a maintenance write freeze for the coordinated reset of explicitly authorized development tenant data. Confirm all old maintenance-owned data removed or isolated as required by retention law/audit, no orphaned references and no legacy selectable maintenance types. No blind mapping of old records. Activate only the new structure after verified post-reset checks. Retire compatibility code after all runtime consumers migrate.
- Rollback before destructive reset: feature switch/revert to previous application. After reset: restore authorized tenant snapshot and reconcile integrated transactions before reopening writes. Do not assume code rollback restores deleted data.

### Phase 6 — End-to-end validation and release
- Mandatory checks: catalogue integrity and all 19 subcategories, mobile card/breadcrumb navigation, task revision permissions and data, tenant isolation, maker-checker and audited test-mode override, direct API rejection of invalid classifications, one WR/WO chain without duplication, PM call and planning gates, material/PO/finance closure integrity, SAF and breakdown/RCA gates, report reconciliation, reset/restore rehearsal.
- Build/typecheck/unit and integration tests, development deployment and health verification. Pilot three categories on a controlled site; address defects and validate all operational flows. Production promotion and production data handling require separate authorization.
- Release is complete only when all gates pass and the old classification is absent from every operational selector and runtime creation path. No optional browser acceptance workflow should block delivery; focused automated regression and safety/integrity tests remain mandatory.
