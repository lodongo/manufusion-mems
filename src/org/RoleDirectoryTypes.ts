import type { StdRole } from '../shared/roleCatalog';
import type { ProfileView } from '../shared/roleProfile';
import type { Place } from './RolePicker';

/** One adopted universal role, its organization-specific profile and the job roles that use it. */
export type DirectoryRow = StdRole & Place & { jobRoles: string[]; /** Core skills by category, in words. */ skillNames: string; profile: ProfileView | null };
export interface DirectoryPage {
    rows: DirectoryRow[];
    total: number;
    next: number | null;
    version: number;
    masterVersion: number;
    positionVersion: string;
    organization: string;
}
