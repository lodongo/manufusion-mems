// Project Management (PRJ) submodules in the side menu. Pure: no screen imports, so menus load without the module.
export const PRJ_SUBMODULES = [
    { path: 'prj_ideas', label: 'Ideas', hint: 'Raise an idea; review, business case and approval up to the active project', permission: 'PRJ.idea' },
    { path: 'prj_requests', label: 'Requests', hint: 'Every request of projects: where it stands, whose turn it is, approve, return or reject', permission: 'PRJ.idea' },
    { path: 'prj_approvals', label: 'Approvals', hint: 'Every project approval that waits for you: decide here, and see what you decided', permission: 'WF.mine' },
    { path: 'prj_budget', label: 'Budget', hint: 'The yearly project budget by level, the budget of each project, requests and the finance dashboard', permission: 'PRJ.idea' },
    { path: 'prj_prices', label: 'Budgetary prices', hint: 'Price ideas from suppliers for the scope of a business case', permission: 'PRJ.idea' },
    { path: 'prj_dashboard', label: 'Portfolio dashboard', hint: 'All projects: health, budgets, overdue work, milestones, workload, risks and priorities', permission: 'PRJ.view' },
    { path: 'prj_projects', label: 'Projects', hint: 'Active projects: requests for proposal, dashboards, KPIs, schedule, tenders, contracts, HSE, quality, legal, trackers, close-out', permission: 'PRJ.view' },
    { path: 'prj_performance', label: 'Performance', hint: 'Project manager and contractor scorecards across projects', permission: 'PRJ.performance.view' },
    { path: 'prj_setup', label: 'Setup', hint: 'Sizes, committee, people, lists of needs and scope lines, quotes, rates, budget year and scorecards', permission: 'PRJ.setup' },
] as const;
export const isPrjPath = (path: string) => PRJ_SUBMODULES.some((s) => s.path === path);
