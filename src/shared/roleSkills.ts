/**
 * Core skills of a role: codes of the HR skills master (HRM, Skills master), nothing else. A profile keeps them in a
 * short form, `N026:1,2;M071:3` for HR_NSK_026_001, HR_NSK_026_002 and HR_MSK_071_003, because there are many.
 */
export interface SkillView { code: string; label: string; category: string; subcategory: string }
const KINDS: Record<string, string> = { N: 'HR_NSK_', M: 'HR_MSK_', S: 'HR_SK_' };
export const SKILL_CODE = /^HR_(NSK|MSK|SK)_(\d{3})_(\d{3})$/;
export const MAX_SKILLS = 250;
export function packSkills(codes: string[]): string {
    const by = new Map<string, Set<number>>();
    for (const c of codes) { const m = SKILL_CODE.exec(c); if (!m) throw new Error(`${c} is not a skill of the HR skills master.`); const k = `${m[1][0]}${m[2]}`; by.set(k, (by.get(k) ?? new Set()).add(Number(m[3]))); }
    return Array.from(by).sort(([a], [b]) => a.localeCompare(b)).map(([k, l]) => `${k}:${Array.from(l).sort((a, b) => a - b).join(',')}`).join(';');
}
export function unpackSkills(text: string | undefined): string[] {
    return (text ?? '').split(';').filter(Boolean).flatMap((g) => { const m = /^([NMS])(\d{3}):([\d,]+)$/.exec(g); if (!m) throw new Error('The core skills are not readable.'); return m[3].split(',').map((n) => `${KINDS[m[1]]}${m[2]}_${n.padStart(3, '0')}`); });
}
/** One line for each skill: its evaluation and its application are two entries of the master. */
export function skillGroups(l: SkillView[]): Array<{ category: string; subcategory: string; skills: Array<{ name: string; kinds: string[]; codes: string[] }> }> {
    const out = new Map<string, { category: string; subcategory: string; skills: Array<{ name: string; kinds: string[]; codes: string[] }> }>();
    for (const s of l) {
        const k = `${s.category}|${s.subcategory}`, g = out.get(k) ?? { category: s.category, subcategory: s.subcategory, skills: [] }; out.set(k, g);
        const [name, kind = ''] = s.label.split(' — '), had = g.skills.find((x) => x.name === name); if (had) { had.codes.push(s.code); if (kind) had.kinds.push(kind); } else g.skills.push({ name, kinds: kind ? [kind] : [], codes: [s.code] });
    }
    return Array.from(out.values()).sort((a, b) => a.category.localeCompare(b.category) || a.subcategory.localeCompare(b.subcategory));
}
export function grouped<T>(l: T[], key: (x: T) => string): Array<[string, T[]]> { const m = new Map<string, T[]>(); for (const x of l) { const k = key(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); } return Array.from(m); }
