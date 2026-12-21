import { useState } from 'react';
import { CalendarClock, ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleMinus, CircleX, PackageCheck, Route } from 'lucide-react';
import { Button } from '../admin/kit';
import { workspaceNavigate as navigate } from '../lib/route';
import type { NextStep, PathStage, StageState } from '../shared/maintenancePath';
import { WorkOrderVouchers } from './StoresIssueVouchers';

type Alignment = {
    procurement: { requirements: number; open: number; orders: Array<{ id: string; status: string }>; awaitingDelivery: number };
    safety: { riskReviewed: boolean; permits: string[]; incidentsOpen: number; isolationTasks: number };
    asset: { unitId: string; unitCode: string; unitName: string; assetTag: string; criticality: string };
    people: { allocated: number; names: string[]; onLeave: Array<{ uid: string; name: string; from: string; to: string }>; capacityAcknowledged: boolean };
};
export type WoPath = { stages: PathStage[]; next: NextStep | null; progress: number; alignment: Alignment };

const ICON: Record<StageState, typeof CircleCheck> = { done: CircleCheck, current: CircleDot, blocked: CircleX, pending: CircleDashed, skipped: CircleMinus, warning: CircleAlert };
const TONE: Record<StageState, string> = { done: 'text-emerald-600', current: 'text-brand', blocked: 'text-red-600', pending: 'text-soft', skipped: 'text-soft', warning: 'text-amber-600' };

/**
 * The maintenance path of a corrective work order: each stage from the work request to financial settlement, who
 * acts next, and how the work lines up with procurement, safety, the asset and people (leave during the window).
 */
export default function MntWoPath({ code, path, status, canSchedule }: { code: string; path: WoPath; status: string; canSchedule: boolean }) {
    const [open, setOpen] = useState(false), [vouchers, setVouchers] = useState(false);
    const next = path.next, a = path.alignment;
    const current = path.stages.find((s) => s.key === next?.stage);
    return (
        <section aria-label="Maintenance path" className="space-y-3 rounded-2xl border border-line bg-panel p-3">
            <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-11 w-full items-center gap-2 text-left">
                <Route size={18} aria-hidden className="shrink-0 text-brand" />
                <span className="min-w-0 flex-1">
                    <span className="block font-semibold">Maintenance path</span>
                    <span className="block truncate text-xs text-soft">{path.stages.filter((s) => s.state === 'done' || s.state === 'skipped').length}/{path.stages.length} stages · {current ? `now: ${current.label}` : 'complete'}</span>
                </span>
                <ChevronDown size={18} aria-hidden className={'shrink-0 transition-transform ' + (open ? 'rotate-180' : '')} />
            </button>
            <ol className="flex gap-1" aria-hidden>
                {path.stages.map((s) => <li key={s.key} title={s.label} className={'h-2 flex-1 rounded-full ' + (s.state === 'done' ? 'bg-emerald-600' : s.state === 'skipped' ? 'bg-line' : s.state === 'current' ? 'bg-brand' : s.state === 'blocked' ? 'bg-red-600' : s.state === 'warning' ? 'bg-amber-500' : 'bg-line/60')} />)}
            </ol>
            {next && (
                <div className={'rounded-xl border p-3 ' + (current?.state === 'blocked' ? 'border-red-500/50 bg-red-500/5' : current?.state === 'warning' ? 'border-amber-500/50 bg-amber-500/5' : 'border-brand/40 bg-brand/5')}>
                    <p className="text-xs uppercase tracking-wide text-soft">Next · {current?.label}</p>
                    <p className="font-semibold">{next.label}</p>
                    <p className="text-xs text-soft">{current?.detail && current.detail !== next.label ? current.detail + ' · ' : ''}owner: {next.owner}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                        {next.action === 'schedule' && status === 'released' && canSchedule && <Button onClick={() => navigate('organization_admin/maintenance_windows/schedule-' + code)}><CalendarClock size={16} />Create or attach a window</Button>}
                        {next.action === 'siv' && <Button variant={vouchers ? 'secondary' : 'primary'} onClick={() => setVouchers((v) => !v)}><PackageCheck size={16} />{vouchers ? 'Hide vouchers' : 'Stores issue vouchers'}</Button>}
                    </div>
                </div>
            )}
            {vouchers && <WorkOrderVouchers code={code} />}
            {open && (
                <>
                    <ol className="space-y-1">
                        {path.stages.map((s, i) => {
                            const Icon = ICON[s.state];
                            return (
                                <li key={s.key} className={'flex items-start gap-2 rounded-lg p-2 ' + (s.key === next?.stage ? 'bg-brand/5' : '')}>
                                    <Icon size={18} aria-hidden className={'mt-0.5 shrink-0 ' + TONE[s.state]} />
                                    <span className="min-w-0 flex-1 text-sm">
                                        <span className="font-medium">{i + 1}. {s.label}</span> <span className={'text-xs ' + TONE[s.state]}>{s.state}</span>
                                        <span className="block break-words text-xs text-soft">{s.detail}{s.by ? ` · ${s.by}` : ''}{s.at ? ` · ${new Date(s.at).toLocaleDateString()}` : ''}</span>
                                    </span>
                                </li>
                            );
                        })}
                    </ol>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <Aligned title="Procurement" ok={a.procurement.open === 0 && a.procurement.awaitingDelivery === 0}
                            lines={[`${a.procurement.requirements} requirement(s), ${a.procurement.open} open`, `${a.procurement.orders.length} purchase order(s), ${a.procurement.awaitingDelivery} awaiting delivery`, ...a.procurement.orders.slice(0, 4).map((o) => `${o.id} · ${o.status}`)]} />
                        <Aligned title="Safety" ok={a.safety.riskReviewed && a.safety.incidentsOpen === 0}
                            lines={[a.safety.riskReviewed ? 'Risk review recorded' : 'Risk review open', `Permits: ${a.safety.permits.join(', ') || 'none required'}`, `${a.safety.isolationTasks} task(s) with hazards` + (a.safety.incidentsOpen?' · '+a.safety.incidentsOpen+' open incident(s)':'')]} />
                        <Aligned title="Asset" ok={!!a.asset.unitId}
                            lines={[`${a.asset.unitCode} ${a.asset.unitName}`.trim() || 'No equipment', a.asset.assetTag ? `Asset ${a.asset.assetTag}` : 'No asset tag', a.asset.criticality ? `Criticality ${a.asset.criticality}` : '']} />
                        <Aligned title="People, leave and rota" ok={a.people.onLeave.length === 0}
                            lines={[`${a.people.allocated} allocated${a.people.names.length ? ': ' + a.people.names.join(', ') : ''}`, ...(a.people.onLeave.length ? a.people.onLeave.map((l) => `On approved leave ${l.from} – ${l.to}: ${l.name}`) : ['Nobody allocated is on approved leave during the window']), a.people.capacityAcknowledged ? 'Window capacity warning acknowledged' : '']} />
                    </div>
                </>
            )}
        </section>
    );
}

function Aligned({ title, ok, lines }: { title: string; ok: boolean; lines: string[] }) {
    return (
        <div className={'rounded-xl border p-2 text-xs ' + (ok ? 'border-line' : 'border-amber-500/50 bg-amber-500/5')}>
            <p className="flex items-center gap-1 text-sm font-semibold">{ok ? <CircleCheck size={14} aria-hidden className="text-emerald-600" /> : <CircleAlert size={14} aria-hidden className="text-amber-600" />}{title}</p>
            {lines.filter(Boolean).map((l, i) => <p key={i} className="break-words text-soft">{l}</p>)}
        </div>
    );
}
