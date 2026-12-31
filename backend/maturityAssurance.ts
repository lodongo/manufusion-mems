// Assurance reviews: when an assessment closes, a sample is drawn, and an independent reviewer scores some of its criteria
// again without seeing the levels. That shows whether assessors score alike. It never changes a result.
//   maturity_assurance/{assessment}   open > done, with the levels of the reviewer and how far they are from the assessor
import { randomInt } from 'node:crypto';
import { getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import type { MaturityProgram, MaturityResult } from './maturityCore';
import { addDays } from '../src/shared/maturityPlan';

export const ASSURANCE_DAYS = 14, ASSURANCE_CRITERIA = 8;
export const assurancePath = (orgId: string) => `organizations/${orgId}/maturity_assurance`;
const strings = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
/** The level that the assessor gave, before a moderator changed it. */
export const assessorLevel = (r: MaturityResult | undefined): number | null => { const from = (r as unknown as { moderatedFrom?: unknown } | undefined)?.moderatedFrom; return typeof from === 'number' ? from : r?.status === 'assessed' && typeof r.score === 'number' ? r.score : null; };
/** Themes take turns, so that a small sample still looks at the whole program. */
export function pick(program: MaturityProgram, results: MaturityResult[], most = ASSURANCE_CRITERIA, random: (n: number) => number = randomInt): string[] {
    const rated = new Set(results.filter((r) => assessorLevel(r) !== null).map((r) => r.criterionCode)), piles = program.themes.map((t) => program.criteria.filter((c) => c.themeCode === t.code && rated.has(c.code)).map((c) => c.code)).filter((l) => l.length), out: string[] = [];
    while (out.length < most && piles.some((l) => l.length)) for (const l of piles) if (l.length && out.length < most) out.push(...l.splice(random(l.length), 1)); return out;
}
export async function sampleForAssurance(orgId: string, run: Doc, section: Doc, results: MaturityResult[], program: MaturityProgram, today: string, random: (n: number) => number = randomInt): Promise<string> {
    const settings = await getDoc(`organizations/${orgId}/maturity_settings/main`), reviewers = strings(settings?.data.assurers), share = Number(settings?.data.assuranceShare) || 20; if (!reviewers.length) return '';
    const assessor = str(run.data.submittedBy) || str(run.data.scoredBy), never = [...new Set([...strings(run.data.contributors), assessor, str(run.data.reviewedBy), str(run.data.archivedBy), ...Object.values(isObj(run.data.teams) ? run.data.teams : {}).flatMap((t) => (isObj(t) ? [...strings(t.keys), ...strings(t.backups)] : []))].filter(Boolean))];
    if (!assessor || !reviewers.some((u) => !never.includes(u))) return '';
    // An assessor whose work nobody looked at for three months is always drawn.
    const since = addDays(today, -90), seen = (await listDocs(assurancePath(orgId))).some((d) => d.data.assessor === assessor && str(d.data.createdAt).slice(0, 10) >= since); if (seen && random(100) >= share) return '';
    const criteria = pick(program, results, ASSURANCE_CRITERIA, random); if (!criteria.length) return '';
    await writeDoc(`${assurancePath(orgId)}/${run.id}`, { runId: run.id, siteId: run.data.siteId, siteName: run.data.siteName, sectionId: section.id, sectionName: section.data.name, programCode: run.data.programCode, programName: run.data.programName, assessor, never, criteria, status: 'open', dueDate: addDays(today, ASSURANCE_DAYS), createdAt: nowIso() }, { exists: false });
    return run.id;
}
/** How far the reviewer is from the assessor: same levels, the average distance, and its direction. */
export function compare(codes: string[], results: MaturityResult[], levels: Record<string, number>) {
    const by = new Map(results.map((r) => [r.criterionCode, r])), rows = codes.flatMap((code) => { const was = assessorLevel(by.get(code)), now = levels[code]; return was === null || typeof now !== 'number' ? [] : [{ code, was, now, by: now - was }]; });
    const mean = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 100) / 100 : 0); return { rows, total: rows.length, same: rows.filter((r) => !r.by).length, gap: mean(rows.map((r) => Math.abs(r.by))), bias: mean(rows.map((r) => r.by)) };
}
