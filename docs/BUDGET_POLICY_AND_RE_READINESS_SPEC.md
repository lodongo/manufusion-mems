# Budget policy, budgeting lifecycle and revised-estimate readiness

Status: draft implementation. The legal-entity and descendant preparation-policy screen, scoped Finance approval request, immutable version records and effective-date inheritance are implemented on this branch. Other work packages remain incomplete; the branch is not deployed.
Repository baseline: develop at 4c7cb413d3c1b67fc369406bcc4357723f0e8458, reviewed 2026-11-28.
Objective: extend existing tenant-isolated Finance and approval infrastructure to deliver the complete five-work-package budgeting process through revised-estimate (RE) readiness. Organisation-specific choices must be configurable.

## Current implementation boundary

The Budget Policy tab records the planning direction, allowed/default methods, RE cadence and intended control dimensions for a legal entity or descendant scope. It resolves the closest effective approved version at read time and uses existing Finance requests for independent approval. Policies are advisory and do not activate spend enforcement, perform method calculations, produce an RE, establish actual reconciliation, or prove budget readiness. Organisation-wide defaults above legal entities, complete readiness checks, budgeting and RE workflows, and comprehensive source integrations remain to be implemented. A proposed effective date cannot be in the past at submission or approval; replacements must start after the latest approved effective date. Authenticated Firestore multi-tenant and concurrent-approval validation remains a release gate.

## Existing foundation and boundaries

- backend/corporateBudget.ts and corporateBudgetRoutes.ts: annual approved cost-centre × class budgets, revisions, transfers, exceptions and funding approval records. Current opening plan is limited to 200 lines and stores year-level rather than per-GL/per-period amounts. Preserve opening plan and approval history.
- src/org/CorporateBudgetPage.tsx: annual plans, revisions, transfers, exceptions and funding; reuse and extend, do not build a parallel finance master.
- src/org/FinCostCenters.tsx: active-budget and reports tabs are placeholders. Populate with permission-scoped views of the same authoritative budget.
- src/org/MntBudgets.tsx and backend/maintenanceCost.ts: maintenance monthly budget/WO cost views currently use separate mnt_budgets records. Reconcile before consolidation; do not assume these are the same funds as corporate budgets.
- backend/corporateCommitment.ts, corporateCommitmentPersistence.ts, corporatePoBudget.ts and corporateServiceBudget.ts provide a narrowly scoped, development-only, default-off service PO pilot. Do not represent the pilot as universal control. Its server flag, independent Finance approval and development-only gates must remain in place until a separately validated successor is released.
- Reuse finance fiscal calendars, functional currency, approved GL and account determination, journal, existing hierarchy, scope permissions, finance requests and approval workflows. Budget allocation, approval and revision do not post GL or move cash.

## 1. Policy and financial readiness

Provide Finance > Budgeting > Budget Policies with draft, approval, rejection, activation and version history. Policies are tenant-scoped and effective-dated, and can be configured at Organisation > Legal Entity > Site > Department > Cost Centre. Store immutable approved versions, actor, timestamp, reason, approval reference, validity and scope. Resolve the most specific applicable approved policy server-side at the transaction's effective date; reject ambiguous overlapping policies at the same scope, show the inherited value and source, and respect legal-entity boundaries and authorisation. Existing snapshots retain the policy version used; never silently recalculate an approved budget after a policy change.

Policy independently configures:
- Planning governance: top-down, bottom-up or hybrid, delegation, scope and workflow templates.
- Permitted/default calculation methods: actuals + RE, incremental, zero-based, driver-based, activity-based and manual; project-based planning, scenario planning and rolling/flexible forecasting are complementary dimensions, not mutually exclusive methods.
- Calendar and allocation: derive actual fiscal years/periods including 4-4-5 and special periods from Finance; configurable annual/period release and control windows, without creating a separate fiscal calendar.
- Scope, budget classes, GL/account-group eligibility using existing approved masters and usedInBudget where supported, OPEX/CAPEX/payroll/project/inventory investment and permissible dimensions; configurable organisational overrides.
- RE cadence, cutoff, locked-actual policy, input requirements, version and approval rules.
- Inflation, supplier rates, FX, volume/revenue, labour, activity, one-offs and other named assumptions, effective period, source, owner and evidence, with line-specific applicability; do not blanket apply revenue growth to every expense.
- Control mode and thresholds with default block above availability unless a source-specific approved exception; capability must be marked unavailable or informational until transaction path coverage is fully verified. Do not activate a gate from a configuration alone.

