# MEMS UI/UX standardization action plan

Date: 2026-11-30 | Branch: develop | Authority: [Design Constitution](mems-universal-interface-design-constitution.md)

## Objective and constraints

Standardize existing MEMS interfaces, not rebuild the application. Retain current themes and organization branding, personal appearance, security, business logic, databases and GitHub deployment. Figma is optional for design and review, not a runtime dependency. Prioritize navigation and tables. No application-wide change before baseline review and pilot verification.

## 1. Preliminary source audit

Baseline: develop commit 7e637bfdb47e8383ae2d27b1859aa841b54d2b25. This is a source review of selected files, not a complete inventory, accessibility audit, performance benchmark or live verification.

| Area | Observed baseline | Next verification / gap |
|---|---|---|
| Theme | src/lib/site.ts defines nine color roles and existing semantic warning/danger tokens; src/lib/brandTheme.ts provides presets | Preserve values; inventory hard-coded legacy styles and test all existing themes |
| Personal appearance | src/lib/personalTheme.ts preserves organization brand while changing neutral surfaces | Verify existing organization, light, dark and preset preferences |
| Navigation | OrgHomePage, OrgShell, SideNav, AssetLifecycleFoundation; asset submodules already have compact hamburger selectors | Verify deployed routes, permissions, favorites, deep links and menu focus; compare other modules |
| Tables | RichTable has global search, criteria, single-column sort, order/visibility, groups, formula columns, Excel, saved templates, sticky header, mobile tools | Inventory consumers and bespoke tables; verify resize, pinning, multi-sort, selection, performance, export scope |
| Forms | components/ui.tsx and admin/kit.tsx provide shared fields/buttons/tabs; GlobalSelectEnhancer intercepts legacy selects | Inventory shared/legacy usage, defaults, keyboard support, dependencies, validation and multi-selection |
| Dialogs | components/dialogs.tsx provides shared dialog host and responsive sheet | Check duplicate overlays, focus restoration, safe area and unsaved state |
| Saved views | org/MyTables.tsx and RichTable personal templates | Preserve IDs, account and tenant isolation and existing navigation |
| Pilot screens | InventoryOnHand, FinGl and WorkOrders import RichTable; asset navigation references existing register | Inspect layouts and flows with authorized test account; no real data in design files |
| Dashboards | No comprehensive source inventory completed | Identify reusable cards, charts, status and drilldown patterns |
| Responsive | Existing mobile menu, table sticky header, viewport heights and theme CSS | Measure real screen utilization at representative widths and test clipping/scroll/focus |

## 2. Delivery phases

| Phase | Work and deliverable | Acceptance gate | Status at initiation |
|---|---|---|---|
| 01 Existing interface audit | Component inventory, per-module gap register, visual baseline, prioritized backlog | Verified source paths, current behavior and severity; separate unknowns from defects | Targeted source audit and backlog delivered; live/complete census pending |
| 02 Permanent standards | Versioned constitution and developer guidance in GitHub | Theme-preservation and Figma independence documented; review rules referenced in repository | Baseline established and developer guidance committed |
| 03 Figma design library | Create MEMS Enterprise Design System with semantic token mapping and editable reusable components | Existing themes mirrored, no new compulsory palette; mobile/desktop references; fictional data only | In progress: editable starter library and pilot references created |
| 04 Navigation | Shared submodule header and hamburger selection, consistent actions; pilot AST | Compact header, icons, access, back/forward/deep links, favorites, original register and menus preserved | Shared SubmoduleHeader adopted in AST and phased Production Planning; browser acceptance pending |
| 05 Table engine | Audit and enhance RichTable, preserve APIs/templates; pilot Inventory and Finance | Verified baseline features, accepted new capabilities, performance and permissions; reconcile totals/export results | In progress: Multi-sort, widths, drag resize, responsive multi-pin, opt-in selection and cached sort implemented; benchmark and browser acceptance pending |
| 06 Forms | Shared inputs, search/select, defaults, errors, dialogs; pilot Maintenance | Preserve validations, dependencies, saved values and workflow approvals; accessible keyboard and touch controls | Shared single and multi-selection controls, modal lifecycle and field accessibility implemented; live validation pending |
| 07 Dashboards | Shared KPI/chart/filters and drill-down patterns | Theme-aware responsive charts and numerically identical results | Shared dashboard primitives adopted in Inventory, Maintenance, Procurement and HR; previous dashboard CI passed; latest validation pending |
| 08 Responsive optimization | Shared shell sizing, action bars, safe areas, scrolling and layout states | Verify representative 360/390/768/1280/1440 CSS-pixel widths; no page-level horizontal overflow except bounded tables | Responsive workspace sizing, compact RichTable toolbar, Finance/HR frame and managed overlays implemented; browser measurements pending |
| 09 Compliance and tests | Component tests, targeted design lint, accessibility/visual regression gates, release checklist | Automated and manual acceptance evidence, no security or financial regression | Table, selection, dashboard, responsive, advanced and platform interface regression suites integrated; full browser and design compliance gates pending |
| 10 Enterprise rollout | Adopt approved components by module, with changelog and regression evidence | Verified builds, existing GitHub deployment and authorized live smoke tests; retain rollback path | Partial source adoption across seven areas; live acceptance pending |

Phases 01–02 may overlap. Responsive and accessibility checks begin in each pilot phase rather than being deferred until phase 08. No arbitrary dates or blanket release commitments; move through acceptance gates.

## 3. Figma design library structure

00 Design Principles; 01 Colors & Themes; 02 Typography & Spacing; 03 Icon Library; 04 Navigation & Menus; 05 Buttons & Actions; 06 Universal Tables; 07 Forms & Dropdowns; 08 Drawers & Dialogs; 09 Dashboards & Charts; 10 Workflows & Approvals; 11 Notifications & Statuses; 12 Mobile Layouts; 13 Desktop Layouts; 14 Reference Screens.

First create theme roles, compact submodule header, hamburger menu and existing RichTable visual baseline. Build component variants for enabled/disabled, loading/error, empty, selected and responsive states. Use existing Lucide icons and fictional records. Store relevant Figma file/node references and design decisions in GitHub once created. Do not require Figma for subsequent implementation.

## 4. Pilot and verification matrix

| Pilot | Reference | Critical acceptance |
|---|---|---|
| AST | AssetLifecycleFoundation and AssetRegister | One register; five submodules; compact selection menu; no new business logic; approval-only role preserved |
| INV | InventoryOnHand and RichTable | Existing valuation, currency selection, quantity formatting, filter/group/export behavior unchanged |
| FIN | FinGl and financial tables | Legal entity/period scope, GL codes and numeric accuracy, export permission, existing accounting controls |
| MNT | WorkOrders and shared forms | Work request/order routes, state transitions, existing approval/test-mode controls and resource selection unchanged |

Test role-restricted cases and tenant isolation, existing organization themes and personal appearance, keyboard/touch navigation, large record sets and error paths. Compare before/after screenshots with synthetic data. Use npm run check, npm run build and relevant regression tests, plus authorized live browser verification. Record release commit, check result and deployment evidence separately.

## 5. Prioritized backlog and next action

- P0: finish baseline inventory and audit known permission/theme boundaries; capture approved pilot screen behavior.
- P1: standardize compact submodule menus and shared header without altering routes; review RichTable toolbar, table density, scroll and freeze behavior.
- P1: design and test the shared table enhancements in Figma using existing theme roles; document backwards-compatible API and view-schema decisions before coding.
- P2: forms, dropdowns, dialogs and dashboard consolidation; retain configuration defaults.
- P2: design compliance checks, accessibility and visual regression coverage, then gradual adoption.

For each issue record module, screen, source path, current behavior, proposed change, severity, theme/permissions implications, acceptance evidence, owner and status. Mark a feature complete only when its specific gate passes. Mark deployments as unverified if CI/live evidence is unavailable.

## 6. Current delivery status

The permanent standards, action plan and [Phase 01 targeted interface audit](mems-ui-ux-interface-audit.md) are documentation-only. The source audit records the representative module inventory, RichTable capabilities and 14 prioritized remediation items. Comprehensive consumer census, live visual baseline, accessibility checks and performance measurements remain open. Phase 03 may begin with the verified source baseline for theme-role, navigation and table prototypes; rollout remains gated by pilot testing. No application code, themes, database records, transaction handlers or approvals changed. Figma starter library created; remaining component families, pilot screens, automated enforcement and deployment verification are outstanding.

## 7. Phase 03 Figma starter library (2026-11-30)

[MEMS Enterprise Design System](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6) — editable local components, not a published team library or a runtime dependency. Source colors use existing Daylight and Emerald night values in separate single-mode collections to support the Starter plan. Nine semantic roles in each collection alias 14 source color primitives; CSS role mappings match site.ts. Roboto is the available reference font for the existing system-ui/Segoe UI/Roboto stack. No application theme values changed.

- [Daylight theme board](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=2-16) and [Emerald night board](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=2-86).
- [Mobile Daylight](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=2-47) and [mobile Emerald night](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=2-117) Asset Register reference.
- [Open submodule menu](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=3-88) with three example existing routes and source Lucide icons; full menu is defined in MEMS source.
- [Desktop table reference](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=3-149), fictional data; editable row instances and existing search, sort, column and export visual affordances. This is a design reference, not interactive functional testing.

Remaining Phase 03 scope: full form/dialog library, additional table states and controls, full inventory/GL reference screens, more theme presets as needed, responsive/keyboard acceptance and library organization/publication if authorized. The first navigation/table component designs can be reviewed before implementation. No runtime source or production deployment changed.

## 8. First runtime implementation — 2026-11-30

- [SubmoduleHeader](../src/components/SubmoduleHeader.tsx): reusable compact header with existing theme roles, Lucide icons, current selection, focus restoration, Escape/outside dismissal and arrow/Home/End navigation. [Asset Management](../src/org/AssetLifecycleFoundation.tsx) now adopts it; existing paths, permission-filtered entries and register retained. Other modules are not yet migrated.
- [RichTable](../src/components/RichTable.tsx): up to five ordered sort columns (Sort tools or Shift+click), sort order/direction indicators, keyboard activation of clickable rows, numeric column widths 96–640 px or Auto, one chosen frozen column at left (width capped at 200 px), visible-column search labeling, filtered-total labeling, and explicit export guard. Existing menu integration, group/formula calculations, Excel and row data remain in place. The freeze control is disabled on tables supplying custom row classes to avoid masking conditional colors. No mass actions, CSV, multi-pin, virtualization or drag resizing added in this release. Widths use numeric settings, not drag handles.
- [Shared table layout schema](../src/shared/tableLayout.ts) and [personal workspace](../backend/personalWorkspace.ts): validates bounded sort/width/pin preferences, retains legacy primary sort, stores only presentation settings with existing saved-view routes. The Docker runtime already ships src/shared. No migration of existing saved records required; older views fall back to their original primary sort.
- [Regression tests](../tests/independent/table-layout.test.mjs) run in existing [develop validation](../.github/workflows/maintenance-phase2-validation.yml). These cover normalization and compatibility, not browser layout or every dependent table.
- Figma remains a design reference. The implementation specification above records the actual limits; no theme presets or business data modified. Further Figma work, live smoke tests, full module inventory, responsive screenshots and performance checks remain outstanding. Verify the latest build and deployed environment before acceptance or enterprise rollout.

## 9. Shared forms and overlays — 2026-11-30

