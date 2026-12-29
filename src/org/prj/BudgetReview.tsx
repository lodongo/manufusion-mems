import { useState } from 'react';
import { navigate } from '../../lib/route';
import { Alert, SelectField } from '../../components/ui';
import { Button, Spinner, useLoad } from '../../admin/kit';
import { Screen, useConfirm } from '../../components/screen';
import { totalOf, type Board } from '../../shared/budgetReview';
import { money } from '../PoExtras';
import { BUDGET, budgetCall } from './Budget';
import { LiveUse, Periods, ProjectAmounts, askedIn, shareOf, shortIn, type Said } from './BudgetBoard';

// A budget that is given can be reviewed at any time, down to what is on purchase orders.

interface Data { fy: number; years: Array<{ fy: number; label: string }>; board: Board; waits: string; test: boolean }
export default function BudgetReview({ id }: { id: string }) {
    const [fy, setFy] = useState(0), { data: d, error, reload } = useLoad(() => budgetCall<Data>('board', { id, fy }), [id, fy]);
    if (error) return <Screen title='Budget review' onBack={() => navigate(BUDGET)}><Alert tone='error'>{error}</Alert></Screen>;
    if (!d) return <Spinner />;
    return <Review key={`${d.fy}.${JSON.stringify(askedIn(d.board))}`} d={d} onYear={setFy} onDone={reload} />;
}
function Review({ d, onYear, onDone }: { d: Data; onYear: (fy: number) => void; onDone: () => void }) {
    const p = d.board.projects[0], base = askedIn(d.board), [said, setSaid] = useState<Said>(base), confirm = useConfirm(), was = totalOf(base[p.id]), now = totalOf(said[p.id]), changed = p.phases.some((f) => Math.abs(said[p.id][f.id] - f.asked) >= 0.005), short = shortIn(d.board, said), more = now > was + 0.005, low = now < p.floor - 0.005;
    const save = () => confirm.ask({ title: more ? 'Send for approval' : 'Change the budget', message: `${p.name}, ${d.fy}: ${money(was, p.currency)} to ${money(now, p.currency)} (${now === was ? 'moved between phases' : `${more ? '+' : ''}${shareOf(now - was, was)}%`}).`, confirmLabel: more ? 'Send' : 'Change', acknowledge: 'I checked the amounts and the orders of this project.', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (why) => { const x = await budgetCall<{ id: string; approved?: boolean }>('request', { kind: 'review', fy: d.fy, data: { id: p.id, phases: said[p.id] }, why, confirm: true, test: d.test }); if (x.approved) onDone(); navigate(`${BUDGET}/${x.id}`); });
    return <Screen title='Budget review' eyebrow={p.id} subtitle={p.unit} onBack={() => navigate(BUDGET)} actions={<Button disabled={!changed || !!short || low || !!d.waits} onClick={save}>{more ? 'Send' : 'Save'}</Button>} toolbar={d.years.length > 1 ? <SelectField label='Year' hideLabel value={String(d.fy)} onChange={(e) => onYear(Number(e.target.value))}>{d.years.map((y) => <option key={y.fy} value={y.fy}>{y.label}</option>)}</SelectField> : undefined}>
        {d.waits && <Alert tone='info'>A review of this budget waits for approval.<div className='mt-2'><Button variant='secondary' onClick={() => navigate(`${BUDGET}/${d.waits}`)}>Open {d.waits}</Button></div></Alert>}
        {short && <Alert tone='error'>{short}</Alert>}{low && <Alert tone='error'>{money(p.floor, p.currency)} is on orders already, so the budget cannot be less.</Alert>}
        <LiveUse b={d.board} said={said} /><Periods b={d.board} said={said} />
        <ProjectAmounts p={p} value={said[p.id]} given onChange={d.waits ? undefined : (a) => setSaid({ ...said, [p.id]: a })} />
        {confirm.sheet}
    </Screen>;
}
