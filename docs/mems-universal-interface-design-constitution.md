# MEMS Universal Interface and Design Constitution

Version: 1.0 | Adopted design baseline: 2026-11-30 | Scope: all MEMS interfaces

## 1. Purpose and authority

Manufusion Enterprise Management System (MEMS) shall provide a coherent, mobile-first enterprise interface across all modules. This constitution defines the permanent design requirements for new and revised screens. GitHub source, shared components and automated checks are authoritative for runtime behavior. Figma is an optional editable design reference, not a runtime dependency or a deployment service. No Figma connection, subscription, asset URL, token, or account shall be required for a user to operate MEMS.

This is the initial governance baseline. Existing deviations are migration work, not a reason to disable working screens. A design exception must have an explicit rationale, owner, scope and planned review; no exception may bypass security, accessibility or accounting controls.

## 2. Non-negotiable theme preservation

- Preserve existing platform theme presets, organization brand selection, organization logos, configured colors and personal appearance preferences. Do not change preset values or saved theme records as part of UI standardization.
- The current Theme interface and applyTheme in src/lib/site.ts are the runtime color contract. Use theme roles, not a new fixed palette: page (--c-page), panel (--c-panel), line (--c-line), ink (--c-ink), soft (--c-soft), muted (--c-muted), brand (--c-brand), brandsoft (--c-brandsoft), onbrand (--c-onbrand).
- Existing brand presets and organization branding remain authoritative; personal appearance may alter neutral surfaces only, as implemented by src/lib/personalTheme.ts. The organization retains brand, highlights and on-brand text.
- New shared UI should use theme-aware classes or semantic token references. Do not introduce fixed brand hex values, arbitrary slate/emerald styling or a Figma palette in new production components. Migrate legacy literals selectively after visual regression checks; do not globally recolor existing screens.
- Preserve existing meaning and implementation of success, warning, danger, critical/overdue, inactive and informational states, including the existing blue test-mode override border. Use existing semantic tokens where provided, add text/icon cues, and validate contrast under supported themes. Do not infer new status meanings or override business-specific conditional formatting.
- Figma variables should mirror these existing roles and representative existing presets, including a light and dark mode; no new mandatory color system.

## 3. Information architecture and navigation

- Hierarchy: module → submodule → selection menu → working content. Keep labels concise and follow the actual configuration or process precedence.
- Use consistent Lucide icons, retaining existing meaningful icons and accessible labels. An icon-only action needs a meaningful accessible name and desktop tooltip where helpful.
- A submodule header identifies that submodule, not a repeated module or intermediate umbrella heading. Use a compact three-horizontal-line selection menu for multiple internal workspaces; close after selection, on Escape and outside dismissal; indicate the selected item.
- Avoid full-screen menu cards, redundant headers, duplicated registers and repeated descriptions. Reserve the main screen for records, forms, dashboards or other operational content.
- Preserve deep links, favorites, recent routes, permission checks, context and existing record identity. Navigation changes must not make previously authorized operations inaccessible or expose unauthorized ones.
- Use shared shell/header/action-bar patterns; do not create competing global navigation systems. Existing Asset Management navigation is the reference pilot.

## 4. Layout and accessibility

- Mobile-first with representative validation widths 360, 390, 768, 1280 and 1440 CSS pixels. These are project test targets, not replacements for current responsive breakpoints.
- Keep top navigation compact; pin essential actions only where appropriate. Avoid competing sticky bars and duplicated toolbars. A table may scroll horizontally within its own region; the surrounding page should not.
- Preserve access to save, cancel, primary actions, filters and selection without requiring unnecessary scrolling. Avoid clipping content behind fixed headers, footer or mobile safe areas.
- Aim for at least 44 CSS-pixel touch targets for primary controls, visible keyboard focus, descriptive labels, sensible tab order, Escape dismissal and restoration of focus for overlays.
- Use existing type scale, spacing and border radius where practical; consolidate differences into shared standards only after audit. Test contrast and readable text on actual themes, not screenshots alone.
- Provide loading, empty, no-results, error, disabled, permission-restricted and success states, as applicable. Never use color alone to communicate status.

## 5. Universal table contract

Enhance src/components/RichTable.tsx and its helpers before considering an alternative engine. Preserve stable table IDs, column keys, existing saved view schemas and export/audit permissions. Migrate compatible consumers incrementally; specialized financial or analytical tables may have justified extensions rather than forced replacement.

