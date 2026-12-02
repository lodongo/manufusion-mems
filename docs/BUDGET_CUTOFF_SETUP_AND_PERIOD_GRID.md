# Budget set-up cutoff and period budget grid

Finance › Budgeting & Financial Planning.

## Actuals / RE cutoff (Budget setup)

- The cutoff is now a **budget set-up parameter per target financial year and legal entity**, not a per-GL worksheet choice.
- **Rolling** (default when nothing is saved): actuals run through the last reference-year period in an unbroken run of `closed`/`locked` periods, so the cutoff moves forward as periods close.
- **Fixed**: a named reference period, or `0` (RE for every period). A fixed cutoff later than the last closed period is allowed, and the UI flags those actuals as provisional.
- Stored at `organizations/{org}/budget_cycle_setup/{leId}_{fy}`, with an immutable history in `budget_cycle_setup_versions/{leId}_{fy}_{version}`. Saving needs `FIN.setup.manage` at the legal entity, a reason (≥10 characters) and the expected version (optimistic concurrency).
- Routes: `POST /api/org/fin/budget-setup/get` (`FIN.view`) and `POST /api/org/fin/budget-setup/save` (`FIN.setup.manage`).
- The budget-draft `save` route ignores any client cutoff and applies the resolved set-up cutoff. Saved worksheets keep their stored values until they are saved again. The worksheet shows the configured cutoff read-only and warns when its saved cutoff differs.
- This is a planning parameter only. It does not close periods, post, or grant spending authority. There is no maker-checker on it, which is consistent with draft worksheets. The approved budget policy (maker-checker) is unchanged.

## Period budget grid (Budget preparation)

- After a cost center and target year are selected, one grid shows every GL in the cost center's planning catalogue. Rows are category › sub-category › family › GL, using the GL master class / category / group. Each level collapses on its own, and there is a "show down to" control.
- Each target period has two sub-columns:
  - **Suggested**: the reference-year posted actual (`fin_bal`) for periods up to the cutoff. Otherwise it is the GL worksheet's documented RE/manual estimate. Blank means nothing is estimated yet.
  - **Budget**: editable on GL rows only.
- The grid shows FY totals across each row (suggested, budget and variance) and subtotals for each family, sub-category, category and the whole grid. Amounts are shown in the entity's functional currency.
- Saving from the grid saves that GL worksheet with the new phasing `amounts`. The entered period amounts become the allocations exactly, and blanks count as zero. Drivers, adjustments and RE estimates in the worksheet are kept. The calculated ceiling remains a reference figure.
- **Budget by period or by GL account** (toggle, remembered per browser): by period, each period's budget is typed. By GL account, one annual budget per GL is typed and spread over the periods in the shape of the suggested figures (or evenly), exactly to the minor unit (`weightedBudgetPhasing`); the spread is saved as period amounts.
- The grid is its own scroll region (both directions, touch included); the header rows, GL column and total row are frozen (sticky cells). Browser acceptance (`tests/browser/budget-grid-acceptance.mjs`, fictional data) checks scrolling, touch swipes, frozen panes, no page overflow and exact spreading at 360/390/1280 px in light and dark themes.
- Selectable cost centers are limited to those within the person's budget responsibility: the owner or a scoped `FIN.setup.manage`. A super user, including in test mode, gets this through `permAt`. Viewers with only `FIN.view` are no longer offered cost centers in preparation.
- Grid data is an additive mode of the existing `budget-draft/accounts` route (`grid: true`). It uses one `fin_bal` query and one `budget_gl_drafts` query per cost center.

## Design exception (constitution §1, §5)

- **Scope:** `src/org/BudgetGrid.tsx` only.
- **Rationale:** RichTable does not support two-level period column headers, editable cells per period, or hierarchical subtotals with a sticky first column. The constitution allows justified extensions for specialized financial tables.
- **Constraints kept:**
  - theme roles only: page, panel, line, ink, soft, muted, brand, onbrand, danger;
  - Lucide icons;
  - labelled inputs, with ≥36 px row controls and 44 px primary actions;
  - horizontal scroll inside the table region only;
  - sticky header, first column and totals row;
  - text labels for status, not colour alone.
- **Owner:** Finance module. **Review:** when RichTable grouping and formulas support editable column groups, migrate or retire this grid.
- **Not yet available:** export to Excel and saved views for this grid.