Readiness checklist resolves real master and permission state: approved and active policy, legal entity and functional currency, fiscal year/periods, active cost centres in scope, eligible postable GL mappings, owners, approval workflow, permissions, source data coverage, reconciliation and foreign exchange sources. Present actionable missing items and unknown/not-evaluated separately. Never claim ready without authoritative evidence.

## 2. Preparation and consolidation

Extend budgets additively with identifiers for tenant, financial entity, fiscal year and period, cost centre, GL/account group, budget class and optional project/order/activity. Persist currency, amounts in integer currency minor units, calculation inputs and policy/assumption snapshot. Include budget owner and immutable source references; use existing organisation structure, do not duplicate cost centre or GL masters. Validate permissions, scope, period/calendar, eligible accounts, currency, duplicate keys and allocation sums on the server.

Drafts support manual entry, import validation/error reporting, driver/activity detail, attachments, comments, annual/period phasing, top-down targets and bottom-up submission. A budget line may have method-specific calculations with a clear audit trail; allow explicit authorised overrides with reason. Consolidation aggregates child submissions once without double-counting parent envelopes, and uses a declared FX conversion basis and effective rates for cross-entity reporting.

Actuals + RE base: for each configured fiscal period select exactly one authoritative source (posted actual, approved RE or approved fallback); fail readiness on missing/overlapping periods, do not assume R08 or calendar months. Preserve source IDs and cutoff. Normalised base = sum of selected period amounts minus explicitly non-recurring current-year items; next-year proposal = normalised base plus line-specific recurring adjustments plus new once-off items. Show the calculation, source/currency/rates, inputs and rounding. Support negative values and revenue/expense sign consistently.

## 3. Review and approval

Draft > submitted > reviewed/returned > approved states, with clear ownership and configured multi-stage sequential/parallel/mixed approvals and maker-checker/SoD through existing Finance workflow and authority. Revalidate all lines, permissions, versions and totals atomically at approval. Original approved budget is immutable. Revisions and same-entity transfers are separate approved movements; do not reduce funds below actuals plus outstanding commitments unless covered by an explicitly designed and approved exception. Record source and destination, reason and approval. Preserve historical comparisons and never post GL for budget-only changes.

## 4. Execution, commitments and actuals

For a controlled envelope: current approved = original + approved revisions and net approved transfers; available = current approved - eligible posted actuals - open commitments - configured open pre-commitments. Define sign, scope, currency, time window and eligible source status explicitly. Moving PR to PO releases/converts its reservation; partial receipts convert only the matched commitment to eligible actual; cancellation, amendment, credit, reversal and correction release/restate exactly once. Support source references, idempotency, concurrent updates and atomicity so two approvals cannot spend the same available amount. WO estimates are planning exposure; avoid counting linked PR/PO and WO estimate simultaneously.

Inventory purchases and stock issues, CAPEX, payroll and services use approved account determination and configured separate control bases. Do not charge an OPEX budget for a stock receipt and again for its subsequent issue. Distinguish inventory investment, expense, capitalisation, accrual and cash; forecast-only estimates cannot be represented as posted costs. Nonrecoverable taxes, valuation, FX date/rate and exceptions must follow explicit entity policy. Only expose an authoritative budget-available figure for a scope with complete, reconciled source coverage; otherwise show incomplete/unknown and do not assert no spending.

The existing service PO pilot is not a complete enterprise control. Keep its opt-in and environment safeguards; extend one source pathway at a time after lifecycle, permissions and reconciliation tests. No global activation or production posting is part of this specification.

## 5. Revised-estimate readiness and lifecycle

Keep the original approved budget as baseline. Configure RE cycles per legal entity and financial period; maintain draft, submitted, reviewed, approved and superseded versions with scope, cutoff, immutable policy/assumption snapshot and approval. Pull posted actuals through the cutoff; forecast remaining periods using period-specific assumptions, obligations and driver/activity inputs. Open commitments inform remaining forecast but are not added twice when already included. Define treatment of reversals, late postings, estimates and re-opened periods. Show actual source completeness and reconciliation rather than presenting missing data as zero.

Reports compare original budget, current approved budget, actual to date, open commitments, remaining forecast and full-year RE; explain variances and drill to source records. RE changes the forecast, not the approved budget or GL. Opening an RE cycle requires an approved budget, configured periods, validated mappings, authorised owners and workflows, actuals and commitments reconciled or explicitly reported as incomplete per approved policy.

## Migration and preservation

