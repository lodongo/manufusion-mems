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
