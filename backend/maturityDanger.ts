// A vital point of safety that an assessor puts below level 3 is a danger to life, and one of Environment is serious pollution. It becomes an urgent action, due the next
// day, one for each theme, in the same step as the submission. The program owner gets it, and the sponsor is told at once.
import { getDoc, isObj, listDocs, nowIso, randomId, str, type Doc } from './core';
import { CRITICAL_LEVEL } from '../src/shared/maturity';
import { DANGER_PROGRAMS, dangerName } from '../src/shared/maturityStages';
import { addDays } from '../src/shared/maturityPlan';
import type { MaturityProgram } from './maturityCore';

type Row = Record<string, any>;
export interface Danger { themeCode: string; theme: string; points: Array<{ code: string; title: string; level: number }> }
/** Only levels that somebody gave count, also a level 2 that was submitted without proof. A criterion without an answer is a gap of the assessment, not a danger that was seen. */
export function dangersOf(program: Pick<MaturityProgram, 'code' | 'themes' | 'criteria'>, answers: readonly unknown[]): Danger[] {
    if (!DANGER_PROGRAMS.has(program.code)) return [];
    const by = new Map(answers.filter(isObj).map((a) => [str((a as Row).criterionCode), a as Row]));
    return program.themes.flatMap((t) => {
        const points = program.criteria.filter((c) => c.critical && c.themeCode === t.code).flatMap((c) => { const a = by.get(c.code); return a && a.status === 'assessed' && (a.ungiven !== true || a.projection === 2) && a.copied !== true && typeof a.score === 'number' && a.score < CRITICAL_LEVEL ? [{ code: c.code, title: c.title, level: a.ungiven === true ? 2 : a.score }] : []; }).sort((a, b) => a.level - b.level);
        return points.length ? [{ themeCode: t.code, theme: t.name, points }] : [];
    });
}
export const dangerTitle = (d: Danger, program = 'MAT-PRG-OHS') => `${dangerName(program)}: ${d.theme}, ${d.points.length} ${d.points.length === 1 ? 'point' : 'points'} below level ${CRITICAL_LEVEL}. First: ${d.points[0].title}`.slice(0, 240);

/** The writes that go into the same commit as the submission or the review. An open urgent action of the same theme is brought up to date instead of doubled. */
export async function dangerWrites(o: { orgId: string; run: Doc; program: MaturityProgram; answers: readonly unknown[]; owner: string; by: string; today: string }): Promise<{ writes: Array<{ path: string; data: Row; precondition: Row }>; count: number }> {
    const list = dangersOf(o.program, o.answers); if (!list.length) return { writes: [], count: 0 };
    const at = `organizations/${o.orgId}/maturity_actions`, now = nowIso(), run = o.run.data, open = (await listDocs(at)).filter((d) => d.data.danger === true && d.data.status !== 'closed' && d.data.sectionId === run.sectionId && d.data.programCode === run.programCode);
    return {
        count: list.length,
        writes: await Promise.all(list.map(async (d) => {
            const old = open.find((x) => x.data.themeCode === d.themeCode), same = { title: dangerTitle(d, o.program.code), criteria: d.points.map((p) => p.code), criterionCode: d.points[0].code, criterionTitle: d.points[0].title, runId: o.run.id };
            if (old) { const fresh = (await getDoc(`${at}/${old.id}`)) ?? old; return { path: `${at}/${old.id}`, data: { ...fresh.data, ...same }, precondition: { updateTime: fresh.updateTime } }; }
            return { path: `${at}/${randomId()}`, data: { siteId: run.siteId, sectionId: run.sectionId, programCode: run.programCode, programName: run.programName, ...same, themeCode: d.themeCode, danger: true, owner: o.owner, startDate: o.today, dueDate: addDays(o.today, 1), status: 'open', createdBy: o.by, createdAt: now }, precondition: { exists: false } };
        })),
    };
}
