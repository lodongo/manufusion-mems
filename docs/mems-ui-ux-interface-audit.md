# MEMS UI/UX interface audit — Phase 01

Date: 2026-11-30
Source baseline: [develop 8e3f6fdef7a892ee291ee7e4eb8652609b6aa7db](https://github.com/lodongo/manufusion-mems/commit/8e3f6fdef7a892ee291ee7e4eb8652609b6aa7db).
Authority: [Design Constitution](mems-universal-interface-design-constitution.md) | [Action plan](mems-ui-ux-action-plan.md).

## 1. Scope and evidence

This is a targeted source-code audit of 28 distinct paths: shared components and theme engines, organization navigation, four pilot areas and representative Procurement, HR, Manufacturing/Planning, Safety and Documents screens. It is not an exhaustive repository-wide inventory, live browser audit, accessibility certification or performance benchmark. No deployed tenant was accessed, no live data was copied, and no runtime source or theme setting was changed. Line references below refer to the pinned baseline, not necessarily current HEAD.

Status terms: **Observed** = supported by reviewed source; **Gap** = an identifiable missing or inconsistent shared behavior in that source; **Verify** = requires runtime, broader source or policy verification. Priority P0 = guardrail/high regression risk, P1 = next pilot, P2 = later consolidation. Priorities are proposed; no named owner has been assigned.

## 2. Shared-component inventory and decisions

| Component / source | Observed behavior | Design decision |
|---|---|---|
| [site.ts](../src/lib/site.ts) lines 4–14, 117–135 | Nine theme roles applied through CSS custom properties; warning/danger semantics | Preserve exact existing roles and values; Figma maps to these |
| [brandTheme.ts](../src/lib/brandTheme.ts) | Existing brand presets, swatches and brand construction | Preserve all existing presets and organization settings |
| [personalTheme.ts](../src/lib/personalTheme.ts) | Neutral appearance overrides, brand remains organization-controlled | Preserve precedence |
| [index.css](../src/index.css) lines 6–40 | Legacy slate class mapping in light-mode organization shell; tailwind.config.js also maps legacy slate/emerald utilities to theme variables | Audit genuinely fixed styling and verify theme mapping; no global replacement |
| [OrgHomePage](../src/org/OrgHomePage.tsx), [OrgShell](../src/org/OrgShell.tsx), [SideNav](../src/components/SideNav.tsx) | Existing role/module-aware shells and navigation | Reuse; do not create a new shell |
| [AssetLifecycleFoundation](../src/org/AssetLifecycleFoundation.tsx) lines 89–131 | Compact themed submodule heading, hamburger, icons, filtered menu entries, selected indicator, Escape/outside dismissal | Pilot for shared submodule header/menu |
| [RichTable](../src/components/RichTable.tsx) lines 19–57, 177–223, 328–415, 760–822 | Shared table model, integrated mobile menu hooks, incremental display, group totals and Excel | Enhance in place; preserve IDs and API compatibility |
| [MyTables](../src/org/MyTables.tsx) | Saved-table workspace and allowed-route handling | Keep stable IDs, templates and access |
| [ui.tsx](../src/components/ui.tsx), [admin/kit.tsx](../src/admin/kit.tsx) | Existing field, button, tabs, cards, page title and spinner primitives; different styling conventions | Consolidate through compatible wrappers where justified |
| [SearchableSelect](../src/components/SearchableSelect.tsx) lines 39–78 | Staged single selection, focus restoration, search, native-shaped change callback | Reference dropdown UX; preserve field contracts |
| [GlobalSelectEnhancer](../src/components/GlobalSelectEnhancer.tsx) lines 36–80 | Legacy select interception, immediate native event dispatch | Unify carefully; check multiple selects and opt-outs first |
| [dialogs](../src/components/dialogs.tsx) lines 76–106 | Shared responsive confirmation, prompt and alert with Escape and scroll lock | Retain host; verify focus lifecycle and overlay stacking |

## 3. Representative module inventory

Counts are static JSX occurrences in the specific reviewed file, not totals for entire modules or actual rendered screens. Absence of a RichTable occurrence is not itself a defect; some screens delegate or have legitimate specialized layouts.

| Module | Source | RichTable / native table occurrences | Observations and recommended pilot |
|---|---|---:|---|
| Asset Management | [AssetRegister](../src/org/AssetRegister.tsx), AssetLifecycleFoundation | 1 / 0 (register) | Existing register remains single source; shared menus and theme token migration |
| Inventory | [InventoryOnHand](../src/org/InventoryOnHand.tsx), [InventoryDashboard](../src/org/InventoryDashboard.tsx) | 1 / 0 (on hand); 0 / 0 (dashboard) | Currency selector and stock-value presentation must remain intact |
| Finance | [FinGl](../src/org/FinGl.tsx), [FinTransactionWorkspace](../src/org/FinTransactionWorkspace.tsx) | 1 / 0 (GL); 0 / 0 (wrapper) | GL account identity, entity/year scope and numerical correctness; inspect delegated workspace before changing |
| Maintenance | [WorkOrders](../src/org/WorkOrders.tsx), [MntDashboard](../src/org/MntDashboard.tsx) | 1 / 0 (orders); 0 / 2 (dashboard) | Dashboard tables may be appropriate specialist views; preserve work-order lifecycle |
| Procurement | [PurchaseOrders](../src/org/PurchaseOrders.tsx), [ProcurementDashboard](../src/org/ProcurementDashboard.tsx) | 5 / 0; 3 / 0 | Strong RichTable adoption; protect requisition/order and drill-down routes |
| HR | [HrShell](../src/org/HrShell.tsx) | 2 / 0 | Employee directory uses allowExport=false; do not expose export through any new toolbar |
| Manufacturing / Planning | [ProductionFoundation](../src/org/ProductionFoundation.tsx) | 0 / 0 | Existing stage selection menu, forms and dialogs; review delegated screens |
| Safety | [SafetyRiskAssessments](../src/org/SafetyRiskAssessments.tsx) | 0 / 0 | Equipment hierarchy and risk-assessment context; preserve scope |
| Documents | [DocumentRegistryPage](../src/org/DocumentRegistryPage.tsx) | 0 / 0 | Wrapper; audit child workspaces in subsequent module inventory |

In these representative files, 14 RichTable JSX occurrences and two native table occurrences were observed. Do not generalize this to all MEMS tables. Dashboard, HR, safety and document internals need deeper review before migration.

## 4. RichTable feature audit

| Capability | Source status | Next step |
|---|---|---|
| Global search | Observed: visible columns only | Retain scope or explicitly define expanded searchable columns with permission checks |
| Column criteria | Observed: typed comparisons and multiple criteria; filter chips in panel | Improve discoverability, clear-filter controls and accessible shortcuts |
| Sorting | Observed: one column, ascending/descending/none | Add optional ordered multi-sort with legacy single-sort migration |
| Column visibility and reorder | Observed: hide/show and step movement | Preserve behavior; design resize and pinning as optional additions |
| Resize / freeze columns | Gap: no width or pinned-column fields in Column/View | Design backwards-compatible preferences; validate narrow screens |
| Sticky headers and totals | Observed | Test interplay with shell headers and footer at target widths |
| Grouping / aggregates / formulas | Observed: up to four grouping levels, up to six formula columns | Preserve calculation logic, scope, units and saved views |
| Excel | Observed: filtered rows and visible columns; expanded groups and totals; client audit event | Keep allowExport and authorization; verify export results and audit |
| CSV | Gap in reviewed shared engine | Optional later; no bypass of export policy |
| Bulk selection | Gap in shared table API; individual modules may have their own | Optional and permission-gated; no new mass business actions |
| Saved views | Observed: local and cloud paths, account isolation intent | Preserve current IDs and stored schema; audit backend before migration |
| Large datasets | Observed: items sliced and limit increases on scroll, but filtering/sort/group operate on supplied rows | Benchmark before deciding virtualization/server pagination; do not call incremental display virtualization |
| Keyboard access | Gap: clickable data row uses onClick without intrinsic keyboard action; headers lack aria-sort in inspected markup | Provide explicit accessible row action and announce sort state; test custom cells |
| Menu integration | Observed: menuTop, menuOpen, onMenuOpenChange, hideMenuButton, actions | Use current extension points to avoid duplicate menus |

## 5. Prioritized remediation register

Owner column identifies the responsible engineering area, not an assigned individual. All items open unless explicitly stated.

| ID / priority | Evidence and issue | Proposed action | Acceptance / guardrails | Owner |
|---|---|---|---|---|
| UI-001 P0 | site.ts, brandTheme.ts, personalTheme.ts: existing token and precedence contract | Figma variables and component styles map to nine existing roles | No preset or saved theme changes; compare existing light/dark/custom organization and personal appearance | UI platform |
| UI-002 P0 | RichTable lines 177–223, 398–414; HrShell restricted export | Protect exports, stable IDs and saved views before shared changes | HR export remains unavailable; filtered Excel output and audit preserved; legacy views load | Table platform + security |
| UI-003 P1 | AssetLifecycleFoundation lines 98–131 has local menu; OrgHomePage/OrgShell and admin kit provide different patterns | Extract a reusable compact submodule header/menu, use AST pilot | Same five submodules, icons, access gates, existing record/deep links; no duplicate register; no umbrella heading | Navigation |
| UI-004 P1 | AssetLifecycleFoundation menu has Escape/outside close but no explicit initial/return focus in inspected component | Add predictable focus, keyboard navigation and responsive positioning in shared menu | Keyboard and touch, dismiss, selection, focus restore; menu does not cover operational data when closed | Navigation/accessibility |
| UI-005 P1 | RichTable, admin kit, AssetRegister use legacy slate/emerald utility names; tailwind.config.js maps many to theme tokens, so these are not necessarily fixed colors | Prefer semantic names for new shared chrome; change existing styling only if actual computed-color mismatch is verified | All supported themes verified; preserve semantic/status styles | UI platform |
| UI-006 P1 | RichTable lines 47–57, 339–349, 375–389: single-sort and no width/pin model | Design multi-sort, resize and optional pinning with compatible view migration | Legacy sort retained; correct sorting, column order, visible data and export | Table platform |
| UI-007 P1 | RichTable lines 363–366, 774, 822: incremental rendering; source rows processed in memory | Benchmark representative 1k/10k/50k synthetic rows, group and export scenarios before optimization | Record time/memory and usability; no loss of totals, filters, permissions or records | Table platform |
| UI-008 P1 | RichTable lines 764–769, 798–802: missing aria-sort and explicit keyboard data-row activation | Accessible sort and row open controls; preserve cell-specific actions | Tab, Enter/Space as appropriate; no accidental nested action; screen reader status | Table platform/accessibility |
| UI-009 P1 | SearchableSelect lines 39–78 staged confirm; GlobalSelectEnhancer lines 36–80 immediately changes value | Audit native select consumers, especially defaults and multiple selects, then align UX only where safe | No unintended writes; cancel/confirm, disabled options, dependency resets and native opt-outs tested | Forms |
| UI-010 P2 | dialogs and GlobalSelectEnhancer scroll lock independently; dialog focus return not explicit in inspected effect | Shared overlay/focus lifecycle and stacking review | Escape dismisses intended overlay; focus returns; nested scroll lock works | UI platform |
| UI-011 P2 | admin kit PageTitle sticky, RichTable fixed viewport height, shell headers; no runtime measurement | Validate screen utilization, table bounds and safe areas | 360/390/768/1280/1440 widths; no page horizontal overflow, clipping or duplicate sticky chrome | Responsive |
| UI-012 P2 | Separate Inventory, Procurement and Maintenance dashboards with distinct patterns | Inventory chart/KPI components and consolidate visual primitives only | Same numbers, currency, period, scope and drill-down; no accounting changes | Dashboards |
| UI-013 P2 | Source coverage is sampled; several wrappers and bespoke screens not fully inspected | Extend module inventory and record justified exceptions | Full path-based consumer inventory and prioritized migration plan | UI platform |
| UI-014 P0 | No live/browser validation or CI test execution in this audit | Verify pilot behavior in authorized test context before rollout | Record screenshot/interaction evidence, build and deployment state separately; use fictional data in design files | QA |

## 6. Figma handoff

First deliverable is a small editable component library, not a recoloring exercise. Include:
- Theme role mapping for existing representative light and dark presets, plus existing organization-brand override behavior. Runtime values remain authoritative in GitHub.
- Compact submodule header and hamburger selection (closed/open/selected/disabled), Lucide icons, 44px primary touch target; desktop and mobile variants.
- RichTable shell with compact toolbar, existing filter/group/formula/export/saved-view interactions, sticky header/total and sample table data. Model proposed resize/multi-sort/pin separately from currently implemented behavior.
- Existing form selection sheet and shared dialog states, using fictional examples and preserved labels.
- Reference frames: Asset Register, Inventory On Hand and GL chart (mobile and desktop). No live tenant data or credentials.

Keep component specifications and acceptance criteria in GitHub regardless of Figma access. Figma library creation is Phase 03, not completed by this report.

## 7. Gate and status

Phase 01 targeted source audit and prioritized backlog: delivered. Comprehensive consumer census, live audit, visual baseline, accessibility verification and performance benchmarks: open. Phase 02 documentation baseline: delivered. Phase 03 may start with the verified source baseline for the navigation/table prototypes while the outstanding audit items remain tracked; production-wide rollout must wait for pilot gates.

No code or deployment change is required for this documentation-only audit. Next action: establish the Figma library starting with existing theme roles, navigation and RichTable; do not introduce a new color palette or runtime dependency.

### Audit clarification — theme resolution

A later inspection of [tailwind.config.js](../tailwind.config.js) confirms that many legacy slate, emerald and white class names resolve to existing MEMS CSS theme variables. Their presence alone is not a theme defect. Verify actual fixed literals, opacity, unmatched utility names and computed colors before any migration; preserve existing visual behavior. The Figma starter library uses existing source values and is linked in the action plan.