Required target capabilities, subject to data and permissions:
- Compact shared toolbar: search; per-column filters; multi-column sorting; columns; grouping; export; saved views; reset. On mobile, consolidate secondary actions into a single selection menu or bottom sheet.
- Typed comparison/filter operators and clear active-filter indicators. Preserve numeric precision, currency, dates, units and blanks. Display actual record data; do not invent values or modify accounting results.
- Column show/hide, reorder, resize and optional pinning; sticky header and appropriate totals; responsive widths without truncating essential data.
- Grouping, subtotals and formula columns remain supported where applicable; totals must clearly state scope (visible/filtered/all) and must not combine incompatible currencies or units.
- Optional record selection and bulk actions only when explicitly supported by the existing workflow and server authorization; confirm destructive actions and report partial failures. Do not interpret selecting all visible rows as selecting all backend records.
- Excel export must preserve existing export restrictions, audit events and correct visible/filter scope; CSV or other formats are future additions only when authorized.
- Saved personal table templates remain scoped to the authenticated user and organization. Maintain legacy compatibility and version migrations; do not silently overwrite or transfer a user's saved views.
- Evaluate bounded rendering, server pagination/filtering or virtualization for large datasets with representative benchmarks. Maintain accurate counts, grouping, sorting, exports and access scope when introducing these optimizations.
- Keep the existing row-click and detail actions, keyboard operability, stable IDs and error handling.

Baseline verified in the current source: global search, criteria filters, single-column sorting, show/hide/reorder, grouping up to four levels, aggregate values, formulas, Excel export, saved templates, sticky header and mobile tools. Multi-column sorting, resize/pin, selection, CSV and large-data behavior require gap verification before being labeled implemented.

## 6. Universal forms and controls

- Reuse shared Field, TextArea, SearchField, SelectField and Tabs from src/components/ui.tsx, shared primitives in src/admin/kit.tsx, and existing GlobalSelectEnhancer behavior for legacy selects.
- Preserve configured organization/site form and dropdown defaults, dependency ordering, allowed options, scope and validations. Never auto-adopt or overwrite a meaningful record value without the existing required confirmation.
- Prefer concise labels, units, required markers, field-level errors and a concise summary on submission; retain entered values on validation failure.
- Use accessible selection dialogs/drawers, search for large option lists, multi-select only where supported, and clearly distinguish disabled/unavailable options.
- Preserve server-side validation, audit logging, maker-checker, approval routing, test-mode markings and all existing business rules. A visual simplification must not bypass or simulate successful persistence.
- Use the existing dialog host and compatible drawer patterns; confirm irreversible actions and preserve unsaved input where appropriate.

## 7. Dashboards and statuses

- Reuse KPI cards, chart legends, time/scope selectors, numeric/unit formatting, empty states and drill-down patterns after shared components are audited.
- Keep dashboards compact with clear labels, period, scope and comparison basis. Drill down to the authoritative record list rather than replicate data logic.
- Business-specific status colors and thresholds remain configurable where already supported. Never change their semantics merely to conform to a design palette.
- Do not introduce unsupported KPI calculations or aggregate incompatible data in UI-only changes.

## 8. Configuration and security boundaries

- Prefer existing site, organization and personal settings. Introduce a new interface settings area only if a documented gap remains after review; never duplicate configuration or change precedence silently.
- Keep tenant isolation, role/module adoption, legal-entity scope, transaction handlers, workflow approvals, financial posting rules, audit logs and backend validation unchanged unless separately authorized.
- No live business data or credentials in design files, screenshots, prototypes, fixtures or test exports. Use fictional representative data.
- Shared component changes are reviewed for dependent modules, permission gates, exports, saved settings and accessibility. The visual interface never replaces backend authorization.

## 9. Development, release and change control

1. Review current source and existing component consumers; record verified facts separately from proposed enhancements.
2. Design against existing theme roles; Figma is optional. Save design decisions, component contracts and acceptance criteria in GitHub.
3. Reuse existing components; add shared primitives only where necessary. Keep changes scoped and backwards compatible.
4. Run applicable unit and regression tests, npm run check and npm run build; add targeted checks for new behavior. Validate representative mobile and desktop layouts under existing light/dark/custom themes, and test permission-restricted and failure states.
5. Pilot with Asset Management, Inventory, Finance and Maintenance; record screenshots or equivalent browser evidence where access is authorized.
6. Use the existing GitHub development and deployment workflow. Work on develop unless expressly authorized otherwise. Do not claim production/live deployment from a commit alone; verify build, deployment and live behavior separately.
7. Document deviations and migrations with acceptance results; expand to other modules only after pilot acceptance. Never remove functional behavior for aesthetic reasons.

Automated compliance checks are a planned deliverable, not an existing enforcement guarantee. Human review and this versioned constitution apply immediately as development guidance.

## 10. References and maintenance

- Action plan: [MEMS UI/UX action plan](mems-ui-ux-action-plan.md).
- Current theme sources: [site](../src/lib/site.ts), [branding](../src/lib/brandTheme.ts), [personal appearance](../src/lib/personalTheme.ts).
- Shared foundations: [RichTable](../src/components/RichTable.tsx), [UI](../src/components/ui.tsx), [admin kit](../src/admin/kit.tsx), [global selector](../src/components/GlobalSelectEnhancer.tsx), [dialogs](../src/components/dialogs.tsx).
- Navigation reference: [organization home](../src/org/OrgHomePage.tsx), [organization admin](../src/org/OrgShell.tsx), [asset lifecycle](../src/org/AssetLifecycleFoundation.tsx).

Revise this document through GitHub with an explicit explanation of changes and review of downstream impacts. Existing organization theme values may be changed only through their normal authorized configuration or a separately approved theme project.
