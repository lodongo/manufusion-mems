// How close an organization is to a published standard. MEMS keeps only the number of a standard and of its clauses, and its
// own words. The result is an internal self-assessment. It is never a certification, and never a statement of the publisher.

export type StandardKind = 'management_system' | 'guidance' | 'industry' | 'sector';
export const STANDARD_KINDS: Record<StandardKind, string> = { management_system: 'Management system', guidance: 'Guidance', industry: 'Industry body', sector: 'Sector' };
export interface Standard { code: string; /** Full reference with its edition, such as ISO 9001:2026. */ name: string; publisher: string; kind: StandardKind; /** In the words of MEMS. */ topic: string; url: string; /** Main clause numbers that hold requirements. None for guidance. */ clauses: string[]; /** Industries it is for; none means all. */ industries?: string[]; /** Day on which a person checked the edition. */ checkedOn: string }
export interface Reference { standard: string; clause: string; note: string }
export const DISCLAIMER = 'Internal self-assessment with MEMS criteria. It is not a certification or an audit, and it is not endorsed by the publisher of the standard.';
/** What a level says about a requirement: 1 not met, 2 partly, 3 mostly, 4 and 5 met, because it is then also checked. */
export const metBy = (level: number) => Math.min(100, Math.max(0, Math.round(((level - 1) / 3) * 100)));
export interface Readiness { code: string; name: string; kind: StandardKind; topic: string; url: string; /** Share of everything the standard asks for. What was not assessed counts as not met. */ ready: number | null; /** Share of what was assessed. */ met: number | null; /** Clauses, or criteria for guidance, with a result, and all of them. */ assessed: number; total: number }
const main = (clause: string) => clause.split('.')[0];
export function readinessOf(standards: Standard[], criteria: Array<{ code: string; references: Reference[] }>, level: (criterion: string) => number | null): Array<Readiness & { weak: string[] }> {
    return standards.flatMap((s) => {
        const mine = criteria.flatMap((c) => c.references.filter((r) => r.standard === s.code).map((r) => ({ clause: main(r.clause), level: level(c.code) }))); if (!mine.length) return [];
        const units = s.clauses.length ? s.clauses.map((k) => mine.filter((m) => m.clause === k).map((m) => m.level)) : mine.map((m) => [m.level]);
        const got = units.map((l) => { const n = l.filter((x): x is number => x !== null).map(metBy); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; }), done = got.filter((n): n is number => n !== null), sum = done.reduce((a, b) => a + b, 0);
        return [{ code: s.code, name: s.name, kind: s.kind, topic: s.topic, url: s.url, ready: done.length ? Math.round(sum / units.length) : null, met: done.length ? Math.round(sum / done.length) : null, assessed: done.length, total: units.length, weak: s.clauses.filter((_, i) => got[i] === null || got[i]! < 67) }];
    });
}