The prior runtime release at b622a2511a8effa92c4944019637287b8a07bd55 reported successful [CI validation](https://github.com/lodongo/manufusion-mems/actions/runs/46484187676). Live deployment remains unverified.

- [SelectionSheet](../src/components/SelectionSheet.tsx) is the single theme-aware searchable single-choice sheet for [SelectField](../src/components/SearchableSelect.tsx) and [legacy native select enhancement](../src/components/GlobalSelectEnhancer.tsx). Stage a choice, confirm to apply, or cancel without changing the value. This deliberately changes ordinary legacy single selects from immediate selection to confirmation. Multiple/list-style controls and existing native opt-outs retain native behavior. Option labels/codes/groups, blank values and disabled groups are preserved; native adapter revalidates the connected field and options before dispatching its existing input/change events. No defaults, option sources or dependency rules are changed.
- [useModalLifecycle](../src/components/useModalLifecycle.ts) provides managed overlay stacking, focus containment/restoration, Escape ownership and reference-counted body scroll lock. The shared selector and [confirmation/alert/prompt host](../src/components/dialogs.tsx) adopt this; other custom overlays are not migrated. Dialog promise/queue and cancellation semantics are unchanged.
- [Shared form primitives](../src/components/ui.tsx) retain existing dimensions/theme and add required-field markers, combined external and field-note accessible descriptions, error and keyboard focus states, and busy status. [Admin controls](../src/admin/kit.tsx) adopt focus/busy indicators without changing the blue test override border.
- [Selection policy](../src/lib/selectionPolicy.ts) and [regression tests](../tests/independent/selection-policy.test.mjs) cover native eligibility, disabled/missing options, blank values, search and changed options; integrated into existing CI. They are policy tests, not end-to-end browser tests. Required custom single-select submission constraints retain their prior behavior; this release does not introduce a new validation rule or migrate business forms.

Acceptance outstanding: latest CI, live mobile/desktop tests (including selects nested in table tools and confirmation dialogs), organization/site form defaults, multi-select and native opt-outs, keyboard/screen-reader checks, existing conditional colors, and full module inventory. Additional Figma form examples, shared dashboard primitives, multi-pin/drag resize/bulk selection and general custom-overlay migration remain pending. No runtime theme values, database schemas, transaction handlers or approval rules modified in this phase.

## 10. Deployment gate review — 2026-11-30

Commit 16287daf7a4742520a419426a4fd1f7abf8ae846 passed maintenance governance validation (run 46485662125) and type checks/build, but independent validation (run 46485662032) failed two source-structure regressions: mobile-asset-workflow and pln-dropdown-confirmation still expected optional-search and confirmation code in the pre-refactor adapters. The deployment dispatch was skipped by design. The shared sheet now has explicit accessible confirm/cancel names; both regression tests were updated to check the common implementation and its integration in the adapters, retaining confirmation and mobile layout requirements. No deployment gate was bypassed. A new full CI result and exact development /health revision are required before declaring deployment complete.

## 11. Universal dashboard pilot — 2026-11-30

The prior branch head 8590a1987f860947d183d325f72bd12cd821c462 reported successful maintenance CI ([run 46486486490](https://github.com/lodongo/manufusion-mems/actions/runs/46486486490)). Independent validation and live deployment are not inferred from this single reported context.

- [DashboardUI](../src/components/DashboardUI.tsx) provides theme-aware panels, figures, metric cards, responsive filter grid and horizontal bars. Only actionable metrics/categories render as buttons; drill-down callbacks remain caller-owned. Text labels and exact formatted values accompany visual indicators. Zero bars have zero width; invalid/negative extents are bounded visually, without changing displayed data. Existing module-supplied semantic chart/status colors are retained. All shared surfaces inherit MEMS tokens.
- [Inventory](../src/org/InventoryDashboard.tsx) adopts panels, figures and filter layout. Net stock value, empty bins, overstock, reconciliation warnings, currency separation and quantities by unit remain sourced and formatted by the existing module. No new drill-down route or calculation.
- [Maintenance](../src/org/MntDashboard.tsx) adopts the common metric and bar components, retaining targetStatus/targetColor/targetText, comparison periods, original drill keys, state palettes, live versus historical reporting and six-category mobile limit. Donut/trend and specialized reports remain existing module implementations.
- [Procurement](../src/org/ProcurementDashboard.tsx) adopts panels, metric cards and horizontal bars, retaining hierarchy, supplier and status filters, backend endpoints, exact formatted values and RichTable drill-downs. Existing valueHidden handling and export permissions remain unchanged. The prior artificial minimum bar length is removed so zero is visually zero.
- [Dashboard rendering tests](../tests/independent/dashboard-ui.test.mjs) added to existing validation. Static React rendering tests cover zero and bounded bars, formatted values, statuses, actionable versus passive metrics, selected state, empty states and theme classes. They do not verify actual browser interaction, backend data or authorization.

Outstanding: latest CI and independent gate, development health revision, live responsive testing, full dashboard consumer inventory, Finance and HR adoption, common trend/donut/legend designs and Figma dashboard references. No new business data, theme settings, database schemas, financial calculations, workflows or deployment bypasses. Phase 07 is a pilot, not enterprise-wide completion.

## 12. Responsive and wider adoption release — 2026-11-30

Prior dashboard revision 1af596deec96f6f19317f4e69e0f0170bafb6346 passed reported [maintenance CI](https://github.com/lodongo/manufusion-mems/actions/runs/46487982430). This does not establish the independent gate or deployed revision.

- [Workspace layout hooks](../src/components/useWorkspaceLayout.ts) choose compact controls based on the actual table container width (760 CSS px threshold) rather than full viewport; shared Screen, Finance Frame and HR shell measure available vertical space from the existing shell offset, with a 240px floor for short viewports. Headers wrap actions, and content stays in bounded scroll regions. Existing responsive fallbacks retained.
- [RichTable](../src/components/RichTable.tsx) adopts the shared modal lifecycle, a narrow-workspace hamburger menu and full wide-workspace toolbar; provides an accessible named scroll region, explicit Load more fallback to incremental scroll, and wider action wrapping. Desktop column resize handles support pointer drag (preview, commit on release, cancel on pointer cancellation), arrow keys and Auto reset. Numeric widths remain available on mobile. Pin count remains one; custom row coloring restriction remains in place. No backend pagination, mass actions, multi-pin or CSV added.
- [Screen/ConfirmSheet](../src/components/screen.tsx) adopts the shared managed overlay for consequential actions. Reason length, phrase, acknowledgement, busy state and blue test override are preserved; no change to posting or approval logic. Other custom overlays still require migration.
- [Production Planning](../src/org/ProductionFoundation.tsx) uses shared compact submodule navigation within a selected phase, based on the existing permitted stage list, dispatching to changeTab (existing configuration dependency checks). Unphased grouped stage menu and all process logic retained.
- [HR](../src/org/HrShell.tsx) uses shared dashboard panels and metrics and responsive height. Existing authorized record sources and allowExport=false retained. [Finance](../src/org/finKit.tsx) adopts responsive frame sizing and wrapping without changing legal entity scope, finance navigation, currency or posting rules.
- [Responsive regression suite](../tests/independent/responsive-ui.test.mjs) integrated into existing validation. It covers layout calculations at representative widths, static component rendering and source guardrails. These are not actual browser measurements, device tests or a complete automated visual compliance system.

Remaining: latest CI and independent deployment gate, exact development /health revision, live browser tests at 360/390/768/1280/1440, all supported themes, nested overlays, drag resizing (including custom cell widths), saved views and permission-restricted flows. Full module census, Figma completion, multi-column freeze, opt-in permission-controlled bulk operations and large-dataset benchmarking remain open. No theme values, financial calculations, organization permissions, transaction handlers or business records changed. Only develop modified.

## 13. Advanced table and multi-selection release — 2026-11-30

Prior responsive revision 63399a34d6dfc521b89576e6fc9373e713d1159b passed reported [maintenance CI](https://github.com/lodongo/manufusion-mems/actions/runs/46494014665). Independent validation and live revision remain unverified.

- RichTable and [table layout contract](../src/shared/tableLayout.ts) support up to three saved frozen columns, ordered by selection; actual header measurements determine sticky offsets. Narrow workspaces activate at most one pin and all workspaces reserve at least half their width for non-frozen data. Saved pins that cannot fit remain preferences and display first without sticky positioning. Preserve legacy pinned value as first pin, and migrate local and cloud templates without rewriting stored records. [Personal workspace](../backend/personalWorkspace.ts) validates the list and stores it alongside legacy fields. Tables with custom row classes or record selection still disable freezing to protect row colors and avoid overlap. Drag width, sorting, export and grouping are retained.
- RichTable now offers explicit opt-in controlled record selection; caller supplies allowed keys, current row eligibility, disabled state and selection callback. Select shown only includes eligible currently rendered rows, not the entire backend dataset; outside-shown selections are counted explicitly, and Clear all is available. No generic mutation, mass deletion, approval or posting endpoint introduced. [Manufacturing resources](../src/org/ManufacturingResources.tsx) adopts it for the existing resource adoption flow, retains the existing Select all permitted scope action and per-resource save permission/revision checks, clears selections on scope changes and disables export on this new selection table. Existing backend workflow remains authoritative.
- [MultiSelectField](../src/components/MultiSelectField.tsx) supports staged searchable choices, select/clear shown, clear all, explicit confirm/cancel, groups/details and existing unavailable values. New unavailable options cannot be added. [Organization structure](../src/org/StructurePage.tsx) uses it for cost centre subcategories; category dependency, required validation, legacy primary subcategory and persistence retained. No automatic migration of native multi-selects or specialized warehouse controls.
- [Interface preferences](../src/lib/interfacePreferences.ts) centralizes presentation defaults; [My Setup](../src/org/UserSetup.tsx) now allows personal standard/compact table density, 30/60/120 rows per incremental batch and automatic/compact table toolbar. Defaults preserve current behavior. These settings are account-keyed on the current device, independent of existing cloud saved table views and organization themes. No new admin/organization policy schema, cross-device preferences or theme settings introduced. Shared workspace sizing reads central constants.
- [Advanced interface regression tests](../tests/independent/advanced-interface.test.mjs) verify legacy multi-pin migration, measured offset policy, selection eligibility, preference normalization and source integration guardrails. Existing responsive source check updated to follow the centralized threshold; existing deployment gates remain intact.

Open acceptance: latest CI and independent gate, exact deployed revision, real browser interaction and visual checks, large-data performance benchmarks, freeze on custom-colored/selection tables, additional multi-select and selection pilots, centrally managed organization/MEMS admin defaults, Figma completion, full rollout. No change to theme values, role grants, financial logic, records or business action handlers. Only develop modified.

## 14. Platform and organization interface governance and sorting performance — 2026-11-30

Prior advanced interface revision 686c14ba6474ded6ef422f6626b15af5f6f8c77c passed reported [maintenance CI](https://github.com/lodongo/manufusion-mems/actions/runs/46496251559). Independent gate and live deployed revision remain unverified.

- [Shared default contract](../src/shared/interfaceDefaults.ts) defines the three existing presentation settings: standard/compact density, 30/60/120 initial and incremental row batch, and automatic/compact toolbar. No theme fields. Missing/invalid settings use inherited values. Unconfigured platform defaults preserve the original behavior.
- MEMS Admin → Site setup → Interface & Design System ([site setup](../src/admin/SiteSetupPage.tsx)) persists platform defaults using existing authorized and audited site save. [Backend catalog and merge/validation](../backend/index.ts) expose the validated settings in existing site configuration; legacy requests omitting the new field preserve stored interface defaults. Interface-only reset in the tab changes its draft only; the pre-existing whole-site reset explicitly includes the new settings.
- Organization Admin → Branding → Interface & Design System ([organization settings](../src/org/OrgBranding.tsx)) can inherit platform defaults or set organization-level defaults. Its separate Save interface defaults action uses the existing ADM.settings-protected [branding settings handler](../backend/branding.ts), validates the interface-only request, updates only the current organization's interfaceDefaults field and writes its own audit event. No branding, logo or theme record is rewritten by that action. No data migration required; absent settings inherit. [Session](../backend/index.ts) supplies only the authenticated organization's setting and [App](../src/App.tsx) resolves it before personal preferences.
- [My Setup](../src/org/UserSetup.tsx) now offers Use inherited defaults, clearing the account-device override; existing device overrides remain compatible. The effective precedence is personal device override > organization override > platform configuration > built-in defaults. Cloud synchronization of device preferences and per-site overrides remain out of scope; existing cloud table templates are independent. Settings refresh in the current session on save; other sessions load updated defaults through normal site/session retrieval, not real-time broadcast across devices.
- [Cached sort keys](../src/lib/tablePerformance.ts) reduce repeated cell-value conversion during multi-column sorting. [RichTable](../src/components/RichTable.tsx) retains its previous comparison semantics, stable tie order, source row references, filter, totals, export, and selection logic. Key reads are bounded by rows times active sort columns; the trade-off is temporary memory allocation. No virtualization or server pagination claim.
- [Platform and performance regression](../tests/independent/platform-interface.test.mjs) covers inherited defaults, legacy client compatibility, organization-only writes, stable sorting and synthetic 1k/10k/50k parity/key-read counts. Timings are diagnostics, not guaranteed browser speedup. Integrated into existing validation. Latest test results pending.

Outstanding: latest CI and independent gate, exact deployed revision and authorized live browser acceptance; actual performance measurements, further module migration, Figma design library completion, combined freeze/custom-color/selection behavior and additional bulk-action pilots. No live preferences were set by the development release. Only develop modified; theme preset values, branding, financial logic and operational workflows unchanged.

## 15. Consolidation and browser acceptance — 2026-11-30

User reported the preceding release deployed. GitHub maintenance validation for 2f877098a60933d856d03b5f3eaaf3ba06543827 was independently confirmed, including the [benchmark logs](https://github.com/lodongo/manufusion-mems/actions/runs/46497877717). Exact live revision was not independently retrieved. GitHub comparison confirmed that release contains 686c14ba6474ded6ef422f6626b15af5f6f8c77c (23 commits ahead, none behind).

- [RichTable](../src/components/RichTable.tsx) now allows frozen data columns on selection-enabled tables, using the measured width of the leading checkbox rail and reserving at least half the workspace for scrollable data. The rail remains sticky only if an active data pin fits. Mobile may retain fewer or no active pins. Tables with custom rowClassName remain excluded from freezing to avoid hiding their business-specific colors; no conditional formatting altered. Existing permission eligibility, selection callbacks, and export restrictions retained. New offset regression tests in [advanced-interface](../tests/independent/advanced-interface.test.mjs).
- The prior CI synthetic numeric-sort benchmark revealed a trade-off: 1k rows 0.96ms direct vs 4.51ms cached, 10k rows 3.05ms vs 11.70ms, 50k rows 13.15ms vs 61.38ms. At 50k, key reads fell from 1,826,592 to 100,000 but allocation/comparison overhead outweighed the benefit. [Adaptive sorting](../src/lib/tablePerformance.ts) now uses the ordinary stable comparator by default; only at >=1000 rows with a date or formula sort column does it cache keys. [Platform regression](../tests/independent/platform-interface.test.mjs) checks direct/cached selection and output parity. Actual browser speedup is not yet proven; no claim of server pagination or virtualization.
- [Browser acceptance workflow](../.github/workflows/browser-interface-acceptance.yml) adds actual headless Chromium interaction checks, independent of the existing maintenance workflow. Uses pinned test-only Playwright, Vite fixture, fictional rows, dummy Firebase web configuration and blocks all non-loopback browser requests. No backend or actual tenant records are needed. [Fixture](../tests/browser/interface-fixture.tsx) uses real shared components and existing Daylight/Emerald night themes. [Runner](../tests/browser/interface-acceptance.mjs) covers 360/390/768/1280/1440 CSS-pixel widths in both themes; navigation, staged single/multi-select, cancellation, restricted selection, sort result, selection rail pin offset on desktop, page overflow and runtime errors. Ten combinations configured, not yet reported passed. This is a component-level browser test, not live authenticated acceptance, full accessibility audit or every-theme coverage.
- [Development deployment workflow](../.github/workflows/deploy-development.yml) retains its manual dispatch, isolated project check, environment protection, existing validations, container boot smoke and exact /health revision match. Adds shared interface regression suites to its pre-deploy checks and commit status mems/development-deployment for pending/success/failure. Success is reported only after the workflow's health/revision verification and successful job. No automatic deployment trigger or bypass introduced. Browser acceptance remains separate pending its first verified run.

Remaining: run and inspect latest maintenance/browser checks, verify actual deployment, expand browser coverage (grouping, resize, nested dialogs, legacy defaults and tenant authentication), support custom-colored pinning only after visual proof, broader module census and adoption, Figma completion, large-dataset rendering. No live data writes, theme changes, financial rule changes or permission changes. Only develop modified.

## 16. Closing release and acceptance evidence — 2026-11-30

### Verified baseline
- The development [health endpoint](https://mems-dev-404189184064.africa-south1.run.app/health) returned ok=true and revision 2f877098a60933d856d03b5f3eaaf3ba06543827 during this review. Both earlier overlapping releases are contained in that revision. The latest closing source revision is not yet verified live.
- At 1109c7a48191a419f4676b51efaf1b7472721c95, maintenance validation passed but the Chromium install failed: Playwright 1.51.1 does not support the Ubuntu 26.04 runner. Pinning ubuntu-24.04 at 55d026cb77c344fe4c907828487b2d7128e63914 resolved it. [Browser run 46504233394](https://github.com/lodongo/manufusion-mems/actions/runs/46504233394) logs confirm all ten original light/dark viewport cases passed; [maintenance run 46504233672](https://github.com/lodongo/manufusion-mems/actions/runs/46504233672) also passed. These checks apply to that revision only.

### Closing implementation
- [RichTable](../src/components/RichTable.tsx) removes the rowClassName pin restriction. [CSS backing](../src/index.css) retains inherited row/cell background paint on sticky cells using an opaque existing theme panel underneath; no business threshold or row palette changes. Browser fixture checks representative translucent status colors with selection rails and pin offsets. Complex per-cell background combinations remain review candidates rather than asserting universal visual parity.
- [Bounded table rendering](../src/lib/tablePerformance.ts) pages ungrouped lists with at least 2,000 filtered rows in the existing configured 30/60/120-row batch size. First/previous/next/last actions, page range and shown selection are explicit. Grouped tables retain incremental expansion and totals, export, sorting and filters operate on all matching authorized client rows, not just the page. This is bounded client DOM paging, not server-side pagination or full virtualization; grouped large-table performance remains a known limitation.
- [Organization home](../src/org/OrgHomePage.tsx) uses [SubmoduleHeader](../src/components/SubmoduleHeader.tsx) for generic module landing workspaces, retaining already-filtered links, configured capability placeholders, route paths, descriptions and back navigation. Specialized operational interfaces are not indiscriminately replaced.
- [Interface census](../scripts/interface-census.mjs) generates JSON and Markdown of all tracked JSX component and native control sites in src/components, src/org and src/admin. Native controls are review candidates, not automatic defects; specialized financial/print tables and native controls can be intentional. This is reproducible coverage reporting, not proof every screen has been migrated.
- [Expanded Chromium suite](../tests/browser/interface-acceptance.mjs) configures 54 theme/viewport combinations: 5 widths for Daylight and Emerald night and 2 widths each for the other 22 existing brand presets; plus one 50,000-fictional-record paging/filter/selection case. Fixture network is loopback-only. [Browser workflow](../.github/workflows/browser-interface-acceptance.yml) uploads fictional screenshots and source census (14-day retention). Latest expanded test results pending.
- [Development workflow](../.github/workflows/deploy-development.yml) now requires exact-commit maintenance and browser status success before Cloud authentication; manual dispatch, isolated project guard, deployment environment protections, container checks and exact health revision proof remain. No automatic dispatch or branch changes beyond develop.

### Figma reference library
- [MEMS design system](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6), existing theme tokens and original foundation references retained. Added [Daylight reference board](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=4-124) and [Emerald night reference board](https://www.figma.com/design/o5u8tBHXEGrfLcBRRoS3Y6?node-id=4-303), fourteen editable theme-bound main components in total: primary/secondary buttons, field, selection option, KPI, status and horizontal metric bar for each theme. Reference boards include principles, type/spacing, forms, actions, dialogs, charts, workflow, status, table and configuration references; earlier color, icon, navigation, mobile and desktop references remain. Grouped on existing page rather than fifteen distinct pages. Font check Roboto matches earlier editable fallback. Daylight screenshot reviewed; nested form/header alignment and illustrative chart/status fidelity require refinement. Starter MCP call limit prevented follow-up editing and dark screenshot; unpublished reference library is not runtime dependency.

### Acceptance and remaining blockers
The closing source changes are ready for validation, not a 100% acceptance claim. Do not mark the project complete until latest maintenance and expanded Chromium runs are successful; inspect their screenshots/census, review specialized/native exceptions, verify the exact deployment revision, and execute authenticated smoke checks of real Asset, Inventory, Procurement, Maintenance, Finance, HR, Production Planning, Safety and Documents workflows under permitted roles. Figma refinement and grouped large-list rendering/actual browser benchmark remain open. Do not introduce dummy data or new permissions into a tenant. No theme preset, financial logic, approval routing, or business data changed by this release. Hold new pushes until closing validation is inspected.

## 17. Visible operational screen transformation — 2026-12-01

The previous consolidated revision 640d7fd5b123c20b841bdd0b2b3007fe60805bb2 passed [maintenance validation](https://github.com/lodongo/manufusion-mems/actions/runs/46505768187), [55 browser acceptance cases](https://github.com/lodongo/manufusion-mems/actions/runs/46505768050), and [development deployment](https://github.com/lodongo/manufusion-mems/actions/runs/46553243743); live /health returned the exact revision. The user reported insufficient visible impact, so this is a direct screen-adoption release, not another invisible foundation release.

- [RichTable](../src/components/RichTable.tsx) supports explicitly opted-in narrow-workspace record summaries using the existing visible columns and their renderers, row colors, filtered dataset, page window, filtered totals, row key and existing record navigation. Full-table mode is one visible button away. Wide workspaces, grouped views and selection-enabled tables continue to render the full table. The mode toggle is temporary in the mounted view; it does not overwrite stored column templates. Export/search/filter/sort scope remains unchanged. Record summaries show selected key fields; all other fields remain in the full table.
- [Inventory on hand](../src/org/InventoryOnHand.tsx): material number, material, stock status, net available, net stock value and warehouse together. Existing warehouse/currency menu, valuation logic and detail navigation retained.
- [Work requests](../src/org/WorkRequests.tsx) and [work orders](../src/org/WorkOrders.tsx): single [WorkspaceViewPicker](../src/components/WorkspaceViewPicker.tsx) replaces horizontal view strips, fixed screen header and flex-filling table for list views, mobile summaries with status/asset/priority and existing responsible-person fields. Readiness, legacy assessments, request creation and authorized test deletion preserved.
- [Purchase requisitions and orders](../src/org/PurchaseOrders.tsx): active view/count picker replaces horizontal tabs; operational record summaries, flex-filling list where no extra forms are open. Order dashboard, journals, settings and refresh moved to existing table tools menu, retaining existing permission predicates. New order remains a primary action. Waiting quotations and settings/new-order forms retain their existing workflow.
- [Finance GL Accounts](../src/org/FinGl.tsx) opts into a compact section picker instead of the persistent sidebar via [Finance frame](../src/org/finKit.tsx); entity badge, search, scope, current routes and approvals remain. Chart of accounts has mobile summaries. Other Finance frames retain their existing navigation.
- [Asset register/approval list](../src/org/AssetRegister.tsx), [HR directory](../src/org/HrShell.tsx), and [Procurement dashboard record drill-down](../src/org/ProcurementDashboard.tsx) adopt mobile summaries. Restricted employee export remains disabled. No additional HR fields or permissions are exposed.
- [Browser fixture](../tests/browser/interface-fixture.tsx) and [runner](../tests/browser/interface-acceptance.mjs) retain all previous cases and add four mobile/desktop Daylight/Emerald operational and Finance layout cases, screenshots, view switching, authorized record opening, full table toggle, overflow and section navigation. [Responsive regression](../tests/independent/responsive-ui.test.mjs) adds actual consumer/source guardrails. New tests not yet reported passed; fixtures use fictional records and shared components, not authenticated full operational screens.

Acceptance still requires exact new revision CI, deployment, and user before/after review of these real screens. Remaining specialized interfaces, all other forms/dashboards and actual role-based acceptance are not represented as completed. Existing theme values, backend endpoints, transaction rules, access controls and live records unchanged. Only develop modified.

## 18. Preventive Maintenance lifecycle workspace — 2026-12-08

Scope: Maintenance › Preventive Maintenance Schedules. Interface and navigation only; no PM business rule, approval, safety, rota or posting logic changed.

- [Shared model](../src/shared/pmWorkspace.ts) defines six ordered lifecycle stages (Schedules → Staging → Calling → Planning & scheduling → Execution → Closing & compliance), each with its own status vocabulary, and pure role-based view access. The model never grants an action; every mutation is still authorized by the existing backend routes.
- [Workspace shell](../src/org/MntPreventiveMaintenance.tsx) replaces the 11-item drawer with the shared [SubmoduleHeader](../src/components/SubmoduleHeader.tsx) menu and a sticky [lifecycle rail](../src/org/MntPmStageRail.tsx) with live counts. Each view is deep-linked as `organization_home/mnt_preventive_maintenance/<view>[/<id or status>]`, so stage navigation is captured by the existing client audit tracker; legacy tab ids redirect to the new views. Restricted views show a permission-restricted state.
- New read-only endpoint `POST /api/org/mnt/pm/workspace` (MNT.view) returns menu-level capabilities (canAnywhere / pmEditable / PM governance) and separation-of-duty badges. `POST /api/org/mnt/pm/dashboard` gains read-only metrics `awaitingPlanning`, `awaitingClosure`, `closed` and a `summaryOnly` option.
- [Overview](../src/org/MntPmOverview.tsx): role-filtered next actions, weekly pipeline funnel, attention tiles, Work Group breakdown and schedule portfolio statistics. [Stage boards](../src/org/MntPmDashboard.tsx) show only each stage's statuses. [Staging and calling](../src/org/MntPmGeneration.tsx) are separate stages over the same batch store. Planning keeps the one-time common plan per called schedule; discipline and duty rota are optional links.
- [My PM tasks](../src/org/MntPmMyExecution.tsx) is the technician landing view: day-grouped cards, machine-state chip, safety prerequisite reminder, QR scan and encrypted offline observation drafts unchanged. Technicians do not see staging, calling, planning, hierarchy or governance.
- Schedule detail adds a lifecycle stepper, the default catalogue activity (steps, outcomes, skills) and the safety basis (machine state, CHECK/EXECUTE, risk level, catalogue class and permits) with links to Safety risk assessments and LOTO when the Safety module is available.
- Tests: [workspace navigation](../tests/independent/maintenance-pm-workspace-navigation.test.mjs) and extended [dashboard core](../backend/maintenancePmDashboardCore.test.ts). Fixture screenshots reviewed at 390 and 1280 CSS pixels in Daylight and dark presets; live role-based acceptance with real accounts is still pending.

## 19. Maintenance window workspace and dynamic Gantt — 2026-12-08

Scope: Maintenance › Maintenance windows (execution windows and weekly PM windows). Opening a window shows one [workspace](../src/org/MntWindowWorkspace.tsx) with seven tabs: Pre-maintenance checklist, Mapped orders, Gantt chart, Resources loading, Equipment loading, Costs and Post-maintenance checklist. Tab changes are recorded by the client audit tracker (`mnt.window.tab`).

- [Plan model](../src/shared/maintenanceWindowPlan.ts) (pure): order sequence (finish-to-start, lag, snap to 15/30/60 min), same-person overlap (flag in red or resolve automatically), resource-aware critical path with float, loading arithmetic and time-zone helpers.
- [Gantt](../src/org/MntWindowGantt.tsx): week grid of work orders × the seven dates; tapping a date opens the day timeline with each order and its activities, finish-to-start links, critical path stripe, float whiskers, red overlaps, equipment row with other windows, shift band of a focused person, zoom, drag (mouse/pen), arrow-key nudges and a start-time editor on touch.
- [Loading](../src/org/MntWindowLoading.tsx): personnel loading against workforce shift rules (holidays and leave removed; planner default when no rule) with a critical-people register, and equipment loading against the work centre calendar or the planner's hours per day; both with RichTable table views (Excel, templates).
- Backend [window planning](../backend/maintenanceWindowPlanning.ts): `window_insight` (read, MNT.view scope), `window_gantt_settings` (MNT.WO.plan or schedule; optimistic version; audited `mnt.window.gantt_settings`; critical people limited to people of the window) and `window_reschedule` (MNT.WO.schedule with the window lock role; reason 10–500 characters; future quarter-hour starts; PM fixed due times and occurrence intervals respected; PM verified intervals moved with the same named team and restored if the governed `save_window` refuses; audited `mnt.window.rescheduled`). `POST /api/org/mnt/costing` accepts `codes` (up to 60) for the read-only Costs tab; currencies are never added together.
- Tests: [window workspace](../tests/independent/maintenance-window-workspace.test.mjs) and the end-to-end maintenance scenario (insight, settings version conflict, reason, quarter-hour, foreign activity and a successful reschedule). Fixture screenshots reviewed at 390 and 1280 CSS pixels; live acceptance with real accounts is still pending.

## 20. PM task feedback by CHECK / EXECUTE, PM findings and executed break-in sub-orders — 2026-12-09

Scope: Preventive Maintenance task feedback, work requests from PM findings and break-in sub-orders.

- [PM feedback](../src/org/MntPmFeedback.tsx) (rules in [maintenancePmFeedback](../backend/maintenancePmFeedback.ts)): EXECUTE → *Executed successfully*; CHECK → *All is well* or *Issue observed*; *Stopped before completion* stays the safe exception (no full PM credit). Actual time comes from End task. Failure mode, cause and solution types are asked only for a break-in job.
- **Issue observed:** a work request is raised immediately (origin and parent PM order recorded, audited `mnt.wr.raised_from_task_feedback`) and goes through the normal independent review. Confirming it (or closing it at review) creates a sub-order of the PM order (`WO…_n`, origin `pm_finding`) instead of a new number.
- **Break-in job done on the spot** (CHECK or EXECUTE): booked immediately as an executed sub-order ([maintenanceBreakIn](../backend/maintenanceBreakIn.ts); Break-in Maintenance type, no planning or window) with classification, people and minutes, tools, external service note and spares used. Spares are validated against stock, reserved and put on a stores issue voucher for the person who used them; stores issues (maker-checker), the executor confirms actual usage, stores reconciles. The actual spares cost is submitted under the Chart of Authority (MNT.WO.costApprove; the booker and people who did the work cannot approve; planners resubmit with a reason). Safety sign-off and technical closure follow the governance policy. Booking and the finding request are idempotent per PM task.
- Sub-order numbering is shared ([maintenanceSubOrders](../backend/maintenanceSubOrders.ts)) by planned break-in, executed break-in and PM-finding orders; no number is reused.
- Tests: [PM feedback](../tests/independent/maintenance-pm-feedback.test.mjs) and the end-to-end maintenance scenario (booking, voucher, issue, usage, reconciliation, CoA cost approval, safety sign-off; PM finding confirmed into a sub-order).

## 21. Gantt optimization, work order drill-down, closure verification and PM time correction — 2026-12-09

Scope: Maintenance window Gantt and PM task end / time correction. Window saves, PM intervals, safety, capacity and Chart of Authority rules are unchanged; new actions are role-gated and audited.

- **Work order drill-down** ([MntWindowOrder](../src/org/MntWindowOrder.tsx)): tap an order in the week grid, day Gantt or Mapped orders. Pinned header, closure progress (executed / reconciled / closure verified), the order's tasks in scenario sequence with times, people, critical / float / overlap chips, each task's activity steps laid out in time, and its break-in jobs.
- **Sequencing:** move tasks up or down; the sequence is saved in the window plan settings (`taskOrder`) before a scenario is applied. A task never moves ahead of a task it technically depends on (client guard and server refusal, `taskOrderViolations`).
- **Optimize** (pure `optimizePlan`): *Shortest finish* (critical path first, as early as people are free) or *Resolve clashes only* (never earlier than the current start). Started, finished, fixed-time and closed-window activities stay put; PM work never starts before its occurrence interval. Before/after metrics; nothing is saved until Apply with a reason through the governed window save. **Critical path** sheet lists the critical chain and zero-float activities.
- **Closure verification checkboxes:** `task_closure_verify` needs MNT.WO.technicalApprove and the configured MNT.WO.CLOSE_APPROVAL role, never the task performer, locked after safety sign-off; withdrawal needs a reason. Audited `task.closure_verified` / `task.closure_verification_withdrawn`. Optional plan setting *Require closure verification before window sign-off* blocks window safety sign-off until every executed task is verified.
- **Break-in from the Gantt:** `book_break_in` (MNT.WO.execute / MNT.TASK.FEEDBACK; started or finished task; before sign-off) uses the shared break-in fields and books an executed sub-order (origin `executed_break_in`, idempotent booking reference). The booker must have taken part.
- **PM actual time:** End task offers Now, Start & end, Start & duration, End & duration ([MntPmTiming](../src/org/MntPmTiming.tsx), [pmTimeEntry](../src/shared/pmTimeEntry.ts)), entered in the plant time zone, minute precision, past times allowed inside the occurrence's schedule window (hourly, shift, daily, weekly — `pmScheduleWindow`), never in the future. *Correct actual time* (`pm_adjust_timing`, execution team only, before feedback, reason ≥ 10) keeps the previous times; audited `pm.timing_adjusted`.
- Tests: [Gantt, closure and timing](../tests/independent/maintenance-gantt-closure-timing.test.mjs) and the end-to-end maintenance scenario (role-gated, independent and withdrawable closure verification; idempotent Gantt break-in booking). Fixture screenshots reviewed at 390 CSS pixels.

## 22. Weekly window structure, Gantt saves without confirmation and personal step checks — 2026-12-09

Scope: Maintenance windows list, window Gantt saving and task execution steps.

- **Windows list:** execution windows created for a weekly PM window are no longer listed in the general table; they appear in the weekly window's new *Execution windows* tab (same RichTable columns, [mntWindowColumns](../src/org/mntWindowColumns.tsx)). The weekly card shows how many are inside; opening one returns to its weekly window on Back.
- **Gantt saves directly:** start edits (saved together a moment after the last nudge), task re-sequencing, plan settings and **Optimize** (goal set in plan settings: shortest finish or resolve clashes) save straight through the governed `window_reschedule` with no reason dialog. The server records the Gantt action as the audit reason (`GANTT_SOURCES`), and scheduling authority, PM intervals, people, capacity and safety are still re-checked. The banner offers **Undo** of the last save.
- **Personal step checks:** each task step is ticked complete by a member of the execution team with the minutes it took (`task_step_check`; in progress only; time bounded by the time since the task started; only the person who ticked can change it; audited `task.step_checked` / `task.step_unchecked`). Every step must be checked before End task / Physical work complete and before completion. A PM task may end with open steps only by confirming it stopped before completion, which then allows only the *stopped before completion* outcome. Paper executions keep the controlled paper record. The Gantt drill-down shows who did each step and the actual minutes.
- Tests: [Gantt, closure, timing and steps](../tests/independent/maintenance-gantt-closure-timing.test.mjs), [window workspace](../tests/independent/maintenance-window-workspace.test.mjs) and the end-to-end maintenance scenario (step checks before completion, bounds, ownership, idempotency, audit).

## 23. Corrective maintenance path end to end — 2026-12-09

Scope: work orders other than PM schedules (breakdown, corrective, requested work). No PM behaviour changes.

- **Maintenance path** ([MntWoPath](../src/org/MntWoPath.tsx), [maintenancePath](../src/shared/maintenancePath.ts), [gatherer](../backend/maintenancePath.ts)), at the top of the work order. The path has 12 distinct stages:
  1. work request
  2. work order
  3. assessment
  4. cost approval (CoA)
  5. planning and readiness
  6. maintenance window
  7. spares issue
  8. execution
  9. feedback and reconciliation
  10. safety sign-off
  11. technical closure
  12. financial settlement

  Each stage shows its state (done, current, blocked, warning, pending, skipped), who acted and when. A next-step card names the owner and the action.
- **Alignment panel:** procurement (requirements and purchase orders awaiting delivery), safety (risk review, permits, hazards, open incidents), the asset (equipment, asset tag, criticality), and people (allocated people and anyone on approved leave during the window).
- **Plan confirmed → window:** confirming readiness opens the windows page in "Schedule WO…" mode. From there you either attach the order to an open future window of its equipment, with an automatic reason, or create a new window prefilled from the planned date and task hours. The governed window save re-checks people, leave and working hours, overlap, capacity and safety, then returns to the work order.
- **Stores issue voucher with posting confirmation:** raising a voucher shows the work order cost center, the expense GL account of each line and the amount at moving average. These come from the same account determination as the goods issue (`goodsIssuePostingPreview`). The planner confirms them, and the server refuses a confirmation that no longer matches (`postingDifferences`).
  - **At issue:** stores re-check the GL accounts and cost center. If finance changed them, the planner re-confirms first (`/siv/reconfirm`).
  - **Journal:** the goods issue journal (GI_WO) posts immediately at issue. The voucher shows the posted amounts and journals.
- **Financial settlement at closure:** technical closure, or safety closure when no technical approval is required, and early closure journal the internal labour (`MNT_LABOUR`: debit MAINT_LABOUR, credit MAINT_LABOUR_APPLIED on the work order cost center; actual hours × approved costing rate; one journal per work order).
  - Materials (GI_WO) and services (SVC_ACCEPT) are already journalled when issued or accepted.
  - Closure never waits for finance: when labour cannot post (finance not live, accounts not mapped, rate currency), the reason is recorded on the work order and shown as a warning for Finance.
- Tests: [corrective path](../tests/independent/maintenance-corrective-path.test.mjs); the end-to-end maintenance scenario covers:
  - voucher posting confirmation and its refusals
  - the settlement record after closure
  - the 12-stage path on the closed order

## 24. Test-mode safety bypass, posting verification with cost center split, and PO responsibility notice — 2026-12-09

- Safety bypass (Maintenance setup → Safety bypass, TEST MODE ONLY):
  - Only the organization super admin, only while MEMS test mode is in force (development environment); typed phrase `BYPASS SAFETY`, reason, 1–24 hours, never longer than test mode; switching off is always allowed.
  - Relaxes, for that super admin's own requests only, the safety gates of work order assessment (machine status, energy sources, permits, LOTO, live work, incomplete equipment safety, intolerable residual risk) and planning (risk review readiness, every-task risk).
  - Execution, isolation, window safety prerequisites and safety sign-off are never relaxed. Enable/disable is audited; each relaxed gate is recorded in the test mode audit; a red banner shows on work orders while it is on.
- Posting plan of corrective work orders (planning, before readiness):
  - The planner verifies the work order cost center and the GL account of each spare; the cost center (never the GL account) can be split by percentage, to 5 decimals, adding up to exactly 100%, across open cost centers of the same legal entity.
  - New readiness item "Posting verified"; changing the assessment makes it stale.
  - Goods issue splits the expense debit to the cent (largest remainder); the inventory credit is not split. Service acceptance uses the same split unless strict budget control applies. Stores issue vouchers show and can adjust the split.
- Mandatory cost center / GL verification:
  - Maintenance purchase requirements (procure, secure spare, external procurement), purchase requirement submission, order creation from a requisition (new and consolidate) and order confirmation. The server re-checks each line as it stands now and records who verified it.
- PO approval: a versioned notice of responsibility (Chart of Authority, personal accountability, permanent record, disciplinary consequences) must be accepted; the acceptance is stored with the approval step.
- Tests: [posting and safety bypass](../tests/independent/maintenance-posting-safety-bypass.test.mjs); the maintenance scenario covers verify_posting, the split on the stores issue voucher and goods issue, and the refusals; the test mode scenario covers the bypass gates.

## 25. Safety bypass fixed for all work orders; procurement verification and posting end to end — 2026-12-09

- Safety bypass (test mode, super admin), fixed:
  - Equipment safety snapshot: each condition is now relaxed as a whole (several were written `a || b && !relax()`, so only the last part was bypassed), and a task with no equipment safety record is accepted as an empty, marked snapshot.
  - The assessment screen no longer blocks on equipment safety gaps while the bypass applies to the signed-in user.
  - Work request assessments may be saved without a task risk assessment (audited).
  - Applies to every work order type, PM included: the PM equipment safety review, the risk review and the readiness item. It also covers the stored-energy check when scheduling windows.
  - At readiness the bypass is recorded on the order (risk review marked bypassed, PM tasks marked). Later checks accept it only while the bypass stays in force, so they block again once it ends.
  - A red notice shows on every open order where checks were bypassed. Window safety prerequisites and safety sign-off are never bypassed.
- Procurement verification of cost center and GL:
  - Every goods receipt (procurement or warehouse) verifies each line's cost center or warehouse, debit account (inventory, asset clearing or line GL) and the GR/IR credit; the warehouse sees no prices.
  - Also verified: service acceptance (with any work order split), requisition confirmation, supplier invoice capture and every approval level, payment preparation and every approval level.
  - PO approval shows where each line is charged.
  - The server re-checks each verification against the accounts as they stand now and records it.
- Posting:
  - Direct (non-stock) goods for a corrective work order follow its verified cost center split; the GL is never split, and GR/IR stays on the line's cost center.
  - Reversal and re-posting of such receipts credit the shares as posted. A split line can be re-posted onto one cost center, including its own.
- Tests:
  - [posting and safety bypass](../tests/independent/maintenance-posting-safety-bypass.test.mjs)
  - test mode scenario: bypassed snapshot, work request risk, bypass in force
  - AP scenarios: verification, refusals, direct split receipt, reversal and re-post

## 26. Task resource limits named and checked in the assessment form — 2026-12-10

- The generic "Invalid task resource quantity or cost." is replaced by messages that name the task, the item (spare, service, job role, subtask, external resource), the field, the allowed range and the value entered.
- The limits live in one shared module (`src/shared/taskResourceLimits.ts`), used by both the server and the assessment form. The form lists out-of-range values in the Spares, Services and Resources sections, so commit is no longer refused unexpectedly.
- Catalogue subtask estimates are rounded up to whole quarter hours, with a minimum of 15 minutes (the planning minimum). Steps without an estimate stay at 0 and are flagged for entry.
- Tests: [task resource limits](../tests/independent/task-resource-limits.test.mjs).

## 27. Spare pricing from agreements, advisory competency match, agreement Actual Benefits — 2026-12-10

- Spare cost in planning: what is reserved from the warehouse is priced at the stock's moving average. What is still to buy (or all of it, when the stock has no value) is priced at the active purchase agreement's price where the material has one in date, else the material's standard price. The assessment estimate also uses the agreement price. The spare card shows the source and the saving per unit against the standard price, and units show by name.
- Competency matching is advisory for every work order:
  - a live "Competency match" shows which task skills the chosen people hold;
  - a gap does not stop the plan, but must be acknowledged;
  - the missing skills are recorded on the allocation and in the audit note.
- Purchase agreement › **Actual Benefits** tab:
  - After each goods receipt posts, the saving on lines bought under the agreement is logged: net quantity × (standard price − price paid). The amount is in the agreement currency and the organization currency, and the record keeps the receipt, order and journals.
  - Reversals reduce it.
  - "Rebuild" (agreement manager) logs any receipt not yet logged, and never double counts.
- Tables no longer total numeric identifier columns such as line or item numbers. This fixes the clipped "Σ 60" footer on agreement materials.
- Tests: [agreement benefits and spare price](../tests/independent/agreement-benefits-spare-price.test.mjs); the AP live scenario covers benefit logging and rebuild.

## 28. Maintenance activity metadata: duration unit and quantity, skills, asset energy and energy-aligned SAF decisions — 2026-12-12

- Every catalogue activity and task (library activities, statutory activities, reference activities and the site catalogue) now carries a determined duration:
  - unit code from the GitHub MNT `maintenanceDurations` list (DUR-001 Minutes, DUR-002 Hours, DUR-003 Days), now included in the GitHub → database synchronization;
  - a quantity that converts back to the exact minutes;
  - a basis: catalogue, sum of tasks, split across tasks by working method, or a standard estimate flagged for confirmation.
- Hazardous energy for each asset:
  - broad equipment rules recommend codes from the SAF `hazardousEnergy` families (SAF_03_01 Electrical … SAF_03_10 Specialized) and the utility categories (UTL-xx);
  - powered equipment with no other electrical source gets "Electrical power supply — type to verify";
  - every recommended code is checked against the masters by a test.
- SAF decision questions follow the asset energy:
  - for stopped physical work, "moving parts or stored energy" is answered from the Mechanical, Hydraulic and Pneumatic families;
  - "other hazardous-energy exposure" is answered from the Electrical, Gravity, Pressure, Chemical, Thermal, Radiant, Specialized, Hydraulic and Pneumatic families;
  - each isolated task lists the energy sources to isolate;
  - hand-offs (escalate, raise, request…) and record reviews are no longer proposed as Full LOTO;
  - "under de-energized inspection" is proposed as isolated work.
- Catalogue alignment checks against the live database lists:
  - duration units, SAF activity classes and the SAF decision-question wording (GitHub-editable labels are shown);
  - alignment stats and acceptance now also require durations, asset energy and energy-aligned answers;
  - the gap report lists the tasks that fall short.
- Screens:
  - preloaded activity tables show Duration (unit), Duration basis, Hazardous energy and Metadata status, on phone records too;
  - the inherited defaults drill-down shows the duration, energy families, proposed SAF class and energy basis;
  - the V4 preview shows the proposed answers and energy alignment per task.
- Tests: [activity metadata determination](../backend/activityMetadataDetermination.test.ts) audits all 61 V4 activities (183 tasks) and the statutory candidates offline.
- First dev readback over the 16,906 V3 activities:
  - durations were complete (16,906 activities and 62,728 tasks);
  - only 8,925 activities had asset energy.
- Follow-up:
  - energy is now also evidenced by each task's linked SAF risk scenarios, through the hazard category and exposure wording;
  - the V3 component vocabulary was added to the energy rules;
  - passive structures (frames, roofs, finishes, track, hulls…) are recorded as having no hazardous energy rather than flagged;
  - read-only tasks count as energy-aligned whatever the asset energy, because their method excludes exposure.

## 29. Every task reaches an SAF class; M/D disciplines and skills on every task and activity — 2026-12-12

- SAF decision tree: a task whose working method is undefined or mixed now takes a conservative stopped and fully isolated path, so it ends in Full LOTO (AC03) instead of no class. Explicit live electrical or high-voltage switching work routes to Working on Live Equipment (AC05), with AC21 or AC08 as its routing class. Defined methods are unchanged.
- Disciplines: every task and activity has at least one mandatory (M) discipline. Where the task wording gives none, the fallback order is:
  1. a desired discipline promoted to M;
  2. a discipline from the asset energy (Mechanical, Electrical, Hydraulic, Pneumatic, Pressure/Thermal, Lifting);
  3. Mechanical.
  Activities combine their tasks' disciplines: M wins over D, so an activity with an electrical task and a mechanical task lists both as M.
- Skills: `skillRequirements` marks technical competencies M and work-method and baseline competencies D, for each task and merged per activity.
- Schema 2026.12.12.15: catalogue projections and PM local catalogues recompute.

## 30. Maintenance flow polish: Work Request to Assessment, one reference convention, tighter access — 2026-12-15

Scope: the Maintenance work request screen, technical classification, work order header and the activity/task assessment. UI, wording and one access guard only; no workflow, permission matrix, approval, audit, cost or data change.

- **Action bar on top, always active.** The request screen keeps back, record, one status chip, the single primary action and a More menu pinned. Secondary actions (close, return, decline, edit, cancel) move into the More sheet, built on the shared modal lifecycle (Escape, focus return, outside tap, 44px targets). The same server `can` flags decide what exists; the development test-override marker is kept. Actions are no longer below the fold in the scroll area.
- **Logical request flow.** Pinned brief: title, labelled Priority and Criticality, maintenance classification and one location line. Scroll area, in order: attention cards (information requested, declined, closure), Finding with photos, Where and why, assessment summary, linked orders and progress, history. The three-times-repeated "Work request" label, the duplicate status and the duplicate reviewer name are gone. A tab strip is drawn only when there is more than one tab.
- **One reference convention** (`src/shared/maintenanceReference.ts`, `src/org/MntReference.tsx`): a record is "code · name", a hierarchy is "›", and a request on the equipment alone always reads "Equipment level". Classification shows names (Breakdown Maintenance › Partial Breakdown); a raw code such as MT01.02 is never shown. The list columns, request detail, classification wizard, work order header and assessment context all use these helpers. The Equipment label replaces "Equipment unit" in the request screens.
- **Assessment.** Activity list header is two rows (title and location with a More menu; Add activity and Review assessment). Save draft and Save & exit live in the menu. The assessor's own activities come before Suggested activities; a first assessment still starts with suggestions. The task view is one compact row plus the section picker (`StepNav compact`, other consumers unchanged); the picker no longer repeats the current section name.
- **Readable warnings.** LOTO, open-item and unsaved markers, blockers and the status chip use the repo `.mems-warning` surface (yellow surface, dark ink) with an icon, instead of amber text that failed contrast in Daylight.
- **Access.** `POST /api/org/mnt/assessment/options` returns organisation-wide supplier, safety, skill and risk-matrix master data. It now requires at least one maintenance permission (any holder, planners and PM planners included) before any data is read; record-level visibility is still enforced when a work request or order is named.
- **Recorded deviations, not repaired here:** the shared `Badge` warn tone (amber text) and the shared `StepNav` "Needs attention" colour are still used by other modules; the Safety Review and final-review sections of the assessment keep their existing layout. Migrate them with their owning modules.
- **Evidence.** 390px screenshots in Daylight and Dark before and after (no horizontal overflow, no page errors); web and backend type checks; route audits; build; full test suite including `tests/independent/maintenance-flow-reference-and-access.test.mjs`. Source and CI results are not live-deployment results: confirm the dev deployment separately.

## 31. New work request wizard: location highlight, priority page, impact list, double tap, gallery — 2026-12-15

Scope: the New work request wizard (`NewRequest` in `src/org/WorkRequests.tsx`) and the photo buttons of the edit form. UI only; the step list, the validation rules, the submit payload, permissions, audit and backend are unchanged.

- **Describe the issue.** A highlighted "Selected location" card (brand border, tinted surface) shows the cost center, equipment and assembly, with Change back to the picker. A request on the equipment alone reads "Equipment level · No assembly selected". The page now holds only the title and the finding.
- **Priority on its own page.** Priority is the first page of the "How did you find it?" step ("How urgent is it?"), then the source groups and sources. It is still required: Next stays disabled until one is chosen, and the review step's Change opens this page. Each priority card has its own colour bar and icon. Before, all four dots were the same red because the seeded master list gives every priority one colour; `src/shared/requestPriority.ts` keeps the configured colours when they differ and otherwise uses a severity ramp.
- **Impact list before the photos.** Choosing impacts now leads to "Your impacts": one row per impact (group and label), a 44px Remove control, "Add more" (disabled with a note at the limit of 5) and a count. An empty list blocks Next. Back leaves the list first; the review step's Change opens it.
- **Double tap / double click moves on.** On every wizard page, anywhere on the page: empty space, text, or a selection card (a location, priority, source group, source or impact group card). It calls the same validated `goNext` as the Next button, so an invalid page does not move. On an impact card it chooses the card and goes to the list; the second tap never switches the card off. It never runs on the last page (the review) and never inside a text field, select, label, link or an ordinary action button (Back, Change, Remove, Add more, Take photo), or on photo thumbnails (`data-no-dblnext`). The action runs from the click of the second tap, which is swallowed: running it on pointerup let the browser's still-pending click press whatever sat under the finger on the next page. The rules are in `src/components/doubleTap.ts` (unit-tested without a browser), the React wiring in `src/components/useDoubleActivate.ts`.
- **Gallery and camera.** The hidden `sr-only` inputs opened by a scripted `.click()` are replaced by a real label with the input stretched over it, so the person's own tap lands on the input (the form that Android WebViews and PWAs honour most reliably). The input is reset only after the files were read, not before. A busy upload is now explained instead of silently ignored, an empty result says so, and `src/components/useFilePickerWatch.ts` reports a picker that never opened ("The gallery did not open…") or that closed without a file or a cancel ("Nothing came back from the gallery…") in a visible warning. A normal pick or a cancel clears it. The edit form uses the same inputs and hint.
- **Polish.** Step counter shortened so it never wraps at 360px; progress segments have a 20px tap height and `aria-current`; the review page folds the asset into one "Where" block (cost center, equipment, assembly, asset), the title into "Finding" and shows the priority with its colour; amber text replaced by `.mems-warning`; theme tokens in place of fixed slate and white classes on the touched pages.
- **Not changed.** `STEPS` and the pinned test strings; the Android wrapper (`MainActivity.java`) already handles the camera, ClipData and single content URIs, and an installed APK older than the repository wrapper cannot be fixed from the web layer; no APK was built.
- **Evidence.** A phone-size browser walk-through (touch, 360, 390 and 768px, Daylight and Dark; 94 checks each) covering the location card, priority colours, double tap on every page, impact remove/add/empty, gallery files (good, empty, undecodable, silent picker), the review page, and that a double tap never submits: no horizontal overflow and no page errors. Unit tests in `tests/independent/wr-wizard-flow.test.mjs`; web and backend type checks; route audits; build; full test suite.
- **Recorded deviation.** The root cause of "From gallery does nothing" on the reporting phone could not be reproduced here, since no device or APK was available. The change removes the script-opened hidden input, the early reset and the silent paths, and makes the remaining failure visible, but it has not been confirmed on that phone.

## 32. Asset Engineering Library browser (MEMS Admin, Asset Management metadata) — 2026-12-16

- New `src/admin/AssetEngineeringLibraryBrowser.tsx`, shown in MEMS Admin → Modules → Asset Management → Metadata, above Universal Failure Diagnostics.
- Mobile-first drill-down with a pinned action bar (`data-ael-action-bar`: back, record, status, save, validate, submit, approve or return, download) and a single lazy-scrolling content area (`data-ael-scroll`). Levels go library → assembly → activity → task → hazard risk.
- Lists use the shared `RichTable` with global search, column management, criteria filters, Excel export and saved templates: assemblies, assets, sectors, FMEA and activities. Record editors use the shared `Sheet`, with field verification before Apply and server validation on save.
- Theme roles only (`text-ink`, `text-soft`, `text-muted`, `border-line`, `bg-panel`, `bg-page`, `bg-brand`); warnings use `.mems-warning`.
- Evidence: phone-size walk-through at 390 px in Daylight and Dark, reaching every level with no page errors and no horizontal overflow (fixture-based; live data not opened).
- Details: [Asset Engineering Library](asset-engineering-library.md).

## 33. Asset Engineering Library 1.1: v2 catalogue fields and Standards tab — 2026-12-16

- Activity type field and column, task view with timed steps (phase, minutes, critical and hold-point badges, expected result, hazards at the step), measurements, follow-up rules, references, applicability, competencies and source; the task editor edits all of them with field verification.
- New Standards tab: workflow defaults by subcategory (non-bypassable safety controls shown on every entry) and the technical reference library as a RichTable; saved with “Save library header”.
- Machine states shown with plain labels from the masters API.
- Evidence: phone-size walk-through at 360, 390 and 768 px in Daylight and Dark, through the Standards tab and an imported v2 task, with no page errors and no horizontal overflow (fixture-based; live data not opened).

## 34. Asset Engineering Library: one reference, 100% subcategory coverage — 2026-12-16

- All 102 assemblies authored; each of the 19 subcategories has activities or a justified not-applicable reason, enforced by the model on build, upload, Admin save and publication.
- Admin browser: Coverage column in the assemblies RichTable; Coverage section per assembly (RichTable, one row per subcategory, global search, Excel export) with a verified editor for not-applicable reasons. Existing Badge tones, Sheet editor and mobile record fields reused.
- Retired Universal Maintenance Program draft modules, bundled release data and the unused external browser removed.

## 35. Maintenance depends on the engineering library — 2026-12-16

- Organization design: equipment shows an **Engineering library asset type** card (suggestion, SelectionSheet search and confirm, save and load assemblies). Assemblies show an **Engineering library assembly** card; re-linking needs a verified reason. Both reuse Card, Badge, Alert, TextArea and SelectionSheet, and are mobile-first.
- Maintenance assessment: adopted library activities are pre-filled. **+ Add activity** offers to copy another library activity of the assembly, with search and a contained, lazily scrolled list.
- Checked at 360, 390 and 768 px, in Daylight and Dark, with no page errors and no horizontal overflow.


## Asset catalogue screens (engineering library)

- **MEMS Admin, PRC · Asset catalog:**
  - **Browse** (default): card drill-down from asset group to task, with tabs only where a level diverges. The action bar (back, path, search, tabs) is fixed; only the content scrolls, and it loads lazily.
  - **Coverage**, **Asset classes**, **Class links** (Apply, Change link, Dismiss), **Standard types** (read-only) and **Tools reconciliation**.
  - Every table is a RichTable (search, column filters, sort, move/show columns, Excel export, saved templates), sized to the screen with its own scroll.
  - Every change opens a sheet with the affected records and a verified reason (10–500 characters).
- **AST · Engineering library:** drafts are validated and then published (Publish); verified releases can be activated.
- **Organization AST · Asset catalog:** shows the library version and counts.
- **Organization design:**
  - equipment shows its class's asset type, with "Use …" and a "What happens" preview (relink, add, keep) before a switch is saved;
  - each assembly is labelled a full library assembly or a standard library type.
- **Asset defaults panel:** shows the maintenance basis and, for standard types, their failure modes, each task's steps and SAF class.
- **Standard type depth:** Browse shows a Failure modes tab for each standard type, and its tasks open on Details (safety class, permits), Steps and Risks. Checked at 360, 390 and 768 px in Daylight and Dark with no page-level overflow.
- **Checks:** at 360, 390 and 768 px in Daylight and Dark, with no page errors, no horizontal overflow, the page itself not scrolling, and reasons enforced.
- **Recorded deviation:** the constitution discourages full-screen menu cards; the Browse cards are the records being browsed, at the user's request.

## 2026-12-20 | Maintenance catalogue triggers

- PM cards and schedule setup show the source event or cycle count. The shared information alert explains when a site can set a separate interval. The original trigger remains visible after an override.
- Keep the existing schedule IDs, access checks, saved site settings and confirmation on interval changes. Use the current theme and field components.
- A component fixture passed at 360, 390, 768, 1280 and 1440 px in Emerald night, Daylight and Ocean. View and edit controls showed the intended state, the source notices stayed within the viewport and neither trigger preselected a calendar interval. This check used no site records.

## 2026-12-20 | Work order safety and the energy register

- The Safety step shows the equipment, current register revision, registered and documented point counts, and the saved task decisions separately. A single point also shows its label and tag. A change to the register prompts review without changing task history or verification.
- The AC22 test fixture covered an empty register followed by a documented point, save and refresh, a revised register, and a different work centre. The assessment screen was checked at 360, 390, 768, 1280 and 1440 px in Emerald night, Daylight and Ocean, including the outstanding item. Read failures and a read-only editor were checked on mobile.

## 2026-12-20 | Actionable work order safety decisions

- Use the work order equipment ID during assessment setup. Show a retry for failed reads and identify unlinked equipment explicitly. Never select a different unit from a label or an assembly.
- Show the first undecided energy point before the assembly reference. Open the existing safety editor at that point, with no default decision. Keep the current permit, class, reason, risk, device, revision and verification rules. Hide saved work order messages and navigation while editing the safety record.
- Synthetic AC22 tests covered a single missing decision on revision 5, rejected incomplete or inconsistent inputs, a valid revision 6 and readback with independent verification still pending. Browser checks covered 360, 390, 768, 1280 and 1440 px in Emerald night, Daylight and Ocean, including delayed or unavailable options, equipment mismatch, retry, read-only access, multiple points, save and reopen. No tenant records were used.

## 2026-12-20 | Reuse completed task safety during work order assessment

- Next and Back skip Safety and Safety Review when the linked equipment assessment is complete, current and has no open safety items. Keep manual access through the section menu and View or edit safety. Collapse the final safety report only if every activity qualifies. Keep the independent verification status visible, with the original acknowledgement and separate planning submission.
- Check adopted activity identity and classification against the active assembly catalogue. Preserve the original source, site edits and costs when the release alone has changed. Record both release identifiers at commitment and identify the affected activity on a genuine conflict.
- The synthetic mobile flow covered a saved assessment with pending verification, manual reopening, and exceptions for an undecided point, retagged point, missing safeguard review, changed device register, missing link, failed fetch and changed task. The review and commitment screens passed at 360, 390, 768, 1280 and 1440 px in Emerald night, Daylight and Ocean. The final confirmation retained the expected dates and KES 40,000 estimate. No tenant data was used.
- All 315 maintenance and safety tests passed locally. Across two engineering releases, 27 checks covered nine corrective activities for the central product bowl at first save, after a draft save and after assessment.

## 2026-12-21 | Corrective work order planning and Stores

- Show the risk and potential injury separately, along with each recorded matrix rating, initial and residual risk, control descriptions, precautions and responsibilities. Use the same table for window reports. Keep missing scores visible.
- Let planners adjust the role for each task and assign eligible employees. Preserve the submitted assessment and the competency review. Remove the free-text allocation evidence requirement. Open work order incident reporting on recorded execution.
- Confirm the cost center allocation and the expense GL per spare. Use the Finance hierarchy for changes and purchases. Refresh open reservation slips after verification and check the GL again at issue. Keep handover with Stores after release.
- Open the equipment’s weekly CM plan from the order. Show each activity across its inclusive scheduled dates using the site calendar. Retain one activity and its actual booking, including when the date range crosses weeks.
- Browser checks with synthetic data covered risk columns, the four-level GL selector, changing roles and employees, and weekly and daily scope at 360, 390, 768, 1280 and 1440 pixels in three themes. The integration fixture tested full and partial reservations, repeated requests, release checks, expense account selection and cross-week planning. No organization records were changed during testing.

### Work order execution checks and reporting · 22 December 2026

- In Maintenance Management → Setup → Approvals, the organization super admin can configure task plan approval and choose separate security positions for plan approval and mitigation verification. An empty position allows a user with access to the order to sign. An inactive assigned position requires correction. The default requires approval unless the order already has a before-execution approval.
- In Execution, show the current blocker and the responsible role. Check each mitigation and precaution individually. Keep Start disabled until the current approved window includes this task, the plan is ready, the required approvals are complete and the controls have been verified. Recheck on the server and before issuing a paper checklist. Use the existing blue border for development test mode. Record each decision and any role override.
- In Personnel, show numbered skill matches and gaps with icons, green and red states and a task fit percentage. Team coverage counts each required skill once. Keep individual fit and supervision details available.
- Use the legal entity’s full posting hierarchy for the order, spare purchases and services. Show the GL and cost center on the spare. Preserve the separate checks for open accounts, legal entity, transaction and period.
- In Risk assessment, download a landscape PDF for the whole order. Keep the same control descriptions and individual scores in the table, checklist and report where applicable. Hide premature closure prompts.
- Synthetic browser checks covered 360, 390, 768, 1280 and 1440 pixels and three existing themes. Checks included role selection, GL changes, skill coverage, blue borders, individual checks, weekly and daily scope and text extraction from a two-page risk PDF. Server scenarios covered stale plans, unassigned and out-of-scope users, development overrides, incomplete checks, posting changes and Stores slips.

### Work order readiness and posting · 22 December 2026

- Keep Maintenance windows disabled until the order has a saved readiness confirmation. Reject premature attempts to attach the order or open a corrective week. Returning to planning removes the order from the weekly scope until readiness is confirmed again.
- Show each blocker beside Confirm readiness and link to the affected task, resource, approval or posting section. Use the same checks for the counter and confirmation, including uncovered skills that need a qualified supervisor. Keep the allocation action above the skill list.
- Display saved cost center splits and GL selections first. Allow changes per destination, restore saved values on cancel and preload the account hierarchy. Consolidate legacy COGS and OPEX headings for display while retaining separate posting accounts. A prior choice on an unchanged stock line can be reviewed again after reassessment and requires new verification.
- Tested with synthetic work orders at 360, 390, 768, 1280 and 1440 pixels in three existing themes. Checked the path from a staffing blocker to Personnel and back, the transition from complete checklist to confirmed readiness, changing a single GL account, editing a cost center, cancellation and retaining a second spare.

### Coaching selection and work order scrolling · 22 December 2026

- Coaching is optional and limited to three skills per task, chosen from skills another team member holds. The server repeats both checks. All other gaps need the planner's acknowledgement and stay on the allocation and in the audit trail; they do not block readiness.
- Selected coaching without a qualified coach still blocks readiness. Only selected coaching requires a competency outcome at technical closure.
- The work order and shared Screen scroll areas contain absolutely positioned content. Hidden screen-reader text can no longer lengthen the page beyond its content.
- Collapse skill lists longer than six and audit notes longer than 160 characters.

### One maintenance window, with reasons and next steps · 22 December 2026

- Work is scheduled in one place: the maintenance window (one equipment, one date, start time and duration). The readiness panel opens it directly.
- An inactive Schedule window button lists every reason, each with its next step: use the next free time, set the needed duration, change the team or open the work order.
- The next free time covers 14 days, respects working hours, leave, other bookings and the dates confirmed on the work order, and is re-checked when the window is saved.
- Adding ready work needs no typed reason. Moving the time of a saved window or removing work from it still does. Capacity warnings are accepted with a tick and recorded with the window.

### Landscape maintenance Gantt · 22 December 2026

- Open the phone chart along the long edge and let the planner return to the window. Keep the rest of MEMS in its usual orientation. Drag an activity using touch or a mouse, use arrow keys or tap for a precise time and quick adjustments.
- Expand orders and activities individually or show all tasks. Scale task bars to the scheduled activity using assessed durations. Show equal estimates if the durations are incomplete. Sort each level independently without changing task numbers, dependencies, checks or bookings.
- Return the affected employee and interval for a staffing conflict on the Gantt. Show shift coverage, the authorized rota editor and the work order allocation form in context. Keep the proposed start for retry. The existing window save validates every move and the existing allocation checks apply.
- Verified sorting, expansion, a refused touch move, rota navigation, employee replacement, retry, undo, nudging and scheduling locks in Chromium with synthetic data. Checked 360, 390, 768, 1280 and 1440 pixel widths in three existing themes. The server scenario also verifies that refusal leaves the window revision and time intact.

### Purchase requirement: purpose first, one category · 26 December 2026

- Page 1 asks for the title, the kind (Material, Service or Project) and one category. Project lists the approved projects the person may buy for and shows what the requirement takes from the chosen one. Items then ask only for the subcategory.
- A material is identified from the catalogue or as a registered material. The technical step compares the attributes with the master data: 99% or more uses the registered material, anything less needs an approved new material.
- The requirement shows its status, then each order with its current state. Checked with fictional data at 360, 390 and 1280 pixels.

### Purchase requirement item · 26 December 2026

- The first item page has three sections: What do you need?, Category, and How do you identify it? The required description stays with the identification choices. Compact choices retain the existing material, service, asset, catalogue, warehouse and description paths; tapping a selected source again keeps the current selection.
- Existing category, subcategory, validation, draft save, costing and subsequent technical and review steps remain in use. Source-only scope: no purchase records or finance setup were changed.
- The web and backend type checks, build, form standards and purchase approval policy tests passed locally. Chromium checks with fictional data passed at 360, 390, 768, 1280 and 1440 pixels in Daylight, Emerald night and Ocean, including source selection, retaining an existing selection, validation and the save request. This does not constitute a live-site verification.

### Inventory account from a purchase item · 26 December 2026

- A warehouse-stock item opens the Finance inventory setting for its own category, warehouse and legal entity. The requester can return to the same unsaved item; Finance users can select an approved balance-sheet account, propose it and open the existing approval from the same flow.
- The proposal changes the selected category default and, where necessary, its matching stock-receipt rule. It preserves unrelated categories and the overall default. Other transaction rules may still take precedence. Existing stock balances are not reclassified by a mapping change.
- Normal Finance permissions, approval and audit remain in force. A mapping version is checked at proposal and approval so a stale request cannot overwrite a newer approved mapping; a retry can finish recording an already-applied request. Fictional backend scenarios cover the change, unrelated mappings, maker-checker, stale requests and retry.
- Chromium checks with fictional data passed at 360, 390, 768, 1280 and 1440 pixels in Daylight, Emerald night and Ocean. They cover selecting an MRO account, a simulated test-mode approval, returning to new and existing unsaved items, and restricted Finance access. No tenant mapping was changed by these checks.

### Purchase order validation and interests · 26 December 2026

- The validation screen identifies the failed checks first, counts failures instead of all checks, distinguishes the supplier's recorded conflict from each approver's declaration and makes checking progress visible. Submission still needs the original checks and confirmation.
- Each PO approver declares their own interest as they decide. A no-interest declaration is saved with that approval; declaring an interest is audited and leaves the decision to another eligible person. A recusal follows a revised version of the order. A stale approval level or revision requires a fresh declaration.
- Synthetic backend scenarios cover multiple approvers, test-mode decisions, conflicts, changes of level and revised orders; the supplier controls and existing approval checks remain in force. Chromium checks with fictional records passed at 360, 390, 768, 1280 and 1440 pixels in Daylight, Emerald night and Ocean, including progress, failure ordering and the count; both declaration paths and warning acknowledgement were checked at phone width. No live PO was changed by these checks.
- Procurement setup has a Units page. Every unit category and unit is listed with what is ordered in it, how it is received, whether it may arrive in parts (by value, by percentage, either, or in full only), whether only whole numbers count, and its priority. Requirements, materials, quotations, orders, receipts and service records follow it, and the server refuses a part delivery the unit or the material does not allow. Checked with fictional records at 360, 390 and 1280 pixels in light and dark themes.
- Projects start as ideas. Any active employee raises one; the department head confirms the need, the committee scores it, an owner writes the business case, finance (and a technical reviewer on larger or safety and legal cases) checks it, and the chart of authority approves it. Approval opens the active project with its charter, budget, sponsor and manager. The project then asks the asset team for planned assets, builds its scope in lots with specifications, drawings and proposal drafts, and after technical review and sponsor release each lot becomes a linked purchase requirement. Shared project costs join the assets after finance prepares and the chart of authority approves. Checked with fictional records at 360, 390 and 1280 pixels in light and dark.
- Projects have a yearly budget. It is set in a chosen currency, divided by percentage or amount down to the level above the legal entity, and allocated to projects by year and quarter. Totals, divisions, allocations, shifts, early release, unbudgeted needs, acquisitions, disposals and year close are numbered requests approved through the chart of authority. A project opens and buys only with allocated and released money. New ideas follow four short steps, each project opens on what to do next, health, budget and alerts, and the portfolio follows the chosen section. Procurement setup decides which categories may start directly in Procurement; none may until it is allowed, and the requirement screen stops and leads to the right module. Needs approved in a work order, plan or project arrive approved when unchanged. Checked with fictional records at 360, 390 and 1280 pixels in light and dark themes.
- A promoted idea now passes through its people before its business case. The all projects manager, a job title set for each level, names the project manager, who names the sponsor. One of them sets the core settings and the other certifies them; the project manager says which roles and cost centers are needed, the sponsor picks the people, and each person and then their manager accepts. The business case is built from editable lists with set units, scope items, risks, milestones, budgetary prices, the replaced asset's options and the ways to pay, with yearly effect on cash, profit and debt. The team evaluates it alone or together. Finance runs funding contracts, depreciation and assets that left, each posted after approval. Checked with fictional records at 360 (dark), 390 and 1280 pixels (light).
- Projects use three master lists: needs, proposals and scope lines, each with categories, codes and descriptions. They start in GitHub (`backend/projectLists`), live in the database and are kept in MEMS Admin, where a change stays when GitHub brings a newer version. An organization can switch entries off and add its own. Ideas and business cases are filled in one item at a time; proposals form options, their scope lines carry one-time and yearly estimates with quotes, and each option shows its return, with safety, duties and quality rated beside the money. A Requests page lists everything projects ask for, whose turn it is, and the decision, return, comments and files. A returned request goes back to the person who returned it. Projects setup is one page of subjects, and the budget shows one currency large and another small. Checked with fictional records at 360 (dark), 390 and 1280 pixels (light).
- Projects are planned as phase, milestone, activity, opened level by level on one screen; purchase lines sit under the milestone that pays for them. A phase has a name, dates, money by budget year and a person responsible who accepts it with their manager. A milestone belongs to one phase. Cost milestones carry money; control milestones (project steps, RFP, order approval, payment) carry none and follow the real purchases. Activities sit under cost milestones, and every asset, material or service has a procurement category and a cost milestone before it is bought. The sponsor approves the plan, and the chart of authority when it is above the budget. Dashboards open the organization level by level and have tabs for overview, costs, progress, procurement and payments, and risks, safety and quality; each purchase step lists its projects, money and who is next.
- Universal roles are one coded list: ISCO-08 categories (2 digits) and subcategories (4 digits), with ESCO occupations and MEMS additions under them (`7233-018`). They start in GitHub (`backend/roleCatalog`), live in the database and are kept in MEMS Admin. The organization administrator adopts categories or subcategories and trims them, adds own roles, and places each job role under one main standard role and up to four more; HR of a company proposes what it does not use and the administrator confirms. Each role has a work area, so projects ask for work areas by kind and size, then pick job roles that people hold in the chosen section, looking one level up when nobody fits. Skills stay separate.
- Every universal role has a profile: level (11, training to governance), technical classification (35), objective, responsibilities by section (key duties, safety, quality, delivery, cost, efficiency, people, environment, compliance, and leadership or learning), measures of success, and reports to, works with and oversees. Profiles start in `backend/roleCatalog/profiles`, live in `hr_role_profiles/{subcategory}` and are kept in MEMS Admin; own roles need one too. A job role shows the profile of its universal role beside its real place in the structure.
- Every responsibility of a universal role has a fixed code: role, section, number (`7233-018.03.02`), and its guide one level deeper: `A` assessment criteria, `L` learning, `Q` guided questions, `E` evidence (`7233-018.03.02.A1`). Guides are put together from the library (`backend/roleCatalog/library`, `hr_role_library`, MEMS Admin) and the role's own words, so an own role has them too; one written by hand replaces it. Numbers are never used twice.
- **General roles, industries and core skills.** General roles name no industry. 102 senior roles have a version for each industry their function serves, chosen in the role, in the choice of a job role's universal role or by a search such as “ceo airport”; our own industry comes first. Every role shows its core skills by category, taken only from the HR skills catalog, and a job role takes them over with one tap. MEMS Admin changes industries, functions and skills in the library.
- **Hierarchy, KPIs and capability.** Every function runs over eight levels, from chief to execution, with a role on each. A shared responsibility says at each level what it asks for there, and any role can show it “On every level”. Every role carries coded KPIs by area, with variants, typical targets and the KPI above that they drive. HR › Performance holds people with their capability score, the assessment set-up of each job role (adopted responsibilities, criteria, KPIs, targets, gates and reviews; prepared by one person, approved by another) and the hierarchy. An assessment runs for 12 months after a baseline: sections are unit standards, responsibilities are specific outcomes, criteria are okay or not okay; the employee answers, the assessor confirms, the employee signs. Employees see their roles, responsibilities, KPIs, skills (unverified ones block nothing) and score in the portal, and the whole assessment downloads as a colour-coded workbook. Code: `src/shared/capability.ts`, `src/shared/roleCascade.ts`, `backend/hrCapability.ts`, `backend/hrPerformance.ts`, `src/org/HrCapability.tsx`, `src/org/HrPerformance.tsx`.

### Project return and history · 27 December 2026

- Project ideas can be returned from later stages, including waiting for budget, to the committee, people or core settings by the authorized roles. Prior scores, a written case and eligible team acceptances are retained. Changed settings are certified again and the changed values are carried into the case; changed team places are filled and accepted. The business case is reviewed and approved again before funding, and an allocation request created before the return must be replaced. The active project keeps its own charter and team controls.
- A project header history icon opens a scrollable, keyboard-accessible dialog. The open idea, project, budget request, phase-plan draft, price request, register entry or scope package supplies its own history. Idea finance and approval decisions, including archived decisions, are in the same dialog. Authorized project administrators can see the versions of project idea settings.
- The project lifecycle fixture covers returns, access, retained cases and acceptances, replacements, certification, archived approvals and stale budget requests. Fictional browser checks cover the return choices and history at 360, 390, 768 and 1280 pixels in Daylight and Emerald night. Browser acceptance remains outside the deployment gate.

### Project milestones by category · 28 December 2026

- The project milestone tab and each phase group milestones under their configured categories, with counts and expandable sections. Milestones without a category remain visible under Other milestones; older entries can recover their category name from the configured list. Search includes category names, and changing the sequence still uses the full first-to-last list.
- The web type check, production build, project sequence tests and a focused category/phase/legacy-data check passed. Browser and live-site verification were unavailable in this environment.

### Milestone category workspace · 28 December 2026

- Open a category from the project or a phase to work in its progress, milestones, activities and PO lines tabs. Arrange milestones within a phase, add and edit own milestones in a category, and link activities and planned purchase lines without changing unrelated links. Existing plan permissions, approvals and closed-phase restrictions apply.
- Planned lines show only their share allocated to the category. Actual order lines load on demand through the existing purchase-order access and price controls and open the authoritative order for further work.
- Project sequence and focused category tests cover ordering, phase scope, shared costs, order-line allocation, category validation and history. A static render checked the category tabs and actions; browser interaction and live-site behavior were not verified in this environment.

### Project scopes and labor estimates · 28 December 2026

- Existing purchase-line records open as scopes, preserving their identities, existing costs and activity allocations. The scope has Basic Information, Detailed requirements, Materials, Assets, Labor and Services sections. Optional catalogue classification, family, item attributes and extra specifications can be recorded for each requirement. Included costs add zero, percentages use an explicit base, and normal, overtime and double-overtime hours are estimated per specialization.
- The project menu opens a work calendar with project start and stop, daily work window, working days, weekly hours and a daily or weekly overtime basis. Hours remain the explicitly estimated amounts; calendar settings do not silently reschedule phases. Scope lines in the approved plan are offered to the purchasing workspace with their scope references and specifications. Compatible requisitions from the same scope can share an order; different purchase kinds and categories remain separate under current purchasing rules.
- Focused cost, persistence, permissions and scope identity checks passed. The project lifecycle fixture checked that detailed scope lines reach purchasing; the purchasing fixture checked consolidation within a scope and rejection across scopes. The scope workspace was statically rendered; interactive browser and live-site verification were unavailable in this environment.

### Scope budget revisions · 28 December 2026

- The budget summary shows the previous value, the approved or proposed total, actual plan revision status and savings or overrun. The four cost subtotals and additional tax estimates sum to the total without counting labor twice. Existing estimates stay unchanged until their requirements are edited; approval follows the project plan's existing workflow. The first recorded baseline is stored with the draft so approved and rejected amounts remain distinguishable.
- Labor is attached to a material, asset or service requirement, and its cost follows that requirement into purchasing. The Labor tab is disabled until a requirement exists. Historical unlinked labor remains visible for correction; new unlinked labor cannot be saved, and an existing parent cannot be removed leaving labor behind. Added taxes are explicit estimates of amounts not already in the prices.
- Targeted financial and lifecycle checks cover taxes, attachment, approval, rejection, persistence and legacy labor. The budget summary and disabled labor tab were statically rendered; interactive browser and live-site behavior were not verified in this environment.

### Approved scope requirements · 28 December 2026

- Detailed requirements group numbered assets, services, materials and labor, each with its code, cost before tax and share of the approved total including tax. The bottom lists each Finance tax, legacy scope tax and the total tax. Withholding is labelled separately and is not added to the cost.
- The in-force project plan supplies approved values. Before the first plan is in force, both scope confirmations preserve the exact signed breakdown; older confirmations use a stored plan only when it matches that signed cost. An unavailable historical breakdown is not invented. A line opens in its usual requirement or labor screen; an earlier approved version is read-only when the draft differs.
- Focused cost, confirmation and project lifecycle checks cover the approved breakdown, individual taxes, withholding, labor specializations, foreign currencies and pending or rejected changes. Browser interaction and live-site behavior were not verified in this environment.

### Scope requirement workspaces · 29 December 2026

- Each asset, service and material opens as a full-screen workspace with Basic Information, Costs, Attributes and Logs. Existing catalogue selection, tax and currency calculations, permission checks and project approval rules remain in force. A workspace saves through the project plan and reports a failure without discarding the entered fields; unsaved changes are confirmed before leaving.
- The scope lists show the name, code and line total, with the existing remove action. The approved requirements list retains its approved-only grouping and opens the same workspace. An older approved version remains read-only when the draft differs.
- Line logs record server-derived additions, edits, removals and calculated line-cost changes, with actor and time. Scope approval decisions are separately labelled as applying to the whole scope. Earlier line events are not fabricated. Line numbers remain reserved after removal, using a server-maintained high-water mark.
- Focused line-history, project lifecycle, scope-cost and purchasing checks cover financial approval, tax, line isolation and permissions. The workspaces and concise lists were statically rendered; interactive browser and live-site behavior were not verified in this environment.

### Scope cost changes and purchasing statistics · 29 December 2026

- A scope cost increase requires the project manager and sponsor to confirm it, including when another line decreases by the same amount. Decisions are tied to the in-force plan revision. The requirement's Costs tab offers a direct way to start a change.
- Project managers and sponsors can record a quotation and a reported submitted PO amount with a reason and reference. These records are evidence and do not create an order or change an approved estimate. Line and scope amounts show their share of the scope estimate.
- Scope statistics show the proposed estimate, approved PO commitments and delivered quantities valued at PO prices, with order charges shared proportionally. Amended orders are counted once; returned quantities follow the purchasing record. Price access and missing currency rates are respected.
- Focused approval and cost calculations are covered by financial checks. Full release, responsive and live-site verification are pending the project workflow.

### Shared KPI master · 2 January 2027

- Maturity metadata and the universal-role library open the same searchable KPI master. The shared sheet keeps its download and synchronization toolbar and save action visible while its content scrolls. KPI area, direction and frequency use standard selectable fields.
- Editing, JSON update and replacement write the GitHub master first, then synchronize the database. Earlier Admin edits are retained when they conflict, and removal checks linked maturity programs and module mappings. Access remains restricted to MEMS staff under the existing read and write guards.
- Focused checks cover catalog round trips, import validation, parent links and reconciliation. Live synchronization and deployment are verified separately through the existing release workflow.

### Teamwork maturity · 2 January 2027

- Teamwork uses the existing mobile assessment and guidance components. The critical-point count includes an open linked action, and the stage gate displays the mandatory minimums. Existing roles, assessment snapshots and audit paths are retained.
- Seven original AI illustrations are labelled as fictional examples. Public sources are linked; sensitive HR cases are not required as general assessment evidence. Live release and synchronization are verified separately.