Inventory both corp_budgets and mnt_budgets per tenant, entity, cost centre, period and currency. Identify overlaps and distinguish maintenance requests, budget authority, commitments and WO estimates. Produce a read-only reconciliation report and dry-run migration with source IDs, original amounts and approvals. Do not sum both records or automatically transfer balances. Only an explicitly approved, reconciled migration may designate existing records as authoritative, link matching views and preserve legacy history. Idempotent, versioned migration must include rollback/recovery and preserve existing journal/approval references.

## Acceptance and release gates

1. Policy tests cover tenant and hierarchy isolation, inheritance and same-scope conflict, effective dates, approval, maker-checker and historical policy snapshots.
2. Budget-method tests cover non-calendar fiscal periods; R01–R07 actual + R08 approved estimate + R09–R12 RE exactly once; missing/duplicate periods; separate non-recurring removal/addition; assumptions, currency precision and explicit rounding; period totals reconcile to annual.
3. Workflow tests cover granular scopes, unauthorised users, draft/review/return/approve, concurrent approvals, transfer/revision invariants, historic baseline and audit.
4. Transaction tests cover concurrent competing approvals, idempotency, PR-to-PO conversion, multiple partial receipts, amendments, cancellation, credit/reversal, FX, nonrecoverable tax and year-end carry-forward; actual and commitment reconcile to approved source and journal with no double count.
5. RE tests cover cutoffs, late postings, reopened periods, remaining forecast and commitments, incomplete data, version approvals and budget-versus-RE variance.
6. Migration tests reconcile representative maintenance and corporate records, including unmatched and duplicate records and rollback. Never mutate existing live data during dry run.
7. Run repository typecheck, build, finance/corporate/maintenance tests, authorisation and transaction tests plus authenticated multi-tenant Firestore emulator/integration tests. Validate relevant finance-ledger reconciliation with an authorised Finance owner.
8. Roll out with fictional isolated demo data first. Verify feature flag, deployment SHA, runtime, data isolation and UI. Do not declare production readiness or activate budget enforcement until each supported pathway passes these gates.

Suggested first test scenario: fictional Line 11 Maintenance OPEX service budget; legal entity and costs are demo-only, without real purchases, stock, production or finance transactions.

## Selected initial operating model (2026-11-29)

- New policy form defaults: bottom-up, Actuals + RE only, cost center and GL account dimensions. Other methodologies remain configurable; no existing approved policy is overwritten or automatically approved.
- The authoritative preparation grain is tenant × legal entity × fiscal year × cost center × eligible postable GL account × fiscal period. Budget class is derived or separately classified, never a substitute for GL. Use existing GL master and budget eligibility, account determination and cost-center permissions. No parallel master. Require explicit zero or not-applicable disposition for relevant eligible accounts where configured.
- Cost-center owner prepares/submits their complete cost-center budget. Resolve owner from configured Organization Design responsibility and position assignments; missing or ambiguous owner blocks submission, with explicit authorised delegation only. Parent owner approves the consolidated direct-child submissions, then that snapshot rolls up to the next actual ancestor (department, site, legal entity, country, group/organization as configured). A legal-entity owner approves its sites; a country/group owner approves consolidated entities. No hardcoded hierarchy or skipping an existing approval level. Require all in-scope child budgets, including explicit approved nil budgets, before parent approval. Enforce permission, current version, segregation of duties and audit; do not silently self-approve when one person holds multiple positions.
- Parent totals are calculated from the exact submitted/approved child versions, never separately entered on top of descendants. Parent reviewers return affected children with comments for amendment; new child versions invalidate stale ancestor decisions and trigger reconsolidation. Final top-level approval freezes an immutable original budget; subsequent revisions and RE remain separate governed records.
- Maintain legal-entity functional currency and native totals; translate only using approved, versioned budget FX rates for reference-currency consolidation. Do not sum mixed currencies. Fiscal periods come from Finance calendar. Every current-year period must have exactly one expected authoritative source; no missing period is assumed zero. Use explicitly approved estimates to bridge a period outside posted actuals and approved RE. Store source references, cutoff and applicable adjustments; expense and revenue signs follow Finance account conventions. Annual budget must equal period phasing. The pure arithmetic foundation in backend/budgetPreparation.ts validates source shape, totals and native-currency consolidation only; it does not authenticate sources, resolve owners or execute approvals.
- Cost-center owners can edit drafts; higher levels have read/drill-down, approve or return rights within their permitted scope. Finance configures policy, GL eligibility, calendar, assumptions and reconciliation; no direct parent edits of submitted child amounts. Full data persistence, hierarchy workflow, UI, reconciliation and RE integration remain release gates. Preserve existing class-level approved budgets and spend-control pilot until an approved reconciliation/migration.
