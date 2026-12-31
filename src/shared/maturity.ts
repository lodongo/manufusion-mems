// Organization Maturity rules shared by the server and the screens.

/** Level 1 says that nothing is in place, so it is 0%. Level 5 is 100%. */
export const percentOf = (score: number) => Math.min(100, Math.max(0, (score - 1) * 25));
/** A critical criterion below this level keeps the next stage closed. */
export const CRITICAL_LEVEL = 3;

export type RunStatus = 'created' | 'active' | 'under_review' | 'archived';
export const RUN_STATUS: Record<RunStatus, string> = { created: 'Created', active: 'Active', under_review: 'Under review', archived: 'Archived' };

export const SOURCES = {
    new: ['New', 'Starts blank.'],
    last: ['From the last assessment', 'Copies the final archived answers.'],
    current: ['From the current assessment', 'Copies the answers given so far.'],
    review: ['From the last review', 'Copies the answers with the levels that the moderator changed.'],
} as const;
export type Source = keyof typeof SOURCES;

export interface SectionType { code: string; name: string }
/** Usual section types. The organization coordinator can add, rename and remove them. */
export const SECTION_TYPES: SectionType[] = [
    ['MFG', 'Manufacturing'], ['MNT', 'Maintenance and engineering'], ['QLT', 'Quality'], ['PRC', 'Procurement'], ['WHS', 'Warehousing and stores'], ['LOG', 'Logistics and transport'], ['PLN', 'Planning'], ['HSE', 'Safety, health and environment'],
    ['UTL', 'Utilities'], ['LAB', 'Laboratory'], ['PRJ', 'Projects'], ['SAL', 'Sales and customer service'], ['HRM', 'Human resources'], ['FIN', 'Finance'], ['ICT', 'Information technology'], ['ADM', 'Administration'],
].map(([code, name]) => ({ code, name }));
export const TYPE_CODE = /^[A-Z0-9_]{2,20}$/;
