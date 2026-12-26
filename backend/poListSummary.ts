import { isObj, str, type Doc } from './core';
import { pricesEnd, pricesExpired } from '../src/shared/purchaseTiming';

type Obj = Record<string, unknown>;
const object = (v: unknown): Obj => isObj(v) ? v : {};
const rows = (v: unknown): Obj[] => Array.isArray(v) ? v.filter(isObj) : [];
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].join(', ');
export function indexPoTasks(tasks: Doc[]) {
    const out = new Map<string, Doc[]>();
    for (const task of tasks) if (str(task.data.adapter) === 'prc.order' && str(task.data.status) === 'open') {
        const id = str(task.data.refId); out.set(id, [...(out.get(id) ?? []), task]);
    }
    return out;
}

/** Shared display fields. Validation is never reported as passed if absent, stale or failed. */
export function poListSummary(d: Obj, id: string, showPrice: boolean, tasks: Doc[] = [], names: Map<string, string> = new Map()) {
    const lines = rows(d.lines), validation = object(d.validation), approval = object(d.approval);
    const pending = rows(approval.steps).find(s => str(s.status) === 'pending');
    const stage = pending ? `level|${str(pending.level)}|` : '';
    const priceStage = pricesExpired(d, new Date().toISOString().slice(0, 10)) ? `prices|${pricesEnd(d)}` : '';
    const task = str(d.status) === 'pending_approval' ? tasks.find(t => str(t.data.adapter) === 'prc.order' && str(t.data.refId) === id && str(t.data.status) === 'open' && (priceStage && str(t.data.stageKey) === priceStage || str(t.data.stageKey).startsWith(stage) && str(t.data.stageKey).includes(`|${str(approval.startedAt)}`))) : undefined;
    const withdrawn = Array.isArray(task?.data.withdrawn) ? task!.data.withdrawn.map(str) : [];
    const recipients = Array.isArray(task?.data.recipients) ? task!.data.recipients.map(str).filter(uid => !withdrawn.includes(uid)).map(uid => names.get(uid) || uid) : [];
    const waitingFor = str(d.status) === 'pending_approval' && pending ? (str(task?.data.stageKey).startsWith('prices|') ? ['Price renewal', recipients.length ? recipients.join(', ') : 'Buyer'].join(' · ') : [str(pending.level), str(pending.positionTitle), recipients.length ? recipients.join(', ') : 'Assignee not yet identified'].filter(Boolean).join(' · ')) : ['open', 'sent'].includes(str(d.status)) && object(d.maintenanceCancellationRequest).at ? 'Procurement cancellation' : '';
    const current = !!str(validation.at) && Number(validation.rev) === (Number(d.rev) || 0);
    const checks = rows(validation.checks);
    const known = typeof validation.fails === 'number' && Number.isFinite(validation.fails) && typeof validation.warns === 'number' && Number.isFinite(validation.warns);
    const hasChecks = checks.length > 0 && checks.every(c => ['pass', 'warn', 'fail', 'info'].includes(str(c.result)));
    const fails = Math.max(known ? Number(validation.fails) : 0, checks.filter(c => str(c.result) === 'fail').length);
    const warns = Math.max(known ? Number(validation.warns) : 0, checks.filter(c => str(c.result) === 'warn').length);
    const validationResult = !str(validation.at) ? 'Not checked' : !current ? 'Needs recheck' : !known && !hasChecks ? 'Needs recheck' : fails > 0 ? 'With gaps' : warns > 0 ? 'Passed with warnings' : 'Passed';
    const total = typeof d.grandTotal === 'number' && Number.isFinite(d.grandTotal) ? d.grandTotal : typeof d.total === 'number' && Number.isFinite(d.total) ? d.total + (Number(d.chargesTotal) || 0) : null;
    return { lineCount: lines.length, categories: unique(lines.map(l => str(l.categoryName) || str(l.categoryCode))), subcategories: unique(lines.map(l => str(l.subcategoryName) || str(l.subcategoryCode))), totalCost: showPrice ? total : null, validationResult, waitingFor };
}
