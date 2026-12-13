import { useEffect, useState } from 'react';

function currentRoute(): string {
    return window.location.hash.replace(/^#\/?/, '');
}

export function useHashRoute(): string {
    const [route, setRoute] = useState(currentRoute);
    useEffect(() => {
        const onChange = () => setRoute(currentRoute());
        window.addEventListener('hashchange', onChange);
        return () => window.removeEventListener('hashchange', onChange);
    }, []);
    return route;
}

/** Keep operational workspaces inside organization home for non-admin users. */
export function workspaceNavigate(path: string) {
    const inHome = currentRoute().startsWith('organization_home/');
    if (inHome && /^organization_admin\/(work_requests|work_assessments|work_orders|mnt_dashboard|mnt_workforce|mnt_setup|mnt_preventive_maintenance|maintenance_windows|assets|asset_approvals)(\/|$)/.test(path)) {
        navigate(path.replace(/^organization_admin\//, 'organization_home/'));
    } else navigate(path);
}

export function navigate(path: string) {
    if (path) {
        // Maintenance belongs to Operations, including old bookmarks and internal links.
        path=path.replace(/^organization_admin\/(mnt|mnt_dashboard|mnt_workforce|mnt_setup|mnt_work_groups|mnt_workflows|mnt_budgets|mnt_preventive_maintenance|mnt_task_validation|maintenance_windows|work_requests|work_assessments|work_orders)(?=\/|$)/,'organization_home/$1');
        path=path.replace(/^organization_home\/mnt_work_groups(?=\/|$)/,'organization_home/mnt_setup/work_groups').replace(/^organization_home\/mnt_workflows(?=\/|$)/,'organization_home/mnt_setup/workflows');
        if (currentRoute() !== path) window.location.hash = path;
        return;
    }
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
}
