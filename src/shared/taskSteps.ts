/**
 * Task steps (subtasks) and their personal completion checks. Shared by the server rules, the execution screen and
 * the window Gantt so every surface counts the same steps the same way.
 */
export type StepCheck = { index: number; title: string; done: true; minutes: number; at: string; by: string; name: string };

export const MAX_STEPS = 60;

/** The ordered steps of a task: its subtasks, or (legacy tasks) one step per line of the description. */
export function taskSteps(task: { subtasks?: unknown; description?: unknown } | null | undefined): string[] {
    if (!task) return [];
    const name = (x: unknown) => typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as { name?: unknown }).name === 'string' ? (x as { name: string }).name : '';
    const list = Array.isArray(task.subtasks)
        ? task.subtasks.map(name)
        : typeof task.description === 'string' ? task.description.split(/\r?\n/) : [];
    return list.map((s) => s.trim()).filter(Boolean).slice(0, MAX_STEPS);
}

/** Valid checks only: a check counts when it is done and still names the same step text. */
export function stepChecks(steps: readonly string[], raw: unknown): Record<number, StepCheck> {
    const out: Record<number, StepCheck> = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const i = Number(k), c = v as Partial<StepCheck> | null;
        if (!Number.isInteger(i) || i < 0 || i >= steps.length || !c || c.done !== true || c.title !== steps[i]) continue;
        out[i] = { index: i, title: steps[i], done: true, minutes: Number(c.minutes) || 0, at: String(c.at || ''), by: String(c.by || ''), name: String(c.name || '') };
    }
    return out;
}

export function stepProgress(steps: readonly string[], raw: unknown) {
    const checks = stepChecks(steps, raw), done = Object.keys(checks).length;
    const open = steps.map((_, i) => i).filter((i) => !checks[i]);
    return { total: steps.length, done, open, minutes: Object.values(checks).reduce((n, c) => n + c.minutes, 0), checks };
}

/** Suggested time taken for a step: minutes since my last step check, or since the task started. */
export function suggestStepMinutes(startedAt: string, checks: Record<number, StepCheck>, me: string, now = Date.now()): number {
    const mine = Object.values(checks).filter((c) => c.by === me).map((c) => Date.parse(c.at)).filter(Number.isFinite);
    const from = mine.length ? Math.max(...mine) : Date.parse(startedAt);
    if (!Number.isFinite(from)) return 1;
    return Math.min(1440, Math.max(1, Math.round((now - from) / 60000)));
}

/** Most minutes a step may claim: the time elapsed since the task started (at least one). */
export const maxStepMinutes = (startedAt: string, now = Date.now()) => {
    const t = Date.parse(startedAt);
    return Number.isFinite(t) ? Math.min(1440, Math.max(1, Math.floor((now - t) / 60000) + 1)) : 1440;
};
