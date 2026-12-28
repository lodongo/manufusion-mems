import { useState } from 'react';
import { Field, SelectField } from '../../components/ui';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import type { ProjectWorkSetup } from '../../shared/projectScopes';
export { ScopeWorkspace } from './ScopeBudgetWorkspace';

const number = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
const val = (v: number) => v ? String(v) : '';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function WorkSetupSheet({ setup, currency: _currency, can, onClose, onSave }: { setup?: ProjectWorkSetup; currency: string; can: boolean; onClose: () => void; onSave: (s: ProjectWorkSetup) => void }) {
    const [s, set] = useState<ProjectWorkSetup>(setup ?? { start: '', end: '', workStart: '', workEnd: '', workingDays: [], weeklyHours: 0, overtimeBasis: 'daily' }), [week, setWeek] = useState<string | null>(null), [tried, setTried] = useState(false), put = (p: Partial<ProjectWorkSetup>) => set({ ...s, ...p });
    const gap = !s.start || !s.end || s.end < s.start ? 'Enter a project start and a stop on or after it.' : !s.workStart || !s.workEnd || s.workEnd === s.workStart ? 'Enter different working start and end times.' : !s.workingDays.length ? 'Select the working days.' : !(s.weeklyHours > 0 && s.weeklyHours <= 168) ? 'Enter the weekly working hours.' : '';
    const minutes = (clock: string) => { const [h, m] = clock.split(':').map(Number); return h * 60 + m; }, daily = s.workStart && s.workEnd && s.workStart !== s.workEnd ? ((minutes(s.workEnd) - minutes(s.workStart) + 1440) % 1440) / 60 : 0;
    return <Sheet title='Project setup' onClose={onClose} footer={can && <div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<Button className='w-full' onClick={() => gap ? setTried(true) : onSave(s)}>Save setup</Button></div>}>
        <p className='text-sm text-soft'>Set the project calendar and how overtime is managed. Labor estimates are entered separately as normal, overtime and double overtime hours for each specialization.</p>
        <div className='grid grid-cols-2 gap-3'><Field label='Project start *' type='date' value={s.start} disabled={!can} onChange={(e) => put({ start: e.target.value })} /><Field label='Project stop *' type='date' value={s.end} disabled={!can} onChange={(e) => put({ end: e.target.value })} /><Field label='Work start *' type='time' value={s.workStart} disabled={!can} onChange={(e) => put({ workStart: e.target.value })} /><Field label='Work end *' type='time' value={s.workEnd} disabled={!can} onChange={(e) => put({ workEnd: e.target.value })} /></div>
        {!!daily && <p className='text-sm text-soft'>Working window: {daily} hours per day{s.workEnd < s.workStart ? ', ending the following day' : ''}. Enter weekly hours separately to allow for breaks.</p>}
        <fieldset><legend className='mb-2 text-sm font-semibold text-ink'>Working days *</legend><div className='flex flex-wrap gap-2'>{DAYS.map((d, i) => <button key={d} type='button' disabled={!can} aria-pressed={s.workingDays.includes(i)} onClick={() => put({ workingDays: s.workingDays.includes(i) ? s.workingDays.filter((x) => x !== i) : [...s.workingDays, i].sort() })} className={`min-h-11 rounded-lg border px-3 text-sm font-semibold ${s.workingDays.includes(i) ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{d}</button>)}</div></fieldset>
        <Field label='Weekly working hours *' inputMode='decimal' value={week ?? val(s.weeklyHours)} disabled={!can} onChange={(e) => { const raw = e.target.value.replace(/[^\d.]/g, ''); setWeek(raw); put({ weeklyHours: number(raw) }); }} />
        <SelectField label='Overtime model' value={s.overtimeBasis} disabled={!can} onChange={(e) => put({ overtimeBasis: e.target.value as 'daily' | 'weekly' })}><option value='daily'>Daily</option><option value='weekly'>Weekly</option></SelectField>
        <p className='text-xs text-soft'>This setup records the project calendar; it does not automatically move existing phase dates or classify manually estimated hours.{!can ? ' Choose Change the plan to edit it.' : ''}</p>
    </Sheet>;
}
