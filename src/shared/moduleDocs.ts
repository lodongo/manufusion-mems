// Documentation of a module inside MEMS: articles for each kind of reader, with links, live examples and a log of changes.
export type Audience = 'org_user' | 'org_admin' | 'module_admin' | 'mems_user';
export const AUDIENCES: Record<Audience, string> = { org_user: 'Organization user', org_admin: 'Organization admin', module_admin: 'Module admin', mems_user: 'MEMS team' };
export type Demo = 'levels' | 'track' | 'colors';
export type Block = { p: string } | { h: string } | { steps: string[] } | { list: string[] } | { table: { head: string[]; rows: string[][] } } | { demo: Demo };
export const GROUPS = { start: 'Start here', howto: 'How to', roles: 'Who does what', logic: 'How it works', reference: 'Reference' } as const;
export type Group = keyof typeof GROUPS;
export interface Article { id: string; group: Group; title: string; summary: string; for: Audience[]; body: Block[]; links?: Array<{ label: string; path: string }>; /** Server steps it explains; a test keeps the list complete. */ covers?: string[] }
export interface Release { version: string; date: string; title: string; changes: string[]; articles: string[] }
export interface ModuleGuide { module: string; name: string; permission: string; articles: Article[]; releases: Release[] }
export const plain = (a: Article) => [a.title, a.summary, ...a.body.map((b) => ('p' in b ? b.p : 'h' in b ? b.h : 'steps' in b ? b.steps.join(' ') : 'list' in b ? b.list.join(' ') : 'table' in b ? b.table.rows.flat().join(' ') : ''))].join(' ');
