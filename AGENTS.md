# MEMS repository development guidance

For every change to the user interface, read [MEMS Universal Interface and Design Constitution](docs/mems-universal-interface-design-constitution.md). Track the phased work in [MEMS UI/UX action plan](docs/mems-ui-ux-action-plan.md).

- Preserve existing site/organization theme presets, branding and personal appearance; use existing theme roles in new shared UI. Figma is optional and never a runtime dependency.
- Reuse existing shared UI components, including RichTable and shared form controls, before creating alternatives. Keep mobile-first layouts, compact submodule selection menus, and consistent Lucide icons.
- Preserve existing record identity, deep links, saved views, permissions, scope, workflow, audit, financial and backend validation behavior. Do not change business logic or data as a side effect of UI work.
- Validate affected screens and dependent modules using relevant tests, type checks, builds, theme and responsive checks; distinguish source changes, CI and live deployment verification.
- For the UI/UX standardization project, use develop and the existing GitHub deployment workflow. Do not assume authorization to change other branches or live records.

Follow the constitution's documented review and exception process. Existing deviations should be recorded for incremental migration, not repaired indiscriminately.
