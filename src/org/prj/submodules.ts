// Project Management (PRJ) submodules in the side menu. Pure: no screen imports, so menus load without the module.
export const PRJ_SUBMODULES = [
    { path: 'prj_projects', label: 'Projects', hint: 'Register, charter, WBS and sub-projects, schedule, tenders, contracts, HSE, quality, legal, close-out', permission: 'PRJ.view' },
    { path: 'prj_performance', label: 'Performance', hint: 'Project manager and contractor scorecards across projects', permission: 'PRJ.performance.view' },
    { path: 'prj_setup', label: 'Setup', hint: 'Scorecard weights', permission: 'PRJ.setup' },
] as const;
export const isPrjPath = (path: string) => PRJ_SUBMODULES.some((s) => s.path === path);
