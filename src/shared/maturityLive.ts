// The live board of Organization Maturity: what an entry says, in words. Shared by the server and the screens.

export const LIVE_HOURS = 24;
export type LiveWho = 'owner' | 'team' | 'assessor' | 'moderator' | 'champion' | 'site' | 'sponsor' | 'coordinator' | 'adviser' | 'colleague' | 'mems';
export type LiveKind = 'level' | 'proof' | 'plan' | 'done' | 'idea' | 'started' | 'submitted' | 'reviewed' | 'returned' | 'closed' | 'joined' | 'asked' | 'advice' | 'signin';
/** t time, s cost center, p program, k kind, c criterion, f and o level before and after */
export interface LiveEvent { t: string; who: LiveWho; name?: string; s: string; p: string; k: LiveKind; c?: string; title?: string; theme?: string; stage?: string; f?: number | null; o?: number | null; run?: string; late?: boolean; score?: number | null; before?: number | null; verdict?: string; /** Everywhere a person who signed in has a duty. */ at?: Array<{ s: string; p: string }>; whole?: boolean }
export const WHO: Record<LiveWho, string> = { owner: 'Program owner', team: 'Team of the owner', assessor: 'Assessor', moderator: 'Moderator', champion: 'Champion', site: 'Site coordinator', sponsor: 'Program sponsor', coordinator: 'Organization coordinator', adviser: 'Adviser', colleague: 'A colleague', mems: 'MEMS' };
/** What happened, without who and where. */
export function saidOf(e: LiveEvent): string {
    const pct = (n: number | null | undefined) => (typeof n === 'number' ? `${n.toFixed(1)}/5, ${Math.round((n - 1) * 25)}%` : '');
    switch (e.k) {
        case 'level': return typeof e.o !== 'number' ? 'Cleared a level' : typeof e.f !== 'number' ? `Gave level ${e.o}` : e.o > e.f ? `Raised level ${e.f} to ${e.o}` : e.o < e.f ? `Lowered level ${e.f} to ${e.o}` : `Kept level ${e.o}`;
        case 'proof': return 'Added proof'; case 'plan': return 'Planned the next level'; case 'done': return 'Closed an action'; case 'idea': return 'Suggested an improvement';
        case 'started': return 'Assessment started'; case 'submitted': return e.late ? 'Answers locked at the due time' : 'Answers submitted'; case 'reviewed': return `Scores submitted${pct(e.score) && `: ${pct(e.score)}`}`; case 'returned': return 'Returned for changes';
        case 'closed': return `Assessment closed${pct(e.score) && `: ${pct(e.score)}`}`; case 'joined': return 'Joined the team'; case 'asked': return 'Asked for advice'; case 'advice': return e.verdict === 'approve' ? 'Advice: approves' : e.verdict === 'disapprove' ? 'Advice: disapproves' : 'Gave advice'; case 'signin': return 'Signed in';
    }
}
/** 100 good, 0 bad, 50 in between, null neutral. */
export const toneOf = (e: LiveEvent): number | null => (e.k === 'level' ? (typeof e.o !== 'number' || typeof e.f !== 'number' || e.o === e.f ? null : e.o > e.f ? 100 : 0) : e.k === 'proof' || e.k === 'done' ? 100 : e.k === 'plan' || e.k === 'returned' ? 50 : e.k === 'submitted' && e.late ? 0 : e.k === 'advice' ? (e.verdict === 'approve' ? 100 : e.verdict === 'disapprove' ? 0 : null) : e.k === 'closed' && typeof e.score === 'number' && typeof e.before === 'number' && e.score !== e.before ? (e.score > e.before ? 100 : 0) : null);
/** Does an entry belong to these places and this program? A sign-in belongs to every place where the person has a duty. */
export function belongs(e: LiveEvent, sections: Set<string>, code = ''): boolean { return e.k === 'signin' ? (e.at ?? []).some((a) => sections.has(a.s) && (!code || !a.p || a.p === code)) : sections.has(e.s) && (!code || e.p === code); }

// ----- How a person watches it -----

export interface LivePrefs { /** One program, or empty to go through all of them. */ code: string; seconds: number; /** Opens in full screen with the dashboard. */ auto: boolean }
export const LIVE_SECONDS = [8, 15, 30, 60], LIVE: LivePrefs = { code: '', seconds: 15, auto: true };
export function readLive(v: unknown): LivePrefs { const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>; return { code: typeof x.code === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(x.code) ? x.code : '', seconds: LIVE_SECONDS.includes(Number(x.seconds)) ? Number(x.seconds) : LIVE.seconds, auto: x.auto !== false }; }
