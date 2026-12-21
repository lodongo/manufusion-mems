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
    const [choices,setChoices]=useState<Record<string,string>>({});
    const chosen=(s:PostingPlanView['spares'][number])=>choices[s.key]??s.glCode;
    const incomplete=view.spares.some(s=>!chosen(s)&&(view.finance==='live'||!!s.glCode));
    const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [editing, setEditing] = useState(!view.current);
    const money = (n: number) => `${view.currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
    const problems = splitRowProblems(rows, view.costCenters);
    const save = async () => {
        setError('');
        if (problems.length || !ok || incomplete) return;
        setBusy(true);
        try {
            await mntApi({ action: 'verify_posting', code, verified: true, split: splitBody(rows, view.costCenter.id), spares: view.spares.map((s) => ({key:s.key,glCode:chosen(s),mappedGlCode:s.mappedGlCode})) });
            setEditing(false); setOk(false); onDone();
        } catch (e) { setError(e instanceof Error ? e.message : 'The posting could not be verified.'); } finally { setBusy(false); }
    };
    return (
        <section aria-label="Posting verification" className="space-y-3 rounded-2xl border border-line bg-panel p-3">
            <div className="flex items-start gap-2">
                <Landmark size={18} aria-hidden className="mt-0.5 shrink-0 text-brand" />
                <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">Cost center and GL accounts</h3>
                    <p className="text-xs text-soft">{view.current ? `Verified by ${view.plan?.verifiedByName} · ${new Date(view.plan!.verifiedAt).toLocaleString()}` : view.plan ? 'The assessment changed since it was verified: verify again.' : 'Required before readiness: verify the default cost center and GL accounts, or split the cost center.'}</p>
                </div>
            </div>
            {view.current && !editing && view.plan && (
                <ul className="space-y-1 text-sm">{view.plan.split.map((x) => <li key={x.ccId} className="flex justify-between gap-2"><span>{x.code} {x.name}</span><span className="tabular-nums font-medium">{x.pct}%</span></li>)}</ul>
            )}
            {canPlan&&editing&&<CostSplitEditor rows={rows} onChange={r=>{setRows(r);setOk(false);setChoices({});}} costCenters={view.costCenters} defaultCcId={view.costCenter.id}/>}
            {view.spares.length > 0 && (
                <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-soft">Spare expense accounts</p>
                    <ul className="space-y-2 text-sm">
                        {view.spares.map(s=><li key={s.key} className="min-w-0 space-y-2 rounded-xl border border-line p-3">
                            <p>{s.description||s.materialId} × {s.qty} · {s.taskTitle}</p>
                            <p className="font-semibold">GL {chosen(s)||'—'} {chosen(s)===s.glCode?s.glName:chosen(s)===s.mappedGlCode?s.mappedGlName:''}</p>
                            {view.finance==='live'&&<p className="tabular-nums">{money(s.value)}</p>}
                            {canPlan&&editing&&!problems.length&&<>
                             <MntGlSelector key={JSON.stringify(rows)} code={code} value={chosen(s)} split={splitBody(rows,view.costCenter.id)} onChange={v=>{setChoices(old=>({...old,[s.key]:v}));setOk(false);}}/>
                             {chosen(s)!==s.mappedGlCode&&<Button variant="secondary" onClick={()=>{setChoices(old=>({...old,[s.key]:s.mappedGlCode}));setOk(false);}}>Use default {s.mappedGlCode}</Button>}
                            </>}
                        </li>)}
                    </ul>
                </div>
            )}
            {view.services.length > 0 && <p className="text-xs text-soft">{view.services.length} service(s): their GL account and cost center are verified when each purchase requirement is raised; acceptance follows this cost center split.</p>}
            {view.finance !== 'live' && <p className="text-xs text-soft">Finance is not live: nothing posts yet, but the cost center split is kept for when it is.</p>}
            {view.problems.length > 0 && view.finance === 'live' && <Alert tone="warn">{view.problems.slice(0, 3).join(' ')}</Alert>}
            {canPlan && (editing ? (
                <div className="space-y-2 border-t border-line pt-2">

                    <ConfirmBox checked={ok} onChange={setOk}>I verified the cost center{rows.length > 1 ? ' split' : ''} and the GL account of every spare shown.</ConfirmBox>
                    {error && <Alert tone="error">{error}</Alert>}
                    <div className="flex flex-wrap gap-2">
                        <Button busy={busy} disabled={!ok || problems.length > 0 || incomplete} onClick={save}>Verify posting</Button>
                        {view.current && <Button variant="secondary" onClick={() => {setRows(splitRows(view.plan?.split,view.costCenter.id));setChoices({});setOk(false);setEditing(false);}}>Cancel</Button>}
                    </div>
                </div>
            ) : <Button variant="secondary" onClick={() => setEditing(true)}>Change cost center or GL account</Button>)}
        </section>
    );
}
