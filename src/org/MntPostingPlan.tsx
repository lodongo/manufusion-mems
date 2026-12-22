import MntGlSelector from './MntGlSelector';
import { useState } from 'react';
import { Landmark } from 'lucide-react';
import { Alert } from '../components/ui';
import { Button } from '../admin/kit';
import CostSplitEditor, { splitBody, splitRowProblems, splitRows, type CostCenterOption, type SplitRow } from './CostSplitEditor';
import { mntApi } from './MntWorkOrder';
import { ConfirmBox } from './materialCreateUi';

export type PostingPlanView = {
    costCenter: CostCenterOption; costCenters: CostCenterOption[]; finance: string; currency: string; problems: string[];
    spares: Array<{ key: string; taskTitle: string; description: string; materialId: string; qty: number; glCode: string; glName: string; mappedGlCode:string; mappedGlName:string; value: number }>;
    services: Array<{ key: string; taskTitle: string; description: string }>;
    plan: { split: Array<{ ccId: string; pct: number; code: string; name: string }>; verifiedAt: string; verifiedByName: string } | null;
    current: boolean;
};

/**
 * Planning: the planner verifies where the work will post. Spares post to the expense GL account the goods issue will
 * use. Services post to the GL account verified on their purchase requirement. The cost center may be split
 * by percentage (to 5 decimals); the split then applies to stores issues and service acceptances of this order.
 */
export default function MntPostingPlan({ code, view, canPlan, onDone }: { code: string; view: PostingPlanView; canPlan: boolean; onDone: () => void }) {
    const [rows, setRows] = useState<SplitRow[]>(() => splitRows(view.plan?.split, view.costCenter.id));
    const [choices,setChoices]=useState<Record<string,{code:string;name:string}>>({});
    const [editCenter,setEditCenter]=useState(false);
    const [session,setSession]=useState(0);
    const chosen=(s:PostingPlanView['spares'][number])=>choices[s.key]?.code??s.glCode;
    const incomplete=view.spares.some(s=>!chosen(s)&&(view.finance==='live'||!!s.glCode));
    const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [editing, setEditing] = useState(false);
    const edit=()=>{setEditing(true);setOk(false);setError('');};
    const reset=()=>{
        setRows(splitRows(view.plan?.split,view.costCenter.id));
        setChoices({});setOk(false);setEditing(false);setEditCenter(false);setError('');setSession(n=>n+1);
    };
    const money = (n: number) => `${view.currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
    const problems = splitRowProblems(rows, view.costCenters);
    const save = async () => {
        setError('');
        if (problems.length || !ok || incomplete) return;
        setBusy(true);
        try {
            await mntApi({ action: 'verify_posting', code, verified: true, split: splitBody(rows, view.costCenter.id), spares: view.spares.map((s) => ({key:s.key,glCode:chosen(s),mappedGlCode:s.mappedGlCode})) });
            reset(); onDone();
        } catch (e) { setError(e instanceof Error ? e.message : 'The posting could not be verified.'); } finally { setBusy(false); }
    };
    return (
        <section aria-label="Posting verification" className="space-y-3 rounded-2xl border border-line bg-panel p-3">
            <div className="flex items-start gap-2">
                <Landmark size={18} aria-hidden className="mt-0.5 shrink-0 text-brand" />
                <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">Cost center and GL accounts</h3>
                    <p className="text-xs text-soft">{view.current ? `Verified by ${view.plan?.verifiedByName} · ${new Date(view.plan!.verifiedAt).toLocaleString()}` : view.plan ? 'The assessment changed since it was verified: verify again.' : 'Confirm the cost center and GL accounts before release. You can change the accounts or split costs.'}</p>
                </div>
            </div>
            {canPlan&&editCenter?
                <CostSplitEditor rows={rows} onChange={r=>{setRows(r);edit();}} costCenters={view.costCenters} defaultCcId={view.costCenter.id} disabled={busy}/>
                :<>
                    <ul className="space-y-1 text-sm">{rows.map(row=>{
                        const cc=view.costCenters.find(x=>x.id===row.ccId)??view.plan?.split.find(x=>x.ccId===row.ccId)??(view.costCenter.id===row.ccId?view.costCenter:null);
                        return <li key={row.ccId} className="flex justify-between gap-2"><span>{cc?cc.code+' '+cc.name:row.ccId||'Choose a cost center'}</span><span className="tabular-nums font-medium">{row.pct}%</span></li>;
                    })}</ul>
                    {canPlan&&<Button variant="secondary" onClick={()=>{edit();setEditCenter(true);}}>Change cost center</Button>}
                    {problems.length>0&&<Alert tone="warn">{problems.join(' ')}</Alert>}
                </>}
            {view.spares.length > 0 && (
                <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-soft">Spare GL accounts</p>
                    <ul className="space-y-2 text-sm">
                        {view.spares.map(s=><li key={s.key} className="min-w-0 space-y-2 rounded-xl border border-line p-3">
                            <p>{s.description||s.materialId} × {s.qty} · {s.taskTitle}</p>
                            <p className="font-semibold">GL {chosen(s)||'—'} {choices[s.key]?.name??s.glName}</p>
                            {view.finance==='live'&&<p className="tabular-nums">{money(s.value)}</p>}
                            {canPlan&&!problems.length&&<>
                                <MntGlSelector key={session} code={code} value={chosen(s)} split={splitBody(rows,view.costCenter.id)} onEdit={edit}
                                    onChange={(code,name='')=>{setChoices(old=>({...old,[s.key]:{code,name}}));edit();}}/>
                                {s.mappedGlCode&&chosen(s)!==s.mappedGlCode&&<Button variant="secondary" onClick={()=>{
                                    setChoices(old=>({...old,[s.key]:{code:s.mappedGlCode,name:s.mappedGlName}}));edit();
                                }}>Use default {s.mappedGlCode}</Button>}
                            </>}
                        </li>)}
                    </ul>
                </div>
            )}
            {view.services.length > 0 && <p className="text-xs text-soft">{view.services.length} service(s): their GL account and cost center are verified when each purchase requirement is raised; acceptance follows this cost center split.</p>}
            {view.finance !== 'live' && <p className="text-xs text-soft">Finance is not live: nothing posts yet, but the cost center split is kept for when it is.</p>}
            {view.problems.length > 0 && view.finance === 'live' && <Alert tone="warn">{view.problems.slice(0, 3).join(' ')}</Alert>}
            {canPlan && (editing||!view.current) && (
                <div className="space-y-2 border-t border-line pt-2">

                    <ConfirmBox checked={ok} onChange={setOk}>I verified the cost center{rows.length > 1 ? ' split' : ''} and the GL account of every spare shown.</ConfirmBox>
                    {error && <Alert tone="error">{error}</Alert>}
                    <div className="flex flex-wrap gap-2">
                        <Button busy={busy} disabled={!ok || problems.length > 0 || incomplete} onClick={save}>Verify posting</Button>
                        {editing&&<Button variant="secondary" disabled={busy} onClick={reset}>Cancel</Button>}
                    </div>
                </div>
            )}
        </section>
    );
}
