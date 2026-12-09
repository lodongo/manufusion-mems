/** Internal labour of a closed work order: actual hours × approved costing rate per executed task. */
export type LabourLine = { taskId: string; hours: number; rate: number; amount: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function labourSettlementLines(tasks: Array<Record<string, unknown>>, executions: Record<string, unknown>, source = '') {
    const lines: LabourLine[] = [], missingRate: string[] = [];
    for (const t of tasks) {
        const id = String(t.id ?? ''), e = obj(executions[id]), status = String(e.status ?? '');
        // Skipped PM tasks carry no labour; every other finished task is valued from its feedback hours.
        if (source === 'preventive_maintenance' && status === 'not_executed') continue;
        if (!['completed', 'partial'].includes(status)) continue;
        const hours = Number(obj(e.feedback).actualHours), rate = Number(t.rate);
        if (!(hours > 0)) continue;
        if (!(rate > 0)) { missingRate.push(id); continue; }
        lines.push({ taskId: id, hours: round2(hours), rate, amount: round2(hours * rate) });
    }
    return { lines, missingRate, hours: round2(lines.reduce((n, l) => n + l.hours, 0)), amount: round2(lines.reduce((n, l) => n + l.amount, 0)) };
}
