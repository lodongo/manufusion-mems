// The team of a program owner, what the team proposes, and advice from others. Shared by the server and the screens.
// A proposal never counts by itself: the owner confirms it, changes it or sends it back.

import { LIVE, readLive, type LivePrefs } from './maturityLive';

type Row = Record<string, any>;
export const TEAM_MAX = 6;
export type MemberStatus = 'asked' | 'accepted' | 'declined' | 'ended' | 'moved';
export interface Member { id: string; uid: string; sectionId: string; siteId: string; programCode: string; programName: string; sectionName: string; siteName: string; status: MemberStatus; by: string; at: string; /** Themes this person looks after. None means all. */ themes: string[]; duty: string; reason?: string; answeredAt?: string; endedAt?: string; endedBy?: string }
/** After the due time, the owner has this long to confirm what the team proposed before. */
export const GRACE_HOURS = 24;
/** Until when only the team's work can still be confirmed. Empty when the answers are open or locked. */
export const graceOf = (run: Row): string => (run.status === 'active' && !run.lockedAt ? String(run.graceUntil ?? '') : '');
/** A person moved when none of the places from the day of joining is left. */
export const hasMoved = (home: string[], now: string[]): boolean => home.length > 0 && !home.some((h) => now.includes(h));
/** The files that a proposal adds. The owner opens them before everything is confirmed at once. */
export const newFiles = (r: Row | undefined): Array<{ id: string; name: string }> => { const p = waitingOf(r), had = new Set((r?.attachments ?? []).map((a: Row) => a.id)); return p ? p.attachments.filter((a) => !had.has(a.id)) : []; };
export const memberId = (sectionId: string, code: string, uid: string) => `${sectionId}__${code}__${uid}`;
/** What waits for the owner on one criterion. */
export interface Proposal { state: 'waiting' | 'returned'; status: string; score: number | null; naReason: string; reason: string; attachments: Array<{ id: string; name: string }>; links: Array<{ type: string; id: string }>; checks: string[]; notes: Array<{ id: string; text: string; by: string; at: string }>; what: string[]; by: string[]; at: string; answer?: string }
export const waitingOf = (r: Row | undefined): Proposal | null => (r?.pending?.state === 'waiting' ? (r.pending as Proposal) : null);
/** The level that a criterion would have with the proposal. Undefined when the proposal says nothing about the level. */
export const projected = (r: Row | undefined): number | null | undefined => { const p = waitingOf(r); return p && p.what.includes('level') && p.status !== 'projected' ? (p.status === 'na' ? null : p.score) : undefined; };

export type Verdict = 'approve' | 'disapprove' | 'comment';
export const VERDICTS: Record<Verdict, string> = { approve: 'Approves', disapprove: 'Disapproves', comment: 'Comments' };
export interface ConsultMessage { id: string; by: string; at: string; verdict: Verdict | ''; text: string; attachments: Array<{ id: string; name: string }> }
export interface Consult { id: string; runId: string; sectionId: string; siteId: string; programCode: string; programName: string; sectionName: string; siteName: string; criterionCode: string; criterionTitle: string; by: string; to: string; as: string; status: 'open' | 'answered' | 'closed'; dueDate: string; at: string; messages: ConsultMessage[]; outcome?: 'action' | 'closed' | 'ended'; reason?: string; actionId?: string; closedAt?: string; closedBy?: string }
/** The last word of the person who was asked. */
export const verdictOf = (c: Pick<Consult, 'messages' | 'to'>): Verdict | '' => [...c.messages].reverse().find((m) => m.by === c.to)?.verdict ?? '';
/** The owner may go on against advice, but then says why. */
export const needsReason = (c: Pick<Consult, 'messages' | 'to'>) => verdictOf(c) === 'disapprove';

// ----- How a person likes to work in an assessment -----

export interface Prefs { view: 'standard' | 'single'; full: boolean; hand: 'left' | 'right'; big: boolean; auto: boolean; by: 'program' | 'center'; live: LivePrefs }
export const PREFS: Prefs = { view: 'standard', full: true, hand: 'right', big: false, auto: false, by: 'program', live: LIVE };
export function readPrefs(v: unknown): Prefs { const x = (v && typeof v === 'object' ? v : {}) as Row; return { view: x.view === 'single' ? 'single' : 'standard', full: x.full !== false, hand: x.hand === 'left' ? 'left' : 'right', big: x.big === true, auto: x.auto === true, by: x.by === 'center' ? 'center' : 'program', live: readLive(x.live) }; }
