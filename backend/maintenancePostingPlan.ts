import { HttpError, getDoc, nowIso, str, type Doc, type Obj } from './core';
import type { OrgContext } from './guards';
import { ccFinOf, leOf, unitsOf, choosableAccounts } from './finCore';
import { goodsIssuePostingPreview } from './finOps';
import { isDefaultSplit, normalizeSplit, splitProblems, type SplitShare } from '../src/shared/costSplit';

const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

/** Cost centers a work order posting may be split to: active, open for posting, in the work order's legal entity. */
export async function splitCostCenters(orgId: string, woCcId: string) {
    const units = await unitsOf(orgId), le = leOf(units, woCcId);
    if (!le) return [];
    const out: Array<{ id: string; code: string; name: string }> = [];
    for (const u of units.values()) {
        if (u.level !== 'cost_center' || u.status === 'inactive' || leOf(units, u.id)?.id !== le.id) continue;
        if ((await ccFinOf(orgId, u.id)).status !== 'open') continue;
        out.push({ id: u.id, code: u.code, name: u.name });
    }
    return out.sort((a, b) => a.code.localeCompare(b.code)).slice(0, 300);
}

/** Validated split for a work order posting (throws on a bad split). Missing = 100% to the work order cost center. */
export async function checkedSplit(orgId: string, woCcId: string, raw: unknown): Promise<SplitShare[]> {
    const allowed = new Set((await splitCostCenters(orgId, woCcId)).map((c) => c.id));
    const problems = splitProblems(raw, (id) => allowed.has(id));
    if (problems.length) throw new HttpError(400, problems.join(' '));
    return normalizeSplit(raw, woCcId);
}

// Procurement and issue overrides use the same approved entity chart. An
// expense override has to be permitted at every destination of a split.
export async function planningAccounts(orgId:string,centers:string[],expense=true){
    const lists=await Promise.all([...new Set(centers)].map(async cc=>(await choosableAccounts(orgId,cc)).accounts));
    const allowed=lists.slice(1).map(list=>new Set(list.map(a=>a.code)));
    return (lists[0]||[]).filter(a=>(!expense||a.statement==='PL'&&a.normalBalance!=='credit'&&a.normalBalance!=='C')&&allowed.every(s=>s.has(a.code)))
        .map(a=>({code:a.code,name:a.name,category:a.className||a.classCode||'Other',subcategory:a.categoryName||a.categoryCode||'Other',group:a.groupName||a.groupCode||'Other'}));
}

export function issueOverride(wo:Doc,taskId:string,warehouseId:string,materialId:string){
    const plan=object(wo.data.postingPlan);
    if(!plan.verifiedAt||Number(plan.version)!==(Number(wo.data.assessmentTasksVersion)||0))return '';
    const match=rows(plan.spares).find(s=>s.taskId===taskId&&s.warehouseId===warehouseId&&s.materialId===materialId);
    return match?.override===true?str(match.glCode):'';
}

export async function checkedExpense(orgId:string,wo:Doc,taskId:string,wh:string,material:string,split?:SplitShare[]|null){
    const code=issueOverride(wo,taskId,wh,material);
    if(!code)return '';
    const centers=split?.length?split.map(s=>s.ccId):rows(object(wo.data.postingPlan).split).map(s=>str(s.ccId));
    if(!(await planningAccounts(orgId,centers)).some(a=>a.code===code))
        throw new HttpError(409,'The selected expense account is no longer available. Review the work order posting.');
    return code;
}

/**
 * Default posting of a work order's planned spares and services: the work order cost center (optionally split by
 * percentage) and, for spares, the expense GL account the goods issue will use. Services take their GL account from
 * the purchase requirement the planner raises (verified there).
 */
export async function postingPlanView(ctx: OrgContext, wo: Doc) {
    const tasks = rows(wo.data.assessmentTasks);
    const spares = tasks.flatMap((t) => rows(t.spares).map(s=>{
        const matched=object(object(object(wo.data.taskPlanning)[str(t.id)])[str(s.id)]);
        return {...s,materialId:str(matched.materialId)||str(s.materialId),warehouseId:str(matched.warehouseId)||str(s.warehouseId)} as Obj;
    }).filter((s) => str(s.materialId) && str(s.warehouseId)).map((s, i) => ({
        key: `${str(t.id)}:${str(s.id) || i}`, taskId: str(t.id), taskTitle: str(t.title), warehouseId: str(s.warehouseId), materialId: str(s.materialId),
        qty: Number(s.qty) || 0, description: str(s.description),
    })));
    const preview = spares.length ? await goodsIssuePostingPreview(ctx, wo, spares.map((s) => ({ key: s.key, warehouseId: s.warehouseId, materialId: s.materialId, taskId: s.taskId, qty: s.qty })),false) : null;
    const ccId = str(wo.data.costCenterId), units = await unitsOf(ctx.orgId), cc = units.get(ccId);
    const plan = object(wo.data.postingPlan);
    return {
        costCenter: { id: ccId, code: cc?.code ?? '', name: cc?.name ?? '' },
        costCenters: await splitCostCenters(ctx.orgId, ccId),
        finance: preview?.finance ?? 'not_live', currency: preview?.currency ?? '', problems: preview?.problems ?? [],
        spares: spares.map((s) => { const p = preview?.lines.find((l) => l.key === s.key); const code=issueOverride(wo,s.taskId,s.warehouseId,s.materialId);
            return {...s,glCode:code||p?.expenseGlCode||'',glName:code?str(rows(plan.spares).find(x=>x.key===s.key)?.glName):p?.expenseGlName||'',
                mappedGlCode:p?.expenseGlCode||'',mappedGlName:p?.expenseGlName||'',value:p?.value??0}; }),
        services: tasks.flatMap((t) => rows(t.services).map((v) => ({ key: `${str(t.id)}:${str(v.id)}`, taskId: str(t.id), taskTitle: str(t.title), description: str(v.description) }))),
        plan: plan.verifiedAt ? plan : null,
        current: !!plan.verifiedAt && Number(plan.version) === (Number(wo.data.assessmentTasksVersion) || 0),
    };
}

/** The planner verifies the posting: the split (or 100% default) and every spare GL account, as recomputed now. */
export async function verifiedPostingPlan(ctx: OrgContext, wo: Doc, body: Obj, who: string): Promise<Obj> {
    if (body.verified !== true) throw new HttpError(400, 'Confirm that you verified the cost center split and the GL accounts.');
    const view = await postingPlanView(ctx, wo);
    if (view.finance === 'live' && view.problems.length) throw new HttpError(409, view.problems.slice(0, 3).join(' '));
    const split = await checkedSplit(ctx.orgId, view.costCenter.id, body.split);
    const confirmed=rows(body.spares);
    const selected:Obj[]=[];
    let eligible:Awaited<ReturnType<typeof planningAccounts>>|undefined;
    for(const s of view.spares){
        const c=confirmed.find(x=>str(x.key)===s.key),glCode=str(c?.glCode);
        if(!c||(c.mappedGlCode!==undefined&&c.mappedGlCode!==s.mappedGlCode)||(c.mappedGlCode===undefined&&glCode!==s.glCode))
            throw new HttpError(409,'The mapped GL account changed for '+s.description+'. Review the posting again.');
        const override=glCode!==s.mappedGlCode;
        let glName=s.mappedGlName;
        if(override){
            eligible??=await planningAccounts(ctx.orgId,split.map(x=>x.ccId));
            const choice=eligible.find(a=>a.code===glCode);
            if(!choice)throw new HttpError(400,'Select a permitted expense account for every cost center.');
            glName=choice.name;
        }
        if(view.finance==='live'&&!glCode)throw new HttpError(409,'Confirm a GL account for '+s.description+'.');
        if(selected.some(x=>x.taskId===s.taskId&&x.warehouseId===s.warehouseId&&x.materialId===s.materialId&&x.glCode!==glCode))
            throw new HttpError(400,'Use one GL account for the same stock item on this activity.');
        selected.push({key:s.key,taskId:s.taskId,warehouseId:s.warehouseId,materialId:s.materialId,glCode,glName,mappedGlCode:s.mappedGlCode,override});
    }
    const names = new Map(view.costCenters.map((c) => [c.id, c]));
    return {
        version: Number(wo.data.assessmentTasksVersion) || 0,
        split: split.map((x) => ({ ...x, code: names.get(x.ccId)?.code ?? '', name: names.get(x.ccId)?.name ?? '' })),
        defaultSplit: isDefaultSplit(split, view.costCenter.id),
        spares: selected,
        services: view.services.length, finance: view.finance,
        verifiedAt: nowIso(), verifiedBy: ctx.uid, verifiedByName: who,
    };
}

/** The verified split of a work order (for stores issue and service acceptance), when current; otherwise null. */
export async function workOrderSplit(orgId: string, woId: string): Promise<SplitShare[] | null> {
    const wo = woId ? await getDoc(`organizations/${orgId}/work_orders/${woId}`) : null;
    const plan = object(wo?.data.postingPlan);
    if (!wo || !plan.verifiedAt || Number(plan.version)!==(Number(wo.data.assessmentTasksVersion)||0) || plan.defaultSplit === true) return null;
    const split = rows(plan.split).map((x) => ({ ccId: str(x.ccId), pct: Number(x.pct) }));
    return splitProblems(split).length ? null : split;
}
