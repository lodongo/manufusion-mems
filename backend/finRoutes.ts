import {budgetDraftOptions,budgetDraftAccounts,budgetDraftGet,budgetDraftSave} from './budgetDraftRoutes';
import { isDeepStrictEqual } from 'node:util';
import {validateCcGlSelection,effectiveCcBudgetGl,effectiveOrgBudgetEligibility} from './ccGlSelection';
import {planningGlForCostCenter} from './finCore';
import {resolveOrgGl,validateOrgGl,type GlRow,type GlSelection} from './orgGlBaseline';
import { industryAdoptionRecommendation } from './industryCatalog';
import {bypass,testModeEnvironmentAllowed} from './testModeCore';
import {financeTestOverride} from './finCore';
import {ruleLibrary,updateRule,calendarConfig} from './calendarRules';
import {sameCalendarPeriods,budgetPeriodEnabled,budgetYearEnabled} from './calendarYearControls';
import {laterClosedPeriods,normalizedPeriodSelection,reopensClosedPeriod,sequentialCloseReadiness} from './calendarPeriodSelection';
import {memoized,newRequestMemo,type RequestMemo} from './requestMemo';
import {chainAdjustments,consecutiveCloseProblem,type PeriodDiffs} from './periodCloseChain';
import {financeLocalDate,requestedPeriodStatus,canResumeCurrentPeriod} from './calendarLifecycle';
import {advanceFinancePeriods} from './finCore';
import {forceDeletableCalendarRecord,calendarDependencyFingerprint,forceDeleteYearReview} from './calendarResetDependencies';
import {legacyGlIssues} from './legacyGlCleanup';
import { COVERS, TAX_KINDS } from '../src/shared/taxTypes';
import { taxTypes } from './taxes';
import { selectedCostCenterSubcategories } from '../src/shared/costCenterTaxonomy';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import {DETERMINATION_EVENTS,resolveAccountRule,validateRuleDraft,type AccountRule} from './finAccountRules';
import {buildGlTransactionVariants} from './finTransactionVariants';
import {registerGlContracts} from './finTransactionContracts';
import {reviewFinancialLinks} from './transactionLinkReview';
import {transactionCatalogue} from './transactionCatalogue';
import {allSystemTransactions} from './transactionRuntime';
import { postingRoles, suggestRoleAccounts, POSTING_EVENTS } from './finPostingCatalogue';
import { ccTransactionChoices } from './glTransactionService';
import { HttpError, deleteDoc, fieldEq, getDoc, isObj, listDocs, nowIso, runQuery, str, updateFields, writeDoc, type Fields } from './core';
import { directRoleIds, hasPerm, orgRoute, type OrgContext } from './guards';
import { canGrant, orgUsers, record } from './org';
import { ROLE_TEMPLATES } from './permissionPolicy';
import { glMaster, glMasterItem, glMasterRawItem, materialCategories } from './procurement';
import { getAuthority } from './procurementPolicy';
import {
    CAL_TYPES,
    CC_STATUS,
    FIN_ROLE_RULES,
    DEFAULT_SETTINGS,
    HANDLERS,
    LE_STATUS,
    P,
    ROLES,
    TXNS,
    WEEKDAYS,
    buildYear,
    cannotDecide,
    ccFinOf,
    chainOf,
    chartOf,
    commit,
    createRequest,
    entityOf,
    hashKey,
    isSuper,
    leOf,
    mappingOf,
    nameOf,
    needEntity,
    nextApprovers,
    normalOf,
    o,
    objs,
    oneLine,
    ownedCostCenters,
    periodAt,
    permAt,
    postableOf,
    readSettings,
    reasonOf,
    registerHandler,
    requireFinance,
    scopeOf,
    statementOf,
    strs,
    syncDefaultChart,
    orgGlPath,orgGlSelection,orgGlCatalogue,organizationBudgetGlCodes,
    systemAccounts,
    today,
    unitsOf,
    round2,
    visibleEntities,
    withLock,
    yearsOf,
    type Account,
    type Mapping,
    type Obj,
    type Period,
    type Scope,
    type Step,
    type Unit,
    type Write,
    type Year,
} from './finCore';

// ---------------------------------------------------------------------------
// Finance configuration per legal entity: setup, financial calendar, chart of accounts, account mapping, taxes and
// cost centers, and the maker-checker requests that change them. Nothing here takes effect until a second person
// with the approving right approves it; every proposal, decision and change is audited.
// ---------------------------------------------------------------------------

export const ALL_FIN = ['FIN.view', 'FIN.gl.view', 'FIN.gl.manage', 'FIN.gl.approve', 'FIN.setup.manage', 'FIN.setup.approve', 'FIN.calendar.manage', 'FIN.calendar.approve', 'FIN.mapping.manage', 'FIN.mapping.approve', 'FIN.tax.manage', 'FIN.tax.approve', 'FIN.cc.manage', 'FIN.cc.approve', 'FIN.gltxn.manage', 'FIN.gltxn.approve', 'FIN.journal.view', 'FIN.close.run', 'FIN.close.approve', 'FIN.post.approve'];

interface Env {
    units: Map<string, Unit>;
    scope: Scope;
    le: Unit;
}
async function env(ctx: OrgContext, leId: unknown): Promise<Env> {
    const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]);
    const le = needEntity(units, scope, str(leId));
    await syncDefaultChart(ctx.orgId, le.id, ctx);
    return { units, scope, le };
}
const may = (ctx: OrgContext, e: Env, perm: string) => permAt(ctx, perm, e.le.id, e.units, e.scope);
function need(ctx: OrgContext, e: Env, perm: string, what: string) {
    if (!may(ctx, e, perm)) throw new HttpError(403, `${what} needs ${perm} for ${e.le.code} ${e.le.name}.`);
}
function needView(ctx: OrgContext, e: Env) {
    if (!ALL_FIN.some((p) => may(ctx, e, p))) throw new HttpError(403, `You have no finance access in ${e.le.code} ${e.le.name}.`);
}
export const fin = (name: string, fn: (ctx: OrgContext) => Promise<unknown>) =>
    orgRoute(name, null, async (ctx) => {
        await requireFinance(ctx);
        return fn(ctx);
    });
const flags = (ctx: OrgContext, e: Env) => Object.fromEntries(ALL_FIN.map((p) => [p.slice(4).replace(/\./g, '_'), may(ctx, e, p)]));

/** Requests of a legal entity waiting for approval, each with who must approve next (name and role). */
async function pendingFor(ctx: OrgContext, leId: string, types: string[]): Promise<Obj[]> {
    const docs = (await runQuery({ from: [{ collectionId: 'fin_requests' }], where: fieldEq('leId', leId) }, `organizations/${ctx.orgId}`)).filter((d) => str(d.data.status) === 'pending' && (!types.length || types.includes(str(d.data.type))));
    if (!docs.length) return [];
    const next = await nextApprovers(ctx, docs.map((d) => ({ ...d.data, id: d.id })), await unitsOf(ctx.orgId));
    return docs.map((d) => ({ id: d.id, type: str(d.data.type), typeLabel: str(d.data.typeLabel), title: str(d.data.title), makerName: str(d.data.makerName), createdAt: str(d.data.createdAt), next: next.get(d.id)?.text ?? '' }));
}

// ===== Calendar rules (shared by requests and their approval) =====

const PERIOD_STATUS: Record<string, string> = { future: 'Not yet open', open: 'Open', closing: 'Closing (period-end)', closed: 'Closed', locked: 'Locked' };

/**
 * The period that must move before this one. Year-end adjustment periods are left out of the chain of normal periods, so
 * a new year can open and close its months while the previous year's adjustment period stays open for the audit.
 */
function previousOf(years: Year[], fy: number, no: number): { year: Year; period: Period } | null {
    const y = years.find((x) => x.fy === fy);
    if (!y) return null;
    const normal = y.periods.filter((p) => !p.special);
    const self = y.periods.find((p) => p.no === no);
    if (self?.special) return normal.length ? { year: y, period: normal[normal.length - 1] } : null;
    const idx = normal.findIndex((p) => p.no === no);
    if (idx > 0) return { year: y, period: normal[idx - 1] };
    const prev = years.filter((x) => x.fy < fy && x.status !== 'draft').sort((a, b) => b.fy - a.fy)[0];
    const pn = prev ? prev.periods.filter((p) => !p.special) : [];
    return prev && pn.length ? { year: prev, period: pn[pn.length - 1] } : null;
}

/** Proposing a period change: opening needs the calendar right; reopening or closing needs the period-end right. */
function periodPermission(y: Year, nos: number[], to: string): string {
    if (nos.some(no => reopensClosedPeriod(to, y.periods.find(p => p.no === no)?.status ?? ''))) return 'FIN.close.run';
    return to === 'open' ? 'FIN.calendar.manage' : 'FIN.close.run';
}

/** Checks one change of period status; returns the reasons it cannot happen. */
async function periodProblems(orgId: string, leId: string, years: Year[], fy: number, nos: number[], to: string, byPeriod?:Record<number,string[]>, memo?: RequestMemo, autoResolve=false): Promise<string[]> {
    const y = years.find((x) => x.fy === fy);
    if (!y || y.status === 'draft') return ['The financial year is not initialised.'];
    const out: string[] = [];
    const localDate=financeLocalDate(new Date(),(await memoized(memo,'entity:'+leId,()=>entityOf(orgId,leId))).settings?.timeZone);
    const sorted = [...nos].sort((a, b) => a - b);
    const planned = new Map<string, string>();
    // Periods this request reopens: later closed periods may only stay closed if they are reopened too.
    const reopening = new Set(sorted.filter(no => { const q = y.periods.find(x => x.no === no); return !!q && reopensClosedPeriod(to, q.status); }).map(no => fy + '-' + no));
    for (const no of sorted) {
        const start=out.length;
        const p = y.periods.find((x) => x.no === no);
        if (!p) {
            out.push(`Period ${no} does not exist.`);
            if(byPeriod)byPeriod[no]=out.slice(start);
            continue;
        }
        const prev = previousOf(years, fy, no);
        const prevStatus = prev ? planned.get(`${prev.year.fy}-${prev.period.no}`) ?? prev.period.status : '';
        if(to==='reopen'){
            if(p.status!=='closed')out.push(p.name+': only closed periods can be reopened to Transitioning.');
        }else if (to === 'open') {
            if(p.status==='future'&&!p.special&&p.start>localDate)out.push(p.name+': the period opens automatically on its start date.');
            if (!['future', 'closed'].includes(p.status)) out.push(`${p.name} is ${PERIOD_STATUS[p.status]}; only a period not yet open or a closed (not locked) period can be opened.`);
            if (p.status === 'future' && prev && prevStatus === 'future') out.push(`${p.name}: open ${prev.period.name} first. Periods open in order.`);
        } else if (to === 'closed') {
            if (!['closing', 'open'].includes(p.status)) out.push(`${p.name} is ${PERIOD_STATUS[p.status]}; only an open or closing period can be closed.`);
            if (prev && ['open', 'closing', 'future'].includes(prevStatus)) out.push(`${p.name}: close ${prev.period.name} first. Periods close in order.`);
            const through=years.flatMap(yr=>yr.periods.filter(pp=>yr.fy<fy||(yr.fy===fy&&pp.no<=no)));
            const latestPosting=through.map(pp=>pp.lastPostingAt||'').sort().at(-1)||'';
            const latestStock=years.flatMap(yr=>yr.periods.map(pp=>pp.lastStockPostingAt||'')).sort().at(-1)||'';
            const laterStock=years.some(yr=>yr.periods.some(pp=>(yr.fy>fy||(yr.fy===fy&&pp.no>no))&&!!pp.lastStockPostingAt));
            const runs = await runQuery({ from: [{ collectionId: 'fin_runs' }], where: fieldEq('key', `${leId}_${fy}_${no}`) }, `organizations/${orgId}`);
            const recon = runs.filter((r) => str(r.data.kind) === 'inventory').sort((a, b) => str(b.data.at).localeCompare(str(a.data.at)))[0];
            if (!recon) out.push(`${p.name}: Inventory reconciliation has not been recorded by close preparation.`);
            else if(laterStock&&recon.data.valuationBasis!=='period_end_reconstructed')out.push(p.name+': refresh period-end stock valuation through close preparation.');
            // With automatic resolution the differences become an adjustment approved with the close itself.
            else if (!autoResolve && recon.data.clean !== true && str(recon.data.status) !== 'adjusted') {
                const lines=objs(recon.data.lines).filter(l=>Number(l.diff)!==0);
                const gross=lines.reduce((sum,l)=>sum+Math.abs(Number(l.diff)||0),0);
                const detail=lines.slice(0,3).map(l=>`${str(l.ccCode)||str(l.ccId)} / ${str(l.glCode)}: ledger ${Number(l.ledger)}, stock ${Number(l.stock)}, difference ${Number(l.diff)}`).join('; ');
                out.push(`${p.name}: inventory reconciliation found ${lines.length} unresolved difference(s), gross ${gross.toFixed(2)} in functional currency. ${detail}${lines.length>3?'; see all differences in period checks.':''}`);
            }
            const tb = runs.filter((r) => str(r.data.kind) === 'trial_balance').sort((a, b) => str(b.data.at).localeCompare(str(a.data.at)))[0];
            if (!tb) out.push(`${p.name}: Trial balance has not been recorded by close preparation.`);
            else if (tb.data.balanced !== true) out.push(`${p.name}: the last trial balance did not balance.`);
            else if(latestPosting&&str(tb.data.at)<latestPosting)out.push(p.name+': rerun trial balance after the last posting.');
            if(recon&&((latestStock&&str(recon.data.at)<latestStock)||(latestPosting&&str(recon.data.at)<latestPosting)))out.push(p.name+': postings changed since reconciliation. Submit closure again to refresh period-end evidence.');
            const pend = (await memoized(memo, 'requests:' + leId, () => runQuery({ from: [{ collectionId: 'fin_requests' }], where: fieldEq('leId', leId) }, `organizations/${orgId}`))).filter((r) => str(r.data.status) === 'pending' && Number(o(r.data.payload).fy) === fy && Number(o(r.data.payload).no) === no && ['recon.post', 'realloc.post', 'yearend.close'].includes(str(r.data.type)));
            if (pend.length) out.push(`${p.name}: decide ${pend.map((r) => r.id).join(', ')} first.`);
        } else if (to === 'locked') {
            if (p.status !== 'closed') out.push(`${p.name} must be closed before it is locked.`);
            if (prev && prevStatus !== 'locked') out.push(`${p.name}: lock ${prev.period.name} first.`);
            const last = y.periods[y.periods.length - 1];
            if (last.no === no && !str(y.doc.data.yearEndJournal) && y.doc.data.yearEndNotNeeded !== true) out.push(`${p.name} is the last period of ${y.label}: post the year-end close (profit and loss to retained earnings) before locking it.`);
        } else out.push('Unknown period status.');
        if(p.status==='closed'&&reopening.has(fy+'-'+no)){
            const later=laterClosedPeriods(years,fy,no,reopening);
            if(later.length)out.push(p.name+': '+later.join(', ')+' closed after it and depend'+(later.length>1?'':'s')+' on its closing balance. Reopen '+(later.length>1?'them':'it')+' in the same request (or first, when in a later year).');
        }
        if(byPeriod)byPeriod[no]=out.slice(start);
        // An invalid earlier transition must not make a later period appear ready.
        if(out.length===start)planned.set(`${fy}-${no}`, requestedPeriodStatus(p.status,to));
    }
    return out;
}

/**
 * Consecutive close: runs the close routines period by period (starting balances, inventory reconciliation, trial
 * balance) and, with automatic resolution, turns inventory differences into the adjustment each period needs once the
 * earlier ones are posted. Stops at the first period with a problem that cannot be resolved automatically.
 */
async function closeChain(ctx:OrgContext,leId:string,y:Year,fy:number,nos:number[],memo:RequestMemo,autoResolve:boolean){
    const ledger=await import('./finLedger');
    const detail:import('./finLedger').CloseDetail={};
    const diffs:PeriodDiffs[]=[];
    const result=await sequentialCloseReadiness(nos,async(no,prefix)=>{
        const routines=await ledger.preparePeriodCloseRoutines(ctx,leId,fy,[no],memo,detail);
        diffs.push({no,lines:detail[no]?.diffs??[]});
        const issues=await periodProblems(ctx.orgId,leId,await yearsOf(ctx.orgId,leId),fy,prefix,'closed',undefined,memo,autoResolve);
        return [...(routines[no]??[]),...issues];
    });
    const adjustments=autoResolve?chainAdjustments(diffs):[];
    const units=await unitsOf(ctx.orgId);
    const periods=result.periods.map(p=>{
        const a=adjustments.find(x=>x.no===p.no);
        return {...p,name:y.periods.find(x=>x.no===p.no)?.name??'Period '+p.no,routines:detail[p.no]?.routines??[],
            adjustment:a&&a.lines.length?{total:a.totalC/100,lines:a.lines.map(l=>({ccId:l.ccId,ccCode:units.get(l.ccId)?.code??l.ccId,glCode:l.glCode,amount:l.diffC/100}))}:null};
    });
    return {ready:result.ready,periods,adjustments:adjustments.filter(a=>a.lines.length).map(a=>({no:a.no,totalC:a.totalC,lines:a.lines.map(l=>({...l,ccCode:units.get(l.ccId)?.code??l.ccId}))}))};
}

export async function applyPeriods(ctx: OrgContext, leId: string, fy: number, nos: number[], to: string, reqId: string) {
    const years = await yearsOf(ctx.orgId, leId);
    const problems = await periodProblems(ctx.orgId, leId, years, fy, nos, to);
    if (problems.length) throw new HttpError(409, problems.join(' '));
    const y = years.find((x) => x.fy === fy)!;
    const at = nowIso();
    const periods = y.periods.map((p) => (nos.includes(p.no) ? { ...p, status: requestedPeriodStatus(p.status,to), history: [...objs(p.history), { at, to:requestedPeriodStatus(p.status,to), from: p.status, request: reqId, by: ctx.uid, byName: nameOf(ctx.me) }] } : p));
    const allLocked = periods.every((p) => p.status === 'locked');
    await commit([{ path: P(ctx.orgId).year(leId, fy), fields: { periods: periods as unknown as Obj, status: allLocked ? 'closed' : 'active', updatedAt: at }, mask: ['periods', 'status', 'updatedAt'], updateTime: y.doc.updateTime }]);
    return { periods: nos, to };
}

// ===== Handlers: what an approved request does =====

registerHandler('setup.save', {
    label: 'Finance setup',
    approvePerm: 'FIN.setup.approve',
    apply: async (ctx, req) => {
        const p = o(req.payload);
        const leId = str(req.leId);
        const e = await entityOf(ctx.orgId, leId);
        if(p.expectedVersion!==undefined&&Number(p.expectedVersion)!==e.settingsVersion)throw new HttpError(409,'Finance settings changed. Reject and resubmit.');
        const current=ruleLibrary(e.doc?.data.calendarRuleLibrary,e.settings);
        let library=current,settings=readSettings(p.settings);
        if(p.calendarRule){
         if(Number(p.expectedVersion)!==e.settingsVersion)throw new HttpError(409,'Calendar rules changed. Reload and resubmit.');
         const r=o(p.calendarRule);
         library=updateRule(current,{id:str(r.id),name:str(r.name),config:r.config,makeDefault:r.makeDefault===true},e.settings?.authority??DEFAULT_SETTINGS.authority);
         const active=library.rules.find(r=>r.id===library.defaultId)!;
         settings=readSettings({...active.config,authority:e.settings?.authority??DEFAULT_SETTINGS.authority});
         // Only a changed default needs continuity validation. Alternative rules may be simulated independently.
         if(!e.settings||JSON.stringify(calendarConfig(e.settings))!==JSON.stringify(active.config)){
          const years=await yearsOf(ctx.orgId,leId),initialized=years.filter(y=>y.status!=='draft');
          if(initialized.length)buildFor(years,Math.max(...initialized.map(y=>y.fy))+1,settings);
         }
        }else if(e.doc?.data.calendarRuleLibrary&&JSON.stringify(calendarConfig(settings))!==JSON.stringify(calendarConfig(e.settings??DEFAULT_SETTINGS))){
         throw new HttpError(409,'Change calendar settings through the Calendar Rules library.');
        }
        const at = nowIso();
        const fields={leId,status:e.status,settings,settingsVersion:e.settingsVersion+1,settingsApprovedAt:at,settingsApprovedBy:ctx.uid,updatedAt:at,...(p.calendarRule?{calendarRuleLibrary:library}:{})};
        await commit([{path:P(ctx.orgId).entity(leId),fields:fields as unknown as Obj,...(e.doc?{updateTime:e.doc.updateTime,mask:Object.keys(fields)}:{exists:false})}]);
        return { settingsVersion: e.settingsVersion + 1 };
    },
});

import {readinessDecision,type GoLiveIssue} from './financeGoLiveOverride';
async function goLiveIssues(ctx: OrgContext, leId: string, units: Map<string, Unit>): Promise<GoLiveIssue[]> {
    const out: GoLiveIssue[] = [];
    const add=(message:string,path:string,label:string)=>out.push({message,path,label});
    const le = units.get(leId)!;
    const [e, chart, map, years] = await Promise.all([entityOf(ctx.orgId, leId), chartOf(ctx.orgId, leId), mappingOf(ctx.orgId, leId), yearsOf(ctx.orgId, leId)]);
    if (!e.settings) add('Finance setup is not approved.','fin_setup/calendar','Configure calendar rules');
    if (!str(le.attributes.currencyCode) && !e.functionalCurrency) add('The legal entity has no functional currency.','hr/HR04','Open organization structure — select '+le.code);
    const active = Array.from(chart.values()).filter((a) => a.status === 'active' && a.postable);
    if (!active.length) add('No active posting GL accounts are approved in the chart of accounts.','fin_gl/adoption','Adopt GL accounts');
    for (const r of ROLES.filter((x) => x.required)) {
        const code = map.roles[r.code];
        const a = code ? chart.get(code) : undefined;
        if (!a || a.status !== 'active' || !a.postable || a.statement!==r.statement) add(`Mapping: ${r.label} has no valid active posting account.`,'fin_gl/mapping/'+r.code,'Configure '+r.label);
    }
    const localDate=financeLocalDate(new Date(),e.settings?.timeZone);
    const at = periodAt(years, localDate);
    if (!at) add(`No initialised financial year covers today (${localDate}).`,'fin_calendar','Add or initialise financial year');
    else if (at.period.status !== 'open') add(`Today's period (${at.period.name}) is ${PERIOD_STATUS[at.period.status]}; open it first.`,'fin_calendar','Open period in FY '+at.year.fy);
    return out;
}
async function checkGoLive(ctx:OrgContext,leId:string,units:Map<string,Unit>,payload:Obj,reason:string){
 const issues=await goLiveIssues(ctx,leId,units);
 const result=readinessDecision(issues,{requested:payload.overrideReadiness===true,eligible:financeTestOverride(ctx),reason,acceptedPaths:strs(payload.acceptedPaths)});
 if(result.error)throw new HttpError(409,result.error+' '+issues.map(x=>x.message).join(' '));
 if(result.deferred.length)bypass(ctx,'finance.go_live.defer_readiness');
 return result.deferred;
}

registerHandler('le.status', {
    label: 'Legal entity finance status',
    approvePerm: 'FIN.setup.approve',
    apply: async (ctx, req) => {
        const leId = str(req.leId);
        const to = str(o(req.payload).to);
        const units = await unitsOf(ctx.orgId);
        const e = await entityOf(ctx.orgId, leId);
        let deferred:GoLiveIssue[]=[];
        if (to === 'active') {
            deferred=await checkGoLive(ctx,leId,units,o(req.payload),str(req.reason));
        } else if (to === 'posting_blocked') {
            if (e.status !== 'active') throw new HttpError(409, 'Only a live legal entity can be blocked for posting.');
        } else if (to === 'closed') {
            if (!['active', 'posting_blocked'].includes(e.status)) throw new HttpError(409, 'Only a live or blocked legal entity can be closed.');
            const years = await yearsOf(ctx.orgId, leId);
            if (years.some((y) => y.periods.some((p) => ['open', 'closing'].includes(p.status)))) throw new HttpError(409, 'Close every open period before closing the legal entity.');
        } else throw new HttpError(400, 'Unknown status.');
        const at = nowIso();
        const currency = e.functionalCurrency || str(units.get(leId)?.attributes.currencyCode);
        const override=deferred.length?{at,by:ctx.uid,byName:nameOf(ctx.me),request:str(req.id),reason:str(req.reason),priority:'high',testOverride:true,issues:deferred}:null;
        const history=[...objs(e.doc?.data.statusHistory), { at, from: e.status, to, by: ctx.uid, byName: nameOf(ctx.me), request: str(req.id),...(override?{testOverride:true,reason:override.reason,issues:deferred}: {}) }];
        await writeDoc(P(ctx.orgId).entity(leId), {
            ...(e.doc?.data ?? {}),
            leId,
            status: to,
            functionalCurrency: currency,
            goLiveAt: e.goLiveAt || (to === 'active' ? at : ''),
            statusHistory: history,
            ...(override?{goLiveOverrideHistory:[...objs(e.doc?.data.goLiveOverrideHistory),override]}:{}),
            updatedAt: at,
        } as unknown as Fields);
        return { status: to, deferredIssues: deferred, testOverride: !!override };
    },
});

registerHandler('year.init', {
    label: 'Initialise financial year',
    approvePerm: 'FIN.calendar.approve',
    apply: async (ctx, req) => {
        const leId = str(req.leId);
        const p = o(req.payload);
        const fy = Number(p.fy);
        const [e, years] = await Promise.all([entityOf(ctx.orgId, leId), yearsOf(ctx.orgId, leId)]);
        if (!e.settings) throw new HttpError(409, 'Finance setup is not approved.');
        const y = years.find((x) => x.fy === fy);
        if (!y || y.status !== 'draft') throw new HttpError(409, 'The year is not waiting to be initialised.');
        const built = buildFor(years, fy, e.settings);
        if (built.start !== str(p.start) || built.end !== str(p.end) || JSON.stringify(built.periods.map(x=>({no:x.no,start:x.start,end:x.end}))) !== JSON.stringify(objs(p.periods).map(x=>({no:x.no,start:x.start,end:x.end})))) throw new HttpError(409, 'The setup changed since this was proposed. Reject it and propose the year again.');
        const at = nowIso();
        await commit([{ path: P(ctx.orgId).year(leId, fy), fields: { status: 'active', label: built.label, start: built.start, end: built.end, weeks: built.weeks, calendarType: e.settings.calendarType, settingsVersion: e.settingsVersion, calendarRuleId:ruleLibrary(e.doc?.data.calendarRuleLibrary,e.settings).defaultId, calendarRuleVersion:ruleLibrary(e.doc?.data.calendarRuleLibrary,e.settings).rules.find(r=>r.id===ruleLibrary(e.doc?.data.calendarRuleLibrary,e.settings).defaultId)?.version??1, periods: built.periods as unknown as Obj, initialisedAt: at, initialisedBy: str(req.makerUid), approvedBy: ctx.uid, updatedAt: at }, mask: ['status', 'label', 'start', 'end', 'weeks', 'calendarType', 'settingsVersion', 'calendarRuleId', 'calendarRuleVersion', 'periods', 'initialisedAt', 'initialisedBy', 'approvedBy', 'updatedAt'], updateTime: y.doc.updateTime }]);
        return { fy, periods: built.periods.length };
    },
});

function buildFor(years: Year[], fy: number, s: NonNullable<Awaited<ReturnType<typeof entityOf>>['settings']>) {
    const live = years.filter((y) => y.status !== 'draft');
    const before = live.filter((y) => y.fy < fy).sort((a, b) => b.fy - a.fy)[0];
    const after = live.filter((y) => y.fy > fy).sort((a, b) => a.fy - b.fy)[0];
    if (before && before.fy !== fy - 1) throw new HttpError(409, `Initialise FY ${fy - 1} first. Years are initialised in order.`);
    if (after) throw new HttpError(409, `FY ${after.fy} is already initialised; years are initialised in order.`);
    return buildYear(fy, s, before ? before.end : null);
}

/** For comparing an existing year, respect both neighboring initialized boundaries. */
function defaultYearPreview(years:Year[],fy:number,settings:NonNullable<Awaited<ReturnType<typeof entityOf>>['settings']>){
 const before=years.find(y=>y.fy===fy-1&&y.status!=='draft');
 const after=years.find(y=>y.fy===fy+1&&y.status!=='draft');
 const built=buildYear(fy,settings,before?.end??null);
 if(after&&new Date(Date.parse(built.end+'T00:00:00Z')+86400000).toISOString().slice(0,10)!==after.start)throw new HttpError(409,'Default rule would leave a gap or overlap with the following initialized year.');
 return built;
}
async function yearDependencies(org:string,le:string,fy:number){
 const root=P(org);
 const specs=[['Journals',root.journals],['Ledger balances',root.bals],['Period-end runs',root.runs],['Finance requests',root.requests],['GL budget drafts',root.root+'/budget_gl_drafts'],['GL budget draft history',root.root+'/budget_gl_draft_versions'],['Approved budgets',root.root+'/corp_budgets'],['Budget transfers',root.root+'/corp_budget_moves'],['Budget revisions',root.root+'/corp_budget_revisions'],['Budget exceptions',root.root+'/corp_budget_exceptions']] as const;
 const found=await Promise.all(specs.map(async ([label,path])=>{
  const rows=await listDocs(path);
  const matching=rows.filter(d=>{
   const x=d.data,p=o(x.payload);
   const entity=str(x.leId||x.legalEntityId||p.leId||p.legalEntityId);
   if(label==='Period-end runs'&&str(x.key).startsWith(le+'_'+fy+'_'))return true;
   if(entity!==le)return false;
   if(label==='Finance requests')return Number(p.fy)===fy||Number(o(p.transfer).fy)===fy||Number(o(p.revision).fy)===fy||Number(o(p.plan).fy)===fy;
   const n=Number(x.fy??p.fy);
   return n===fy||((label==='GL budget drafts'||label==='GL budget draft history')&&n===fy+1);
  });
  return matching.map(d=>({category:label as string,path:path+'/'+d.id,id:d.id,version:d.updateTime??'',data:d.data,title:str(d.data.title||d.data.kind||d.data.glCode||d.data.sourceKey)||label,fy:Number(d.data.fy??o(d.data.payload).fy)||fy,period:Number(d.data.no??d.data.period??o(d.data.payload).no)||null,status:str(d.data.status),at:str(d.data.at||d.data.updatedAt||d.data.createdAt),byName:str(d.data.byName||d.data.makerName),forceDeletable:!!d.updateTime&&forceDeletableCalendarRecord(label,d.data)}));
 }));
 const dependencies=found.flat();
 // Legacy posting keys have no legal entity field. Resolve only by a journal proven to belong to this entity/year.
 const journalIds=new Set(dependencies.filter(d=>d.category==='Journals').map(d=>d.id));
 const keys=await listDocs(root.root+'/fin_postkeys');
 for(const k of keys.filter(k=>journalIds.has(str(k.data.journalId))))dependencies.push({category:'Posting keys',path:root.root+'/fin_postkeys/'+k.id,id:k.id,version:k.updateTime??'',data:k.data,title:'Posting source key · '+str(k.data.sourceKey),fy,period:Number(k.data.period)||null,status:'',at:str(k.data.at),byName:'',forceDeletable:!!k.updateTime});
 return dependencies;
}
registerHandler('calendar.budget', {
 label:'Financial year budgeting eligibility',approvePerm:'FIN.calendar.approve',
 apply:async(ctx,req)=>{
  const leId=str(req.leId),p=o(req.payload),fy=Number(p.fy),y=(await yearsOf(ctx.orgId,leId)).find(x=>x.fy===fy);
  if(!y||y.status==='draft'||str(p.yearVersion)!==y.doc.updateTime)throw new HttpError(409,'Year changed. Reject and resubmit.');
  const no=Number(p.no)||0,enabled=p.enabled===true;
  if(no&&!y.periods.some(x=>x.no===no&&!x.special&&x.status==='future'))throw new HttpError(409,'Only future ordinary periods can change budgeting eligibility.');
  if(!no&&!y.periods.some(x=>!x.special&&x.status==='future'))throw new HttpError(409,'Year has no future ordinary periods.');
  const drafts=(await listDocs(P(ctx.orgId).root+'/budget_gl_drafts')).filter(d=>str(d.data.leId)===leId&&Number(d.data.fy)===fy);
  if(drafts.length||await getDoc(P(ctx.orgId).root+'/corp_budgets/'+leId+'_'+fy))throw new HttpError(409,'Budget records already exist. Reconcile them before changing budgeting eligibility.');
  const at=nowIso(),history=[...objs(y.doc.data.budgetHistory),{at,by:ctx.uid,byName:nameOf(ctx.me),no,enabled,request:str(req.id),reason:str(req.reason)}];
  const fields=no?{periods:y.periods.map(x=>x.no===no?{...x,budgetEnabled:enabled}:x),budgetHistory:history,updatedAt:at}:{budgetEnabled:enabled,budgetHistory:history,updatedAt:at};
  await commit([{path:P(ctx.orgId).year(leId,fy),fields:fields as unknown as Obj,mask:Object.keys(fields),updateTime:y.doc.updateTime}]);
  return {fy,no,enabled};
 }
});
for (const [type, label, perm] of [
    ['period.open', 'Open periods', 'FIN.calendar.approve'],
    // Reopening a closed period reopens the books: it is a period-end control, approved by the Financial Controller.
    ['period.reopen', 'Reopen closed periods', 'FIN.close.approve'],
    ['period.close', 'Close or lock periods', 'FIN.close.approve'],
] as const) {
    registerHandler(type, {
        label,
        approvePerm: perm,
        apply: async (ctx, req, id) => {
            const p = o(req.payload);
            const nos=(Array.isArray(p.nos) ? (p.nos as unknown[]) : []).map(Number);
            if(type==='period.close'&&str(p.to)==='closed'){
                // Refresh the close routines at approval so evidence is current; the approval authorizes them.
                const ledger=await import('./finLedger');
                for(const no of [...nos].sort((a,b)=>a-b)){
                    const failures=await ledger.preparePeriodCloseRoutines(ctx,str(req.leId),Number(p.fy),[no],newRequestMemo(),undefined,true);
                    if(failures[no]?.length)throw new HttpError(409,'P'+String(no).padStart(2,'0')+': '+failures[no].join(' '));
                }
            }
            return applyPeriods(ctx, str(req.leId), Number(p.fy), nos, str(p.to), id);
        },
    });
}

/** A chart of accounts entry built from the MEMS GL master (all parameters kept). */
function chartFields(leId: string, a: Obj, makerUid: string, ctx: OrgContext): Obj {
    return {
        leId,
        code: str(a.code),
        name: str(a.name),
        description: str(a.description),
        classCode: str(a.classCode),
        className: str(a.className),
        categoryCode: str(a.categoryCode),
        categoryName: str(a.categoryName),
        groupCode: str(a.groupCode),
        groupName: str(a.groupName),
        normalBalance: normalOf(a),
        accountType: str(a.accountType),
        accountRole: str(a.accountRole),
        postingMode: str(a.postingMode),
        statement: statementOf(a),
        postable: postableOf(a),
        industryScope:str(a.industryScope)||'COMMON',industryCodes:strs(a.industryCodes),
        params: objs(a.params) as unknown as Obj,
        status: 'active',
        hasPostings: false,
        adoptedBy: makerUid,
        approvedBy: ctx.uid,
        adoptedAt: nowIso(),
        version: 1,
    };
}

/** Master parameters that mark a control (core) account of the MEMS GL master. */
const CORE_RX = /(control|system|core|reconcil|automatic|auto[-_ ]?post|retained|clearing|suspense|gr\/?ir|tax|vat)/i;
export function masterCore(a: Obj): boolean {
    if (CORE_RX.test(`${str(a.accountRole)} ${str(a.postingMode)}`)) return true;
    return objs(a.params).some((x) => /^(core|is_?core|control|is_?control|system|is_?system)$/i.test(str(x.key)) && /^(true|yes|y|1)$/i.test(str(x.value)));
}
/**
 * Core accounts of a legal entity and why they are core: in the account mapping, used by a tax rate, holding journal
 * postings, or a control account in the MEMS GL master. A core account can never be removed from the chart or blocked.
 */
async function coreAccounts(orgId: string, leId: string, chart: Map<string, Account>, map: Mapping): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const taxes = await getDoc(P(orgId).taxes(leId));
    for (const r of objs(taxes?.data.regimes)) for (const x of objs(r.rates)) for (const g of [str(x.purchaseGl), str(x.saleGl)]) if (g && !out.has(g)) out.set(g, `used by tax ${str(r.code)} ${str(x.code)}`.trim());
    for (const [role, c] of Object.entries(map.roles)) if (c) out.set(c, `mapped as ${ROLES.find((r) => r.code === role)?.label ?? role}`);
    for (const v of Object.values(map.byCategory)) for (const c of [v.INVENTORY, v.CONSUMPTION]) if (c && !out.has(c)) out.set(c, 'mapped for a material category');
    for (const a of chart.values()) {
        if (out.has(a.code)) continue;
        if (a.hasPostings) out.set(a.code, 'has journal postings');
        else if (masterCore(a.doc.data as unknown as Obj)) out.set(a.code, 'control account in the MEMS GL master');
    }
    return out;
}

registerHandler('coa.change', {
    label: 'Chart of accounts change',
    approvePerm: 'FIN.gl.approve',
    apply:async()=>{throw new HttpError(409,'Entity GL adoption has been retired. Use organization GL adoption.');},
});


/** Finance reads the controlled maintenance-type metadata used during Work Assessment. */
async function maintenanceFinancialTypes():Promise<Array<{code:string;label:string}>>{
    const configured=await getDoc('module_workspaces/MNT/metadata/maintenanceTypes');
    const fallback=DEFAULT_MODULE_METADATA.MNT.find(x=>x.key==='maintenanceTypes')?.items??[];
    // The system-only break-in type is not a work-order picker option, but it is a valid accounting strategy.
    const source:unknown[]=Array.isArray(configured?.data.items)?configured.data.items:fallback;
    const items:unknown[]=[...source.filter(x=>!x||typeof x!=='object'||Array.isArray(x)||str((x as Record<string,unknown>).code)!=='MAI-016'),{code:'MAI-016',label:'Break-in Maintenance',active:true,selectable:true}];
    return items.filter((x):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x))
        .map(x=>({code:str(x.code),label:str(x.label),enabled:x.active!==false&&x.selectable!==false}))
        .filter(x=>x.code&&x.enabled)
        .map(({code,label})=>({code,label}));
}

function readMapping(raw: Obj): { roles: Record<string, string>; byCategory: Record<string, Obj>; rules: AccountRule[] } {
    const roles: Record<string, string> = {};
    for (const r of ROLES) {
        const v = str(o(raw.roles)[r.code]);
        if (v) roles[r.code] = v;
    }
    const byCategory: Record<string, Obj> = {};
    for (const [k, v] of Object.entries(o(raw.byCategory)).slice(0, 200)) {
        const inv = str(o(v).INVENTORY);
        const con = str(o(v).CONSUMPTION);
        if (inv || con) byCategory[k.slice(0, 60)] = { INVENTORY: inv, CONSUMPTION: con };
    }
    let rules:AccountRule[];
    try {rules=validateRuleDraft(raw.rules??[]);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid account rules');}
    return { roles, byCategory, rules };
}
/** Every category Procurement adopted, of materials, services and assets. */
async function purchaseCategories(orgId: string): Promise<Array<{ code: string; name: string }>> {
    const { adopted } = await import('./procurementSetup'), label = { material: 'Material', service: 'Service', asset: 'Asset' } as const;
    return (await Promise.all((['material', 'service', 'asset'] as const).map(async (k) => (await adopted(orgId, k)).categories.map((c) => ({ code: c.code, name: `${c.name} (${label[k].toLowerCase()})` }))))).flat();
}
async function mappingProblems(orgId: string, leId: string, m: ReturnType<typeof readMapping>): Promise<string[]> {
    const chart = await chartOf(orgId, leId);
    const [entity,units,categories,mntTypes]=await Promise.all([entityOf(orgId,leId),unitsOf(orgId),materialCategories(),maintenanceFinancialTypes()]);
    const validCategories=new Set(categories.map(c=>c.code)),bought=new Set((await purchaseCategories(orgId)).map(c=>c.code)),reserved=systemAccounts(m as unknown as Mapping);
    const validMaintenanceTypes=new Set(mntTypes.map(t=>t.code));
    const out: string[] = [];
    for(const rule of m.rules){
        if(rule.event==='PUR_LINE'){
            if(rule.categoryCode&&!bought.has(rule.categoryCode))out.push(`Purchase account: category ${rule.categoryCode} is not adopted in Procurement setup.`);
            const a=chart.get(rule.account);
            if(!a||a.status!=='active'||!a.postable)out.push(`Purchase account: ${rule.account} is not an active posting account of this legal entity.`);
            else if(reserved.has(rule.account))out.push(`Purchase account: ${rule.account} is reserved for system postings. Choose the expense or project account the purchase is charged to.`);
        }else if(rule.categoryCode&&!validCategories.has(rule.categoryCode))out.push(`Rule ${rule.id}: unknown material category ${rule.categoryCode}.`);
        if(rule.maintenanceTypeCode&&!validMaintenanceTypes.has(rule.maintenanceTypeCode))out.push(`Rule ${rule.id}: unknown registered maintenance type ${rule.maintenanceTypeCode}.`);
        if(rule.costCenterId){const cc=units.get(rule.costCenterId);
            if(!cc || cc.level!=='cost_center' || leOf(units,cc.id)?.id!==leId)out.push(`Rule ${rule.id}: cost center is not part of this legal entity.`);
        }
    }
    const check = (code: string, statement: 'BS' | 'PL', what: string) => {
        const a = chart.get(code);
        if (!a) out.push(`${what}: ${code} is not in the approved chart.`);
        else if (a.status !== 'active') out.push(`${what}: ${code} is ${a.status}.`);
        else if (!a.postable) out.push(`${what}: ${code} is a heading.`);
        else if (a.statement !== statement) out.push(`${what}: ${code} is a ${a.statement === 'BS' ? 'balance sheet' : 'profit and loss'} account; this role needs a ${statement === 'BS' ? 'balance sheet' : 'profit and loss'} account.`);
    };
    for (const r of ROLES) if (m.roles[r.code]) check(m.roles[r.code], r.statement, r.label);
    for(const rule of m.rules){
        const def=ROLES.find(r=>r.code===rule.role);
        if(def)check(rule.account,def.statement,`Transaction ${rule.event}, ${rule.role}`);
    }
    for (const [k, v] of Object.entries(m.byCategory)) {
        if (str(v.INVENTORY)) check(str(v.INVENTORY), 'BS', `Inventory for category ${k}`);
        if (str(v.CONSUMPTION)) check(str(v.CONSUMPTION), 'PL', `Consumption for category ${k}`);
    }
    return out;
}
registerHandler('mapping.save', {
    label: 'Account mapping',
    approvePerm: 'FIN.mapping.approve',
    apply: async (ctx, req) => {
        const leId = str(req.leId);
        const payload = o(req.payload);
        const m = readMapping(o(payload.mapping));
        const problems = await mappingProblems(ctx.orgId, leId, m);
        if (problems.length) throw new HttpError(409, problems.join(' '));
        const cur = await mappingOf(ctx.orgId, leId);
        const path = P(ctx.orgId).mapping(leId);
        const versioned = payload.expectedVersion !== undefined;
        const stored = versioned ? await getDoc(path) : null;
        // A retry after the mapping was written but the request status was not must not apply it twice.
        if (versioned && str(req.id) && str(stored?.data.mappingRequestId) === str(req.id) && Number(stored?.data.version) === Number(payload.expectedVersion) + 1) {
            if (!isDeepStrictEqual(readMapping(o(stored?.data)), m)) throw new HttpError(409, 'The recorded mapping no longer matches this request. Review it before retrying.');
            return { version: cur.version };
        }
        if (versioned && (Number(payload.expectedVersion) !== cur.version || Number(payload.expectedVersion) !== (Number(stored?.data.version) || 0))) throw new HttpError(409, 'The approved account mapping changed after this request was made. Withdraw it and propose the change again.');
        const written = await writeDoc(path, { leId, roles: m.roles, byCategory: m.byCategory as unknown as Fields, rules: m.rules as unknown as Fields[keyof Fields], version: cur.version + 1, approvedBy: ctx.uid, approvedAt: nowIso(), proposedBy: str(req.makerUid), ...(versioned ? { mappingRequestId: str(req.id) } : {}) } as unknown as Fields, versioned ? stored ? { updateTime: stored.updateTime } : { exists: false } : undefined);
        if (!written) throw new HttpError(409, 'The approved account mapping changed while this request was being approved. Propose it again.');
        return { version: cur.version + 1 };
    },
});

function readTaxes(raw: unknown): Obj[] {
    const regimes = objs(raw).slice(0, 30);
    const codes = new Set<string>();
    return regimes.map((r, i) => {
        const at = `Tax regime ${i + 1}`;
        const code = str(r.code).trim().toUpperCase();
        if (!/^[A-Z0-9_]{2,12}$/.test(code)) throw new HttpError(400, `${at}: code of 2 to 12 letters or digits.`);
        if (codes.has(code)) throw new HttpError(400, `${at}: code ${code} is used twice.`);
        codes.add(code);
        const name = oneLine(r.name, 80);
        if (name.length < 3) throw new HttpError(400, `${at}: give a name.`);
        const kind = str(r.kind);
        if (!TAX_KINDS[kind]) throw new HttpError(400, `${at}: choose the kind of tax.`);
        const appliesTo = strs(r.appliesTo).filter((x) => ['purchase', 'sale'].includes(x));
        if (!appliesTo.length) throw new HttpError(400, `${at}: choose whether it applies to purchases, sales or both.`);
        const rateCodes = new Set<string>();
        const rates = objs(r.rates).slice(0, 20).map((x, k) => {
            const rat = `${at}, rate ${k + 1}`;
            const rc = str(x.code).trim().toUpperCase();
            if (!/^[A-Z0-9_]{2,16}$/.test(rc) || rateCodes.has(rc)) throw new HttpError(400, `${rat}: a unique code of 2 to 16 letters or digits.`);
            rateCodes.add(rc);
            const rate = Number(x.rate);
            if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new HttpError(400, `${rat}: the rate must be 0 to 100 percent.`);
            const validFrom = str(x.validFrom);
            const validTo = str(x.validTo);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || (validTo && (!/^\d{4}-\d{2}-\d{2}$/.test(validTo) || validTo < validFrom))) throw new HttpError(400, `${rat}: enter the date it applies from (and, if it ends, the date it ends, after the start).`);
            const purchaseGl = str(x.purchaseGl);
            const saleGl = str(x.saleGl);
            if (appliesTo.includes('purchase') && x.recoverable !== false && !purchaseGl) throw new HttpError(400, `${rat}: choose the GL account for purchases.`);
            if (appliesTo.includes('sale') && !saleGl) throw new HttpError(400, `${rat}: choose the GL account for sales.`);
            return { code: rc, name: oneLine(x.name, 60) || rc, rate: Math.round(rate * 1000) / 1000, validFrom, validTo, purchaseGl: appliesTo.includes('purchase') ? purchaseGl : '', saleGl: appliesTo.includes('sale') ? saleGl : '', recoverable: x.recoverable !== false };
        });
        if (!rates.length) throw new HttpError(400, `${at}: add at least one rate.`);
        return { code, name, kind, onTop: r.onTop === true, covers: strs(r.covers).filter((x) => x in COVERS), authority: oneLine(r.authority, 80), registrationNo: oneLine(r.registrationNo, 40), appliesTo, rates, active: r.active !== false };
    });
}
registerHandler('tax.save', {
    label: 'Taxes',
    approvePerm: 'FIN.tax.approve',
    apply: async (ctx, req) => {
        const leId = str(req.leId);
        const regimes = readTaxes(o(req.payload).regimes);
        const [chart, cur] = await Promise.all([chartOf(ctx.orgId, leId), getDoc(P(ctx.orgId).taxes(leId))]);
        for (const r of regimes) {
            for (const x of objs(r.rates)) {
                for (const g of [str(x.purchaseGl), str(x.saleGl)].filter(Boolean)) {
                    const a = chart.get(g);
                    if (!a || a.status !== 'active' || !a.postable || a.statement !== 'BS') throw new HttpError(409, `${str(r.code)} ${str(x.code)}: ${g} must be an active balance sheet account in the chart.`);
                }
            }
        }
        // A rate that has been approved is never deleted: it is ended with a date, so history stays explainable.
        for (const old of objs(cur?.data.regimes)) {
            const now = regimes.find((r) => str(r.code) === str(old.code));
            for (const or of objs(old.rates)) if (!now || !objs(now.rates).some((x) => str(x.code) === str(or.code))) throw new HttpError(409, `Rate ${str(old.code)} ${str(or.code)} was approved before; end it with a date instead of removing it.`);
        }
        const version = (Number(cur?.data.version) || 0) + 1;
        await writeDoc(P(ctx.orgId).taxes(leId), { leId, regimes: regimes as unknown as Fields[keyof Fields], version, approvedBy: ctx.uid, approvedAt: nowIso() } as unknown as Fields);
        return { version };
    },
});

const TXN_CODE_RE = /^[A-Z]{2,4}-[A-Z0-9]{3,4}-[A-Z0-9]{2,4}$/;
async function ccGlEligibility(orgId:string,leId:string){
 const [chart,entity,master,orgBudget,map]=await Promise.all([chartOf(orgId,leId),entityOf(orgId,leId),glMaster(),organizationBudgetGlCodes(orgId),mappingOf(orgId,leId)]);
 if(!master)throw new HttpError(409,'MEMS GL master is unavailable.');
 const orgCodes=new Set((await orgGlCatalogue(orgId,master)).accounts.map(a=>str(a.code)));
 const sys=systemAccounts(map);
 const accounts=[...chart.values()].filter(a=>a.status==='active'&&a.postable&&orgCodes.has(a.code));
 const eligible=new Set(accounts.map(a=>a.code));
 const budget=effectiveOrgBudgetEligibility(eligible,orgBudget);
 return {accounts,eligible,budget,sys,budgetInherited:orgBudget.length===0};
}
registerHandler('cc.config', {
    label: 'Cost center finance settings',
    approvePerm: 'FIN.cc.approve',
    apply: async (ctx, req) => {
        const leId = str(req.leId);
        const p = o(req.payload);
        const ccId = str(p.ccId);
        const units = await unitsOf(ctx.orgId);
        const cc = units.get(ccId);
        if (!cc || cc.level !== 'cost_center' || leOf(units, ccId)?.id !== leId) throw new HttpError(409, 'The cost center is not in this legal entity.');
        const status = str(p.status);
        if (!CC_STATUS[status]) throw new HttpError(400, 'Unknown cost center status.');
        const cur=await getDoc(P(ctx.orgId).cc(ccId));
        const version=(Number(cur?.data.version)||0)+1;
        const explicit=p.glConfigured===true;
        const allowed=strs(p.allowedGl);
        const oldConfigured=cur?.data.glConfigured===true;
        if(!explicit)throw new HttpError(409,'Legacy cost center adoption is retired. Submit an explicit GL selection.');
        if(explicit&&Number(p.expectedVersion)!==version-1)throw new HttpError(409,'Cost center configuration changed. Reload and resubmit.');
        let budgetGl=strs(cur?.data.budgetGl);
        if(explicit){
            const scope=await scopeOf(ctx);
            if(!permAt(ctx,'FIN.cc.approve',ccId,units,scope))throw new HttpError(403,'Cost center approval authority required.');
            const eligibility=await ccGlEligibility(ctx.orgId,leId);
            try{budgetGl=validateCcGlSelection(allowed,strs(p.budgetGl),eligibility.eligible,eligibility.budget).budgetGl;}catch(e){throw new HttpError(409,(e as Error).message);}
        }else{
            const chart=await chartOf(ctx.orgId,leId),entity=await entityOf(ctx.orgId,leId);
            for(const g of allowed){const a=chart.get(g);if(!a||a.status!=='active'||!a.postable)throw new HttpError(409,g+' is no longer eligible.');}
        }
        const txnOff=Array.isArray(p.txnOff)?strs(p.txnOff).filter(c=>TXN_CODE_RE.test(c)):strs(cur?.data.txnOff);
        const fields={leId,ccId,status,allowedGl:allowed,glConfigured:explicit,budgetGl,txnOff,importedFrom:str(p.importedFrom),version,approvedBy:ctx.uid,approvedAt:nowIso(),proposedBy:str(req.makerUid)};
        await commit([{path:P(ctx.orgId).cc(ccId),fields,...(cur?{updateTime:cur.updateTime}:{exists:false})}]);
        return { version };
    },
});

registerHandler('coa.scope', {
    label: 'Legal entity approved GL account scope',
    approvePerm: 'FIN.gl.approve',
    apply:async()=>{throw new HttpError(409,'Entity GL adoption has been retired. Use organization GL adoption.');},
});



// Organization baseline is a planning master; existing entity posting authority is preserved.
async function orgGlAccess(ctx:OrgContext,permission:string){
 const [units,scope]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
 const entities=visibleEntities(units,scope);
 return {units,scope,entities,allowed:isSuper(ctx)||(scope.all&&entities.length>0&&entities.every(le=>permAt(ctx,permission,le.id,units,scope)))};
}
const orgGlRows=(master:NonNullable<Awaited<ReturnType<typeof glMaster>>>):GlRow[]=>master.accounts.map(a=>({code:str(a.code),name:str(a.name),classCode:str(a.classCode),className:str(a.className),categoryCode:str(a.categoryCode),categoryName:str(a.categoryName),groupCode:str(a.groupCode),groupName:str(a.groupName),postable:postableOf(a),usedInBudget:a.usedInBudget===true}));
async function checkedOrgGl(ctx:OrgContext,raw:Obj){
 const [master,prior]=await Promise.all([glMaster(),orgGlSelection(ctx.orgId)]);
 if(!master)throw new HttpError(409,'MEMS GL master is unavailable.');
 if(Number(raw.expectedVersion)!==prior.version||str(raw.masterVersion)!==master.version)throw new HttpError(409,'The GL baseline or master changed. Reload and propose again.');
 const candidate={excluded:raw.excluded,locals:raw.locals,budget:raw.budget} as GlSelection;
 let selection:GlSelection;
 try{selection=validateOrgGl(orgGlRows(master),candidate,prior);}catch(e){throw new HttpError(400,(e as Error).message);}
 const known=new Set(prior.locals.map(l=>l.code));
 const created=selection.locals.filter(l=>!known.has(l.code));
 if(created.length){
  const used=new Set((await listDocs(P(ctx.orgId).accounts)).map(d=>str(d.data.code)));
  for(const l of created)if(used.has(l.code))throw new HttpError(409,'Local GL code already exists in a legal entity: '+l.code);
 }
 return {master,prior,selection};
}
registerHandler('coa.org.baseline',{
 label:'Organization GL baseline',approvePerm:'FIN.gl.approve',
 apply:async(ctx,req,id)=>{
  if(!(await orgGlAccess(ctx,'FIN.gl.approve')).allowed)throw new HttpError(403,'Organization-wide GL approval authority required.');
  const existing=await orgGlSelection(ctx.orgId);
  if(str(existing.doc?.data.approvalRef)===id)return {version:existing.version};
  const {master,prior,selection}=await checkedOrgGl(ctx,o(req.payload));
  const fields={...selection,version:prior.version+1,masterVersion:master.version,approvedBy:ctx.uid,approvedAt:nowIso(),approvalRef:id,makerUid:str(req.makerUid)};
  await commit([{path:orgGlPath(ctx.orgId),fields,...(prior.doc?{updateTime:prior.doc.updateTime}:{exists:false})},{path:orgGlPath(ctx.orgId)+'_v'+fields.version,fields,exists:false}]);
  return {version:fields.version};
 }
});

// ===== Routes =====

export const finRoutes = {
    'POST /api/org/fin/budget-draft/options': [fin('org.fin.budget-draft.options',budgetDraftOptions)],
    'POST /api/org/fin/budget-draft/accounts': [fin('org.fin.budget-draft.accounts',budgetDraftAccounts)],
    'POST /api/org/fin/budget-draft/get': [fin('org.fin.budget-draft.get',budgetDraftGet)],
    'POST /api/org/fin/budget-draft/save': [fin('org.fin.budget-draft.save',budgetDraftSave)],
    // Legal entities the person can work with in finance, with their finance status and what they may do there.
    'POST /api/org/fin/entities': [
        fin('org.fin.entities', async (ctx) => {
            const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]);
            const out: Obj[] = [];
            for (const le of visibleEntities(units, scope)) {
                const e: Env = { units, scope, le };
                const f = flags(ctx, e);
                const owned = ownedCostCenters(units, ctx.me);
                const ownsHere = Array.from(owned).some((c) => leOf(units, c)?.id === le.id);
                if (!Object.values(f).some(Boolean) && !ownsHere) continue;
                const ent = await entityOf(ctx.orgId, le.id);
                out.push({ id: le.id, code: le.code, name: le.name, nodeCurrency: str(le.attributes.currencyCode), status: ent.status, statusLabel: LE_STATUS[ent.status] ?? ent.status, functionalCurrency: ent.functionalCurrency || str(le.attributes.currencyCode), goLiveAt: ent.goLiveAt, settingsApproved: !!ent.settings, can: f, ownsCostCenters: ownsHere });
            }
            return { entities: out };
        }),
    ],

    // ----- Setup -----

    'POST /api/org/fin/setup/get': [
        fin('org.fin.setup.get', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const [ent, authority, pending, problems] = await Promise.all([entityOf(ctx.orgId, e.le.id), getAuthority(ctx.orgId), pendingFor(ctx, e.le.id, ['setup.save', 'le.status']), goLiveIssues(ctx, e.le.id, e.units)]);
            const startMeta = str(e.le.attributes.fiscalYearStart);
            return {
                le: { id: e.le.id, code: e.le.code, name: e.le.name, nodeCurrency: str(e.le.attributes.currencyCode), fiscalYearStart: startMeta },
                status: ent.status,
                statusLabel: LE_STATUS[ent.status] ?? ent.status,
                statusHistory: objs(ent.doc?.data.statusHistory),
                functionalCurrency: ent.functionalCurrency,
                goLiveAt: ent.goLiveAt,
                settings: ent.settings,
                settingsVersion: ent.settingsVersion,
                calendarRules:ruleLibrary(ent.doc?.data.calendarRuleLibrary,ent.settings),
                settingsApprovedAt: str(ent.doc?.data.settingsApprovedAt),
                defaults: DEFAULT_SETTINGS,
                calendarTypes: CAL_TYPES.map((c) => ({ code: c.code, label: c.label, note: c.note })),
                weekdays: WEEKDAYS,
                levels: authority.levels.map((l) => ({ code: l.code, title: l.title, mapped: !!l.positionCode })),
                statuses: LE_STATUS,
                goLiveProblems: problems.map(p=>p.message),
                goLiveIssues: problems,
                canOverrideReadiness: financeTestOverride(ctx)&&may(ctx,e,'FIN.setup.manage')&&!problems.some(p=>p.path==='hr/HR04'),
                goLiveOverrideHistory: objs(ent.doc?.data.goLiveOverrideHistory),
                pending,
                can: flags(ctx, e),
            };
        }),
    ],
    'POST /api/org/fin/setup/propose': [
        fin('org.fin.setup.propose', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.setup.manage', 'Changing finance setup');
            const settings = readSettings(ctx.body.settings);
            const reason = reasonOf(ctx.body);
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the calendar settings match your financial policy.');
            const type = CAL_TYPES.find((c) => c.code === settings.calendarType)!;
            return createRequest(ctx, {
                leId: e.le.id,
                type: 'setup.save',
                title: `Finance setup for ${e.le.code}`,
                summary: `${type.label}; year starts ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][settings.yearStartMonth - 1]}; named by the year it ${settings.yearNaming}s in${type.weeks ? `; weeks end on ${WEEKDAYS[settings.weekEndDay]}, year ends on the ${settings.yearEndRule} ${WEEKDAYS[settings.weekEndDay]} to the month end` : ''}; ${settings.specialPeriods} year-end adjustment period; ${settings.authority.length} approval bands.`,
                payload: { settings: settings as unknown as Obj, ...(ctx.body.expectedVersion!==undefined?{expectedVersion:Number(ctx.body.expectedVersion)}:{}) },
                reason,
                scopeKey: `setup_${e.le.id}`,
            });
        }),
    ],
    'POST /api/org/fin/setup/calendar-rule/simulate': [fin('org.fin.setup.calendar-rule.simulate',async ctx=>{
     const e=await env(ctx,ctx.body.leId);needView(ctx,e);
     const fy=Number(ctx.body.fy);
     if(!Number.isInteger(fy)||fy<1900||fy>2200)throw new HttpError(400,'Choose a financial year between 1900 and 2200.');
     const [ent,years]=await Promise.all([entityOf(ctx.orgId,e.le.id),yearsOf(ctx.orgId,e.le.id)]);
     const settings=readSettings({...o(ctx.body.config),authority:ent.settings?.authority??DEFAULT_SETTINGS.authority});
     const result=buildYear(fy,settings,null);
     let continuity='';let connected=null;
     try{connected=buildFor(years,fy,settings);}catch(err){continuity=(err as Error).message;}
     const existing=years.find(y=>y.fy===fy&&y.status!=='draft');
     return {...result,connected,continuity,existing:existing?{start:existing.start,end:existing.end}:null};
    })],
    'POST /api/org/fin/setup/calendar-rule/propose': [fin('org.fin.setup.calendar-rule.propose',async ctx=>{
     const e=await env(ctx,ctx.body.leId);need(ctx,e,'FIN.setup.manage','Changing calendar rules');
     const ent=await entityOf(ctx.orgId,e.le.id);
     if(Number(ctx.body.expectedVersion)!==ent.settingsVersion)throw new HttpError(409,'Finance settings changed. Reload and resubmit.');
     const current=ruleLibrary(ent.doc?.data.calendarRuleLibrary,ent.settings);
     const r={id:str(ctx.body.id),name:str(ctx.body.name),config:o(ctx.body.config),makeDefault:ctx.body.makeDefault===true};
     const proposed=updateRule(current,r,ent.settings?.authority??DEFAULT_SETTINGS.authority);
     const active=proposed.rules.find(x=>x.id===proposed.defaultId)!;
     const settings=readSettings({...active.config,authority:ent.settings?.authority??DEFAULT_SETTINGS.authority});
     if(!ent.settings||JSON.stringify(calendarConfig(ent.settings))!==JSON.stringify(active.config)){
      const years=await yearsOf(ctx.orgId,e.le.id),initialized=years.filter(y=>y.status!=='draft');
      if(initialized.length)buildFor(years,Math.max(...initialized.map(y=>y.fy))+1,settings);
     }
     return createRequest(ctx,{leId:e.le.id,type:'setup.save',title:'Calendar rule: '+r.name,summary:'Save named calendar rule. Default after approval: '+active.name+'. Existing initialized years remain unchanged.',payload:{settings:settings as unknown as Obj,calendarRule:r as unknown as Obj,expectedVersion:ent.settingsVersion},reason:reasonOf(ctx.body),scopeKey:'setup_'+e.le.id});
    })],
    'POST /api/org/fin/le/status': [
        fin('org.fin.le.status', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.setup.manage', 'Changing the finance status of a legal entity');
            const to = str(ctx.body.to);
            if (!['active', 'posting_blocked', 'closed'].includes(to)) throw new HttpError(400, 'Choose the new status.');
            const reason = reasonOf(ctx.body, 15);
            const payload:Obj={to,...(to==='active'&&ctx.body.overrideReadiness===true?{overrideReadiness:true,acceptedPaths:strs(ctx.body.acceptedPaths)}:{})};
            const deferred=to==='active'?await checkGoLive(ctx,e.le.id,e.units,payload,reason):[];
            return createRequest(ctx, { leId: e.le.id, type: 'le.status', title: `${e.le.code}: ${LE_STATUS[to]}`, summary: `Change the finance status of ${e.le.code} ${e.le.name} to ${LE_STATUS[to]}.`+(deferred.length?' TEST MODE override; deferred: '+deferred.map(x=>x.message).join('; '):''), payload, reason, scopeKey: `lestatus_${e.le.id}` });
        }),
    ],

    // ----- Financial calendar -----

    'POST /api/org/fin/calendar/get': [
        fin('org.fin.calendar.get', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            await advanceFinancePeriods(ctx.orgId,e.le.id);
            const [ent, years, pending] = await Promise.all([entityOf(ctx.orgId, e.le.id), yearsOf(ctx.orgId, e.le.id), pendingFor(ctx, e.le.id, ['year.init', 'period.open', 'period.reopen', 'period.close', 'period.closerun', 'recon.post', 'realloc.post', 'yearend.close','calendar.budget'])]);
            const now = periodAt(years, financeLocalDate(new Date(),ent.settings?.timeZone));
            const cy = new Date().getUTCFullYear();
            const have = new Set(years.map((y) => y.fy));
            const library=ruleLibrary(ent.doc?.data.calendarRuleLibrary,ent.settings),activeRule=library.rules.find(r=>r.id===library.defaultId);
            return {
                defaultRule:activeRule?{id:activeRule.id,name:activeRule.name,version:activeRule.version}:null,
                canResetYear:financeTestOverride(ctx)&&may(ctx,e,'FIN.calendar.manage'),
                settings: ent.settings,
                timeZone:ent.settings?.timeZone??'Africa/Nairobi',
                status: ent.status,
                years: years.map(y=>{
                    let mismatch='';
                    if(y.status!=='draft'&&ent.settings){try{const built=defaultYearPreview(years,y.fy,ent.settings);if(y.start!==built.start||y.end!==built.end||!sameCalendarPeriods(y.periods,built.periods)||str(y.doc.data.calendarType)!==ent.settings.calendarType)mismatch='Period configuration differs from the active default rule.';}catch(err){mismatch=(err as Error).message;}}
                    return {fy:y.fy,label:y.label||'FY '+y.fy,status:y.status,start:y.start,end:y.end,weeks:Number(y.doc.data.weeks)||null,calendarType:str(y.doc.data.calendarType),yearEndJournal:str(y.doc.data.yearEndJournal),ruleId:str(y.doc.data.calendarRuleId),ruleVersion:Number(y.doc.data.calendarRuleVersion)||0,mismatch,budgetEnabled:budgetYearEnabled({budgetEnabled:y.doc.data.budgetEnabled!==false}),budgetHistory:objs(y.doc.data.budgetHistory),periods:y.periods.map(p=>({...p,budgetEnabled:budgetPeriodEnabled(p),statusLabel:PERIOD_STATUS[p.status]??p.status,history:objs(p.history)}))};
                }),
                active: now ? { fy: now.year.fy, no: now.period.no, name: now.period.name, status: now.period.status } : null,
                canAdd: Array.from({ length: 7 }, (_, i) => cy - 1 + i).filter((y) => !have.has(y)),
                periodStatus: PERIOD_STATUS,
                pending,
                can: flags(ctx, e),
            };
        }),
    ],
    'POST /api/org/fin/calendar/year/budget': [fin('org.fin.calendar.year.budget',async ctx=>{
     const e=await env(ctx,ctx.body.leId);need(ctx,e,'FIN.calendar.manage','Managing budget periods');
     const fy=Number(ctx.body.fy),no=Number(ctx.body.no)||0,enabled=ctx.body.enabled;
     if(typeof enabled!=='boolean')throw new HttpError(400,'Select budgeting eligibility.');
     const y=(await yearsOf(ctx.orgId,e.le.id)).find(x=>x.fy===fy);
     if(!y||y.status==='draft'||!y.doc.updateTime)throw new HttpError(409,'Initialize the year first.');
     if(no&&!y.periods.some(p=>p.no===no&&!p.special&&p.status==='future'))throw new HttpError(409,'Choose a future ordinary period.');
     return createRequest(ctx,{leId:e.le.id,type:'calendar.budget',title:'FY '+fy+' budgeting eligibility',summary:(no?'Period '+no:'Entire year')+' — '+(enabled?'enable':'disable')+' budgeting',payload:{fy,no,enabled,yearVersion:y.doc.updateTime},reason:reasonOf(ctx.body),scopeKey:'budget_calendar_'+e.le.id+'_'+fy});
    })],
    'POST /api/org/fin/calendar/year/dependencies': [fin('org.fin.calendar.year.dependencies',async ctx=>{
     const e=await env(ctx,ctx.body.leId);need(ctx,e,'FIN.calendar.manage','Review financial year deletion');
     if(!financeTestOverride(ctx))throw new HttpError(403,'Active development Test Mode Super Admin required.');
     const fy=Number(ctx.body.fy),years=await yearsOf(ctx.orgId,e.le.id),y=years.find(x=>x.fy===fy);
     if(!y||!y.doc.updateTime)throw new HttpError(404,'Financial year not found.');
     const deps=await yearDependencies(ctx.orgId,e.le.id,fy);
     const later=y.status==='draft'?[]:years.filter(x=>x.fy>fy&&x.status!=='draft').map(x=>x.fy);
     const review=forceDeleteYearReview({count:deps.length,allVersioned:deps.every(d=>d.forceDeletable),postingEvidence:!!(y.doc.data.lastPostingAt||y.doc.data.yearEndJournal)||deps.some(d=>['Journals','Ledger balances','Posting keys'].includes(d.category)),laterYears:later});
     return {records:deps.map(({data,path,version,...d})=>d),...review,token:hashKey(JSON.stringify([y.doc.updateTime,calendarDependencyFingerprint(deps),later]))};
    })],
    'POST /api/org/fin/calendar/year/reset': [fin('org.fin.calendar.year.reset',async ctx=>{
     const e=await env(ctx,ctx.body.leId);need(ctx,e,'FIN.calendar.manage','Reset financial year');
     if(!financeTestOverride(ctx))throw new HttpError(403,'Active development Test Mode Super Admin required.');
     const fy=Number(ctx.body.fy),action=str(ctx.body.action),reason=reasonOf(ctx.body,15);
     const force=action==='delete'&&ctx.body.force===true;
     if(!['delete','align'].includes(action)||ctx.body.confirm!==(force?'FORCE DELETE FY '+fy:action==='delete'?'DELETE FY '+fy:'ALIGN FY '+fy))throw new HttpError(400,'Confirm the exact financial year and action.');
     return withLock(ctx.orgId,'calendar_reset_'+e.le.id,async()=>{
      const [ent,years]=await Promise.all([entityOf(ctx.orgId,e.le.id),yearsOf(ctx.orgId,e.le.id)]);
      const y=years.find(x=>x.fy===fy);if(!y||!y.doc.updateTime)throw new HttpError(404,'Financial year not found.');
      if(!force&&(y.doc.data.lastPostingAt||y.doc.data.yearEndJournal))throw new HttpError(409,'Year has posting evidence. Review and use the explicit Test Mode force-delete action.');
      const dependencies=await yearDependencies(ctx.orgId,e.le.id,fy);
      if(force){
       const later=y.status==='draft'?[]:years.filter(x=>x.fy>fy&&x.status!=='draft').map(x=>x.fy);
       const token=hashKey(JSON.stringify([y.doc.updateTime,calendarDependencyFingerprint(dependencies),later]));
       if(ctx.body.dependencyToken!==token)throw new HttpError(409,'Records changed since preview. Refresh the dependency list and confirm again.');
       const review=forceDeleteYearReview({count:dependencies.length,allVersioned:dependencies.every(d=>d.forceDeletable),postingEvidence:!!(y.doc.data.lastPostingAt||y.doc.data.yearEndJournal),laterYears:later});
       if(!review.canForce)throw new HttpError(409,review.blockers.join(' '));
      }else if(dependencies.length)throw new HttpError(409,'Dependent records exist. Review the dependency list and use Force delete where eligible.');
      if(action==='align'&&y.doc.data.budgetDraftTouchedAt)throw new HttpError(409,'Year was used for budget preparation. Delete and recreate the unused test year instead.');
      if(!force&&action==='delete'&&y.status!=='draft'&&years.some(x=>x.fy>fy&&x.status!=='draft'))throw new HttpError(409,'Delete later initialized years first to preserve continuity.');
      const at=nowIso(),root=P(ctx.orgId);
      let change:Write={path:root.year(e.le.id,fy),delete:true,updateTime:y.doc.updateTime};
      if(action==='align'){
       if(y.status==='draft'||!ent.settings)throw new HttpError(409,'Initialize a draft using the approved default rule instead.');
       const built=defaultYearPreview(years,fy,ent.settings),library=ruleLibrary(ent.doc?.data.calendarRuleLibrary,ent.settings);
       const rule=library.rules.find(r=>r.id===library.defaultId)!;
       const fields={...built,calendarType:ent.settings.calendarType,calendarRuleId:rule.id,calendarRuleVersion:rule.version,settingsVersion:ent.settingsVersion,status:'active',updatedAt:at};
       change={path:root.year(e.le.id,fy),fields:fields as unknown as Obj,mask:Object.keys(fields),updateTime:y.doc.updateTime};
      }
      bypass(ctx,'finance.calendar.test_'+(force?'force_delete':action));
      const auditId=hashKey(e.le.id+'|'+fy+'|'+at+'|'+ctx.uid);
      const auditPath=root.root+'/fin_calendar_reset_audit/'+auditId;
      const related:Write[]=force?dependencies.flatMap(d=>[
       {path:d.path,delete:true,updateTime:d.version},
       {path:auditPath+'/records/'+hashKey(d.path),exists:false,fields:{category:d.category,id:d.id,originalPath:d.path,previous:d.data}}
      ]):[];
      await commit([change,{path:auditPath,exists:false,fields:{leId:e.le.id,fy,action:force?'force_delete':action,reason,at,by:ctx.uid,byName:nameOf(ctx.me),priority:'high',testOverride:true,previous:y.doc.data,retainedLaterYears:force?years.filter(x=>x.fy>fy&&x.status!=='draft').map(x=>x.fy):[],operationalRecordsNotReset:force,deletedRecords:force?dependencies.map(d=>({category:d.category,id:d.id})):[]}},...related]);
      await record(ctx,'org.fin.calendar.year.'+(force?'force_delete':action),e.le.code+' FY '+fy,reason);
      return {ok:true,deletedRecords:force?dependencies.length:0};
     });
    })],
    'POST /api/org/fin/calendar/year/add': [
        fin('org.fin.calendar.year.add', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.calendar.manage', 'Adding a financial year');
            const fy = Number(ctx.body.fy);
            const cy = new Date().getUTCFullYear();
            if (!Number.isInteger(fy) || fy < cy - 1 || fy > cy + 5) throw new HttpError(400, `Add a year from ${cy - 1} to ${cy + 5}.`);
            const ok = await writeDoc(P(ctx.orgId).year(e.le.id, fy), { leId: e.le.id, fy, label: `FY ${fy}`, status: 'draft', periods: [], createdAt: nowIso(), createdBy: ctx.uid }, { exists: false });
            if (!ok) throw new HttpError(409, `FY ${fy} already exists for ${e.le.code}.`);
            await record(ctx, 'org.fin.calendar.year.add', `${e.le.code} FY ${fy}`, 'Year added; periods are initialised through approval.');
            return { ok: true };
        }),
    ],
    'POST /api/org/fin/calendar/year/preview': [
        fin('org.fin.calendar.year.preview', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const fy = Number(ctx.body.fy);
            const [ent, years] = await Promise.all([entityOf(ctx.orgId, e.le.id), yearsOf(ctx.orgId, e.le.id)]);
            if (!ent.settings) throw new HttpError(409, 'Finance setup must be approved before years can be initialised.');
            const built = buildFor(years, fy, ent.settings);
            const type = CAL_TYPES.find((c) => c.code === ent.settings!.calendarType)!;
            return { ...built, calendarType: type.label, calendarNote: type.note };
        }),
    ],
    'POST /api/org/fin/calendar/year/init': [
        fin('org.fin.calendar.year.init', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.calendar.manage', 'Initialising a financial year');
            const fy = Number(ctx.body.fy);
            const reason = reasonOf(ctx.body);
            if (ctx.body.confirmType !== true || ctx.body.confirmDates !== true) throw new HttpError(400, 'Confirm the calendar type and the period dates.');
            const [ent, years] = await Promise.all([entityOf(ctx.orgId, e.le.id), yearsOf(ctx.orgId, e.le.id)]);
            if (!ent.settings) throw new HttpError(409, 'Finance setup must be approved first.');
            const y = years.find((x) => x.fy === fy);
            if (!y || y.status !== 'draft') throw new HttpError(409, 'Add the year first; it can be initialised once.');
            const built = buildFor(years, fy, ent.settings);
            return createRequest(ctx, {
                leId: e.le.id,
                type: 'year.init',
                title: `${e.le.code} ${built.label}: ${built.periods.length} periods`,
                summary: `${built.start} to ${built.end}${built.weeks ? ` (${built.weeks} weeks)` : ''}. ${built.periods.map((p) => `${p.no}: ${p.start} to ${p.end}`).join('; ')}`,
                payload: { fy, start: built.start, end: built.end, periods: built.periods.map((p) => ({ no: p.no, start: p.start, end: p.end })) as unknown as Obj },
                reason,
                scopeKey: `year_${e.le.id}_${fy}`,
            });
        }),
    ],
    // Open, close, lock or reopen periods. Moving an open period into "closing" (period-end work) and back is immediate.
    'POST /api/org/fin/calendar/period/preview-status': [fin('org.fin.calendar.period.preview-status',async ctx=>{
        const e=await env(ctx,ctx.body.leId),fy=Number(ctx.body.fy),to=str(ctx.body.to);
        if(!['open','reopen','closed','locked'].includes(to))throw new HttpError(400,'Unknown period status.');
        let nos:number[];try{nos=normalizedPeriodSelection(ctx.body.nos)}catch(e){throw new HttpError(400,(e as Error).message)}
        const years=await yearsOf(ctx.orgId,e.le.id),y=years.find(x=>x.fy===fy);
        if(!y||y.status==='draft')throw new HttpError(409,'The financial year is not initialized.');
        need(ctx,e,periodPermission(y,nos,to),'Reviewing period status changes');
        const memo=newRequestMemo();
        if(to==='closed'){
            const order=consecutiveCloseProblem(y.periods,nos);
            if(order)throw new HttpError(409,order);
            const chain=await closeChain(ctx,e.le.id,y,fy,nos,memo,ctx.body.autoResolve!==false);
            return {ready:chain.ready,periods:chain.periods,adjustmentTotal:chain.adjustments.reduce((t,a)=>t+a.totalC,0)/100};
        }
        const byPeriod:Record<number,string[]>={};
        const problems=await periodProblems(ctx.orgId,e.le.id,years,fy,nos,to,byPeriod,memo);
        return {ready:!problems.length,periods:nos.map(no=>({no,name:y.periods.find(p=>p.no===no)?.name??'Period '+no,problems:byPeriod[no]??[]}))};
    })],
    'POST /api/org/fin/calendar/period/status': [
        fin('org.fin.calendar.period.status', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            const fy = Number(ctx.body.fy);
            let nos:number[];try{nos=normalizedPeriodSelection((Array.isArray(ctx.body.nos)?ctx.body.nos:[ctx.body.no]).map(Number))}catch(e){throw new HttpError(400,(e as Error).message)}
            const to = str(ctx.body.to);
            const years = await yearsOf(ctx.orgId, e.le.id);
            const y = years.find((x) => x.fy === fy);
            if (!y || y.status === 'draft') throw new HttpError(409, 'The year is not initialised.');
            if (to === 'closing' || to === 'reopen_from_closing') {
                need(ctx, e, 'FIN.close.run', 'Starting or stopping period-end work');
                if (nos.length !== 1) throw new HttpError(400, 'Choose one period.');
                const p = y.periods.find((x) => x.no === nos[0]);
                if (!p) throw new HttpError(404, 'Period not found.');
                const from = to === 'closing' ? 'open' : 'closing';
                if(to==='reopen_from_closing'&&!canResumeCurrentPeriod(p,financeLocalDate(new Date(),(await entityOf(ctx.orgId,e.le.id)).settings?.timeZone)))throw new HttpError(409,'Only the current normal Transitioning period can resume routine posting. Historical periods use approved period-end corrections.');
                const next = to === 'closing' ? 'closing' : 'open';
                if (p.status !== from) throw new HttpError(409, `${p.name} is ${PERIOD_STATUS[p.status]}.`);
                const reason = reasonOf(ctx.body);
                const at = nowIso();
                const periods = y.periods.map((x) => (x.no === p.no ? { ...x, status: next, history: [...objs(x.history), { at, from, to: next, by: ctx.uid, byName: nameOf(ctx.me), note: reason }] } : x));
                await commit([{ path: P(ctx.orgId).year(e.le.id, fy), fields: { periods: periods as unknown as Obj, updatedAt: at }, mask: ['periods', 'updatedAt'], updateTime: y.doc.updateTime }]);
                await record(ctx, 'org.fin.period.' + (to === 'closing' ? 'closing' : 'reopen'), `${e.le.code} ${y.label} ${p.name}`, reason);
                return { ok: true };
            }
            if (!['open', 'reopen', 'closed', 'locked'].includes(to)) throw new HttpError(400, 'Unknown period status.');
            const reopening=nos.some(no=>reopensClosedPeriod(to,y.periods.find(p=>p.no===no)?.status??''));
            need(ctx, e, periodPermission(y,nos,to), reopening ? 'Reopening closed periods' : to === 'open' ? 'Opening periods' : 'Closing or locking periods');
            const reason = reasonOf(ctx.body);
            const byPeriod:Record<number,string[]>={};
            const memo=newRequestMemo();
            const autoResolve=ctx.body.autoResolve!==false;
            if(to==='closed'){const order=consecutiveCloseProblem(y.periods,nos);if(order)throw new HttpError(409,order);}
            const chain=to==='closed'?await closeChain(ctx,e.le.id,y,fy,nos,memo,autoResolve):null;
            const problems=chain?chain.periods.flatMap(p=>p.problems):await periodProblems(ctx.orgId,e.le.id,years,fy,nos,to,byPeriod,memo);
            if (problems.length) {
                const rows=chain?.periods??nos.map(no=>({no,problems:byPeriod[no]??[],name:y.periods.find(x=>x.no===no)?.name??'Period '+no}));
                if(ctx.body.returnReadiness===true)return {ready:false,periods:rows};
                throw new HttpError(409, problems.join(' '));
            }
            // Revalidate the full selection against fresh records before creating an approval.
            if(to==='closed'){
                const finalProblems=await periodProblems(ctx.orgId,e.le.id,await yearsOf(ctx.orgId,e.le.id),fy,nos,to,undefined,memo,autoResolve);
                if(finalProblems.length)throw new HttpError(409,finalProblems.join(' '));
            }
            if(chain&&chain.adjustments.length){
                const names=nos.map(n=>y.periods.find(p=>p.no===n)?.name??String(n));
                const amount=round2(chain.adjustments.reduce((t,a)=>t+a.totalC,0)/100);
                const summary=chain.adjustments.map(a=>'P'+String(a.no).padStart(2,'0')+': '+a.lines.map(l=>`${l.ccCode} ${l.glCode} ${l.diffC>0?'increase':'decrease'} ${(Math.abs(l.diffC)/100).toFixed(2)}`).join(', ')).join('; ');
                return createRequest(ctx,{leId:e.le.id,type:'period.closerun',title:`${e.le.code} ${y.label}: close ${names.join(', ')} with inventory adjustments ${amount}`,summary:`Routines run: starting balances carried forward, inventory reconciled, trial balance recorded. Adjustments on approval: ${summary}`,payload:{fy,nos,to:'closed',adjustments:chain.adjustments.map(a=>({no:a.no,total:a.totalC/100,lines:a.lines.map(l=>({ccId:l.ccId,ccCode:l.ccCode,glCode:l.glCode,diffC:l.diffC}))}))} as unknown as Obj,reason,amount,scopeKey:`period_${e.le.id}_${fy}`});
            }
            const names = nos.map((n) => y.periods.find((p) => p.no === n)?.name ?? String(n));
            return createRequest(ctx, { leId: e.le.id, type: reopening ? 'period.reopen' : to === 'open' ? 'period.open' : 'period.close', title: `${e.le.code} ${y.label}: ${to === 'reopen' ? 'reopen to Transitioning' : to === 'open' ? 'open' : to === 'closed' ? 'close' : 'lock'} ${names.join(', ')}`, summary: `${names.join(', ')} to ${to==='reopen'?'Transitioning':PERIOD_STATUS[to]}.`, payload: { fy, nos, to }, reason, scopeKey: `period_${e.le.id}_${fy}` });
        }),
    ],

    // ----- Chart of accounts -----
    'POST /api/org/fin/chart/org/get': [
        fin('org.fin.chart.org.get',async ctx=>{
            const [master,prior,access]=await Promise.all([glMaster(),orgGlSelection(ctx.orgId),orgGlAccess(ctx,'FIN.gl.manage')]);
            if(!access.allowed&&!access.entities.some(le=>ALL_FIN.some(p=>permAt(ctx,p,le.id,access.units,access.scope))))throw new HttpError(403,'Finance access required.');
            if(!master)throw new HttpError(409,'MEMS GL master is unavailable.');
            const rows=resolveOrgGl(orgGlRows(master),prior);
            const canInspect=access.allowed&&financeTestOverride(ctx);
            let issues:Array<{kind:string;id:string;description:string}>=[],cleanupBlocked='';
            if(canInspect){
              const root=P(ctx.orgId);
              const [entities,ccs,requests]=await Promise.all([listDocs(root.root+'/fin_entities'),listDocs(root.ccs),listDocs(root.requests)]);
              const valid=new Set(rows.filter(r=>r.active&&r.postable).map(r=>r.code));
              issues=legacyGlIssues(entities,ccs,requests,valid,effectiveOrgBudgetEligibility(valid,prior.budget)).map(({kind,id,description})=>({kind,id,description}));
              if(issues.length){
               const [journals,bals,keys,accounts]=await Promise.all([listDocs(root.journals),listDocs(root.bals),listDocs(root.root+'/fin_postkeys'),listDocs(root.accounts)]);
               if(journals.length||bals.length||keys.length||accounts.some(a=>a.data.hasPostings===true)||entities.some(e=>['active','posting_blocked','closed'].includes(str(e.data.status))))cleanupBlocked='Cleanup is unavailable after go-live or when posting evidence exists. Review the affected configuration individually.';
              }
            }
            return {masterVersion:master.version,version:prior.version,master:orgGlRows(master),selection:{excluded:prior.excluded,locals:prior.locals,budget:prior.budget},rows,canEdit:access.allowed,legacyIssues:issues,cleanupBlocked,canClean:canInspect&&issues.length>0&&!cleanupBlocked,approvalRef:str(prior.doc?.data.approvalRef)};
        }),
    ],
    'POST /api/org/fin/chart/org/info': [
        fin('org.fin.chart.org.info',async ctx=>{
            const [units,scope]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
            const ccId=str(ctx.body.ccId),leId=str(ctx.body.leId);
            if(ccId){
                const cc=units.get(ccId);
                if(!cc||cc.level!=='cost_center'||leOf(units,ccId)?.id!==leId)throw new HttpError(404,'Cost center not found.');
                needEntity(units,scope,leId);
                if(!ownedCostCenters(units,ctx.me).has(ccId)&&!ALL_FIN.some(p=>permAt(ctx,p,ccId,units,scope)))throw new HttpError(403,'Cost center finance access required.');
                const f=await ccFinOf(ctx.orgId,ccId);
                if(!permAt(ctx,'FIN.cc.manage',ccId,units,scope)&&!f.allowedGl.includes(str(ctx.body.code)))throw new HttpError(403,'Account is outside this cost center selection.');
            }else if(!isSuper(ctx)&&!visibleEntities(units,scope).some(le=>ALL_FIN.some(p=>permAt(ctx,p,le.id,units,scope))))throw new HttpError(403,'Finance access required.');
            const code=str(ctx.body.code);
            const [master,policy]=await Promise.all([glMaster(),orgGlSelection(ctx.orgId)]);
            if(!master)throw new HttpError(409,'MEMS GL master is unavailable.');
            const local=policy.locals.find(l=>l.code===code);
            const template=local?.templateCode??code;
            const normalized=master.accounts.find(a=>str(a.code)===template);
            if(!normalized)throw new HttpError(404,'GL account not found.');
            const [raw,detail]=await Promise.all([glMasterRawItem(template),glMasterItem(template)]);
            const account={...normalized,...local?.hierarchy,code,name:local?.name??str(normalized.name),statement:statementOf(normalized),postable:postableOf(normalized),normalBalance:normalOf(normalized)};
            const selection={organizationAdopted:local?local.active:!policy.excluded.includes(code),organizationBudgetable:policy.budget.includes(code),source:local?'Organization local account':'MEMS master',templateCode:local?.templateCode??null};
            const costCenter=ccId?await ccFinOf(ctx.orgId,ccId):null;
            return {account,selection,costCenter:costCenter?{configured:costCenter.glConfigured,activated:costCenter.allowedGl.includes(code),budgetable:costCenter.budgetGl.includes(code)}:null,raw,detail};
        }),
    ],
    'POST /api/org/fin/chart/org/clean-setup': [
      fin('org.fin.chart.org.clean-setup',async ctx=>{
        if(!testModeEnvironmentAllowed()||!isSuper(ctx)||ctx.testMode!==true)throw new HttpError(403,'Development test-mode organization super administrator required.');
        if(str(ctx.body.confirm)!=='CLEAN GL SETUP')throw new HttpError(400,'Confirm CLEAN GL SETUP.');
        const reason=reasonOf(ctx.body);
        return withLock(ctx.orgId,'clean_gl_setup',async()=>{
          const root=P(ctx.orgId);
          const [journal,bals,postkeys,accounts,entities,ccs,requests,master]=await Promise.all([
            listDocs(root.journals),listDocs(root.bals),listDocs(root.root+'/fin_postkeys'),listDocs(root.accounts),listDocs(root.root+'/fin_entities'),listDocs(root.ccs),listDocs(root.requests),glMaster()
          ]);
          if(!master)throw new HttpError(409,'GL master unavailable.');
          if(journal.length||bals.length||postkeys.length||accounts.some(a=>a.data.hasPostings===true)||entities.some(e=>['active','posting_blocked','closed'].includes(str(e.data.status))))throw new HttpError(409,'Cleanup requires a pre-go-live organization with no journal, balance, posting key or posted accounts.');
          const {policy,accounts:adopted}=await orgGlCatalogue(ctx.orgId,master);
          const valid=new Set(adopted.filter(postableOf).map(a=>str(a.code)));
          const issues=legacyGlIssues(entities,ccs,requests,valid,effectiveOrgBudgetEligibility(valid,policy.budget));
          const at=nowIso(),writes:Write[]=[];
          for(const issue of issues){
            const d=(issue.kind==='entity'?entities:issue.kind==='cc'?ccs:requests).find(x=>x.id===issue.id)!;
            const fields={...issue.fields,updatedAt:at,...(issue.kind==='cc'?{version:(Number(d.data.version)||0)+1}:issue.kind==='request'?{decidedAt:at,decidedBy:ctx.uid,history:[...objs(d.data.history),{at,by:ctx.uid,byName:nameOf(ctx.me),action:'withdrawn',note:'Legacy GL setup cleanup: '+reason}]}:{})};
            writes.push({path:issue.kind==='entity'?root.entity(d.id):issue.kind==='cc'?root.cc(d.id):root.request(d.id),fields:fields as Obj,mask:Object.keys(fields),updateTime:d.updateTime});
          }
          if(!writes.length)return {writes:0,issues:[]};
          if(writes.length>470)throw new HttpError(409,'Cleanup exceeds the atomic safety limit; split the migration before proceeding.');
          const summary={entities:issues.filter(x=>x.kind==='entity').length,costCenters:issues.filter(x=>x.kind==='cc').length,requests:issues.filter(x=>x.kind==='request').length,writes:writes.length,issues:issues.map(({kind,id,description})=>({kind,id,description}))};
          writes.push({path:root.root+'/fin_org_gl/cleanup_'+Date.now(),fields:{...summary,at,by:ctx.uid,reason},exists:false});
          await commit(writes);
          await record(ctx,'org.fin.gl.clean_setup',ctx.orgId,JSON.stringify(summary)+' '+reason);
          return summary;
        });
      }),
    ],
    'POST /api/org/fin/chart/org/propose': [
        fin('org.fin.chart.org.propose',async ctx=>{
            const access=await orgGlAccess(ctx,'FIN.gl.manage');
            if(!access.allowed)throw new HttpError(403,'Organization-wide GL management authority required.');
            const anchor=access.entities.find(le=>le.status!=='inactive')??access.entities[0];
            if(!anchor)throw new HttpError(409,'The existing Finance approval system requires an organizational legal entity before submitting configuration.');
            const {master,prior,selection}=await checkedOrgGl(ctx,ctx.body);
            return createRequest(ctx,{leId:anchor.id,type:'coa.org.baseline',title:'Organization GL baseline and budget accounts',summary:'Approve organization-wide MEMS adoption, local GL accounts and budget GL eligibility.',payload:{...selection,expectedVersion:prior.version,masterVersion:master.version},reason:reasonOf(ctx.body),scopeKey:'coa_org_baseline'});
        }),
    ],


    'POST /api/org/fin/chart/scope/get': [fin('org.fin.chart.scope.get',async()=>{throw new HttpError(410,'Retired entity GL adoption. Use Finance > GL Accounts > organization adoption.');})],
    'POST /api/org/fin/chart/scope/propose': [fin('org.fin.chart.scope.propose',async()=>{throw new HttpError(410,'Retired entity GL adoption. Use Finance > GL Accounts > organization adoption.');})],
    'POST /api/org/fin/chart/list': [
        fin('org.fin.chart.list', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const [chart, map, ccs, bals, pending] = await Promise.all([chartOf(ctx.orgId, e.le.id), mappingOf(ctx.orgId, e.le.id), listDocs(P(ctx.orgId).ccs), runQuery({ from: [{ collectionId: 'fin_bal' }], where: fieldEq('leId', e.le.id) }, `organizations/${ctx.orgId}`), pendingFor(ctx, e.le.id, ['coa.change', 'mapping.save'])]);
            const years = await yearsOf(ctx.orgId, e.le.id);
            const cur = periodAt(years, today())?.year.fy ?? new Date().getUTCFullYear();
            const balance = new Map<string, number>();
            for (const b of bals) {
                const code = str(b.data.glCode);
                const a = chart.get(code);
                if (!a) continue;
                if (a.statement === 'PL' && Number(b.data.fy) !== cur) continue;
                balance.set(code, (balance.get(code) ?? 0) + ((Number(b.data.drC) || 0) - (Number(b.data.crC) || 0)));
            }
            const roleOf = new Map<string, string[]>();
            for (const [r, c] of Object.entries(map.roles)) roleOf.set(c, [...(roleOf.get(c) ?? []), r]);
            const core = await coreAccounts(ctx.orgId, e.le.id, chart, map);
            const restricted = new Map<string, number>();
            for (const c of ccs) if (str(c.data.leId) === e.le.id) for (const g of strs(c.data.allowedGl)) restricted.set(g, (restricted.get(g) ?? 0) + 1);
            return {
                accounts: Array.from(chart.values())
                    .sort((a, b) => a.code.localeCompare(b.code))
                    .map((a) => ({ code: a.code, name: a.name, className: a.className, categoryName: a.categoryName, groupName: a.groupName, statement: a.statement, normalBalance: a.normalBalance, accountType: a.accountType, postable: a.postable, status: a.status, hasPostings: a.hasPostings, roles: roleOf.get(a.code) ?? [], core: core.get(a.code) ?? '', ccLists: restricted.get(a.code) ?? 0, balance: (balance.get(a.code) ?? 0) / 100 })),
                fy: cur,
                pending,
                can: flags(ctx, e),
            };
        }),
    ],
    'POST /api/org/fin/chart/account': [
        fin('org.fin.chart.account', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const code = str(ctx.body.code);
            const chart = await chartOf(ctx.orgId, e.le.id);
            const a = chart.get(code);
            let master: unknown = null;
            try {
                master = await glMasterItem(code);
            } catch {
                master = null;
            }
            if (!a && !master) throw new HttpError(404, 'Account not found.');
            const map = await mappingOf(ctx.orgId, e.le.id);
            const core = a ? (await coreAccounts(ctx.orgId, e.le.id, chart, map)).get(code) ?? '' : '';
            const bals = a ? await runQuery({ from: [{ collectionId: 'fin_bal' }], where: { compositeFilter: { op: 'AND', filters: [fieldEq('leId', e.le.id), fieldEq('glCode', code)] } } }, `organizations/${ctx.orgId}`) : [];
            const byPeriod = new Map<string, { fy: number; period: number; dr: number; cr: number }>();
            for (const b of bals) {
                const k = `${b.data.fy}-${b.data.period}`;
                const x = byPeriod.get(k) ?? { fy: Number(b.data.fy), period: Number(b.data.period), dr: 0, cr: 0 };
                x.dr += Number(b.data.drC) || 0;
                x.cr += Number(b.data.crC) || 0;
                byPeriod.set(k, x);
            }
            return {
                chart: a ? { ...a.doc.data, status:a.status, doc: undefined } : null,
                inChart: !!a,
                core,
                master,
                roles: Object.entries(map.roles).filter(([, c]) => c === code).map(([r]) => ROLES.find((x) => x.code === r)?.label ?? r),
                periods: Array.from(byPeriod.values()).sort((x, y) => x.fy - y.fy || x.period - y.period).map((x) => ({ ...x, dr: x.dr / 100, cr: x.cr / 100 })),
            };
        }),
    ],
    // The MEMS GL account master, to browse and pick accounts to adopt.
    'POST /api/org/fin/chart/master': [
        fin('org.fin.chart.master', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const [m, chart, organization] = await Promise.all([glMaster(), chartOf(ctx.orgId, e.le.id),getDoc('organizations/'+ctx.orgId)]);
            if (!m) throw new HttpError(409, 'MEMS has not loaded the GL account master yet.');
            return {
                version: m.version,
                classes: m.classes,
                categories: m.categories,
                groups: m.groups,
                accounts: m.accounts.map((a) => ({ code: str(a.code), name: str(a.name), description: str(a.description), classCode: str(a.classCode), categoryCode: str(a.categoryCode), groupCode: str(a.groupCode), normalBalance: str(a.normalBalance), accountType: str(a.accountType), postingMode: str(a.postingMode), statement: statementOf(a as Obj), postable: postableOf(a as Obj), core: masterCore(a as Obj), adopted: chart.get(str(a.code))?.status ?? '', ...industryAdoptionRecommendation(a as {industryScope?:string;industryCodes?:string[]},str(organization?.data.industry)) })),
            };
        }),
    ],
    'POST /api/org/fin/chart/propose': [fin('org.fin.chart.propose',async()=>{throw new HttpError(410,'Retired entity GL adoption. Use Finance > GL Accounts > organization adoption.');})],
    'POST /api/org/fin/mapping/get': [
        fin('org.fin.mapping.get', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const [map, chart, cats, taxes, pending, maintenanceTypes] = await Promise.all([mappingOf(ctx.orgId, e.le.id), chartOf(ctx.orgId, e.le.id), materialCategories(), getDoc(P(ctx.orgId).taxes(e.le.id)), pendingFor(ctx, e.le.id, ['mapping.save']),maintenanceFinancialTypes()]);
            const regimes = objs(taxes?.data.regimes).filter((r) => r.active !== false);
            return {
                roles: ROLES,
                postingEvents: POSTING_EVENTS.map(p=>({...p, debit:p.event==='YE_CLOSE'?['P&L_ACCOUNT','RETAINED_EARNINGS']:p.debit,credit:p.event==='YE_CLOSE'?['RETAINED_EARNINGS','P&L_ACCOUNT']:p.credit})),
                events: DETERMINATION_EVENTS,
                maintenanceTypes,
                variants: buildGlTransactionVariants(Array.from(chart.values()).filter(a=>a.status==='active'&&a.postable).map(a=>({code:a.code,name:a.name,statement:a.statement,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,accountRole:a.accountRole,accountType:a.accountType}))),
                contracts: registerGlContracts(buildGlTransactionVariants(Array.from(chart.values()).filter(a=>a.status==='active'&&a.postable).map(a=>({code:a.code,name:a.name,statement:a.statement,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,accountRole:a.accountRole,accountType:a.accountType})))),
                mapping: map,
                // Default account per role from this legal entity's approved chart. A suggestion only: it becomes the
                // mapping through the normal proposal and FIN.mapping.approve decision.
                suggested: suggestRoleAccounts(
                    Array.from(chart.values()).filter((a) => a.status === 'active' && a.postable)
                        .map((a) => ({ code: a.code, name: a.name, statement: a.statement, accountRole: a.accountRole, accountType: a.accountType, postable: a.postable })),
                    postingRoles().filter((r) => r.live),
                ),
                txns: TXNS.map((t) => ({ ...t, taxes: t.taxStage ? regimes.filter((r) => strs(r.appliesTo).includes(t.taxStage)).map((r) => `${str(r.code)} (${objs(r.rates).map((x) => `${str(x.code)} ${Number(x.rate)}%`).join(', ')})`) : [] })),
                accounts: Array.from(chart.values()).filter((a) => a.status === 'active' && a.postable).map((a) => ({ code: a.code, name: a.name, statement: a.statement })),
                categories: cats.map((c) => ({ code: c.code, name: c.name })),
                purchaseCategories: await purchaseCategories(ctx.orgId),
                pending,
                can: flags(ctx, e),
            };
        }),
    ],
    'POST /api/org/fin/transactions/link-review': [
        fin('org.fin.transactions.link-review',async ctx=>{
            const e=await env(ctx,ctx.body.leId);needView(ctx,e);
            const chart=await chartOf(ctx.orgId,e.le.id);
            const contracts=registerGlContracts(buildGlTransactionVariants(Array.from(chart.values()).filter(a=>a.status==='active'&&a.postable).map(a=>({code:a.code,name:a.name,statement:a.statement,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,accountRole:a.accountRole,accountType:a.accountType}))));
            const routes=allSystemTransactions().filter(r=>r.path.startsWith('/api/org/'));
            return {items:reviewFinancialLinks(transactionCatalogue([],routes),routes,TXNS,contracts)};
        })
    ],
    'POST /api/org/fin/transactions/contract': [
        fin('org.fin.transactions.contract',async ctx=>{
            const e=await env(ctx,ctx.body.leId);
            needView(ctx,e);
            const chart=await chartOf(ctx.orgId,e.le.id);
            const variants=buildGlTransactionVariants(Array.from(chart.values()).filter(a=>a.status==='active'&&a.postable).map(a=>({code:a.code,name:a.name,statement:a.statement,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,accountRole:a.accountRole,accountType:a.accountType})));
            const contract=registerGlContracts(variants).find(c=>c.id===str(ctx.body.id));
            if(!contract)throw new HttpError(404,'Transaction contract not found among approved legal entity accounts.');
            return {contract,editable:false,note:'Registry contract only. This endpoint never creates journal entries or changes transactions.'};
        })
    ],
    'POST /api/org/fin/transactions/placeholder/execute': [
        fin('org.fin.transactions.placeholder.execute',async ctx=>{
            const e=await env(ctx,ctx.body.leId);
            needView(ctx,e);
            // Explicit fail-closed endpoint for all future nonposting handlers.
            // No amount, approval flag or arbitrary client value can bypass this gate.
            throw new HttpError(409,'This transaction has a placeholder handler contract only. Execution is disabled until the owning module implements and verifies its operational posting handler.');
        })
    ],
    'POST /api/org/fin/mapping/simulate': [
        fin('org.fin.mapping.simulate',async ctx=>{
            const e=await env(ctx,ctx.body.leId);
            needView(ctx,e);
            const map=ctx.body.mapping?readMapping(o(ctx.body.mapping)):await mappingOf(ctx.orgId,e.le.id);
            const event=str(ctx.body.event);
            const def=DETERMINATION_EVENTS.find(x=>x.code===event);
            if(!def)throw new HttpError(400,'Unknown transaction event.');
            const categoryCode=str(ctx.body.categoryCode),costCenterId=str(ctx.body.costCenterId),maintenanceTypeCode=str(ctx.body.maintenanceTypeCode),costNatureCode=str(ctx.body.costNatureCode);
            if(costCenterId){
                const cc=e.units.get(costCenterId);
                if(!cc || cc.level!=='cost_center'||leOf(e.units,cc.id)?.id!==e.le.id)
                    throw new HttpError(400,'Cost center must belong to this legal entity.');
            }
            const chart=await chartOf(ctx.orgId,e.le.id);
            const entity=await entityOf(ctx.orgId,e.le.id);
            const lines=def.roles.map(role=>{
                const matched=resolveAccountRule(map.rules,role,{event,categoryCode,costCenterId,maintenanceTypeCode,costNatureCode});
                const override=categoryCode?map.byCategory[categoryCode]:undefined;
                const fallback=role==='INVENTORY'?override?.INVENTORY
                  :role==='CONSUMPTION'||role==='MAINT_CONSUMPTION'?override?.CONSUMPTION:undefined;
                const code=matched?.account||str(fallback)||map.roles[role]||
                    (role==='MAINT_CONSUMPTION'?map.roles.CONSUMPTION:'')||'';
                const account=chart.get(code);
                const scopeOK=true;
                return {role,code,accountName:account?.name||'',source:matched?'Transaction rule':fallback?'Material category override':'Standard role',
                    matchedRuleId:matched?.id||'',status:!code?'missing':!account||account.status!=='active'||!account.postable||!scopeOK?'unavailable':'resolved'};
            });
            return {event,implemented:def.implemented,lines,covered:lines.every(x=>x.status==='resolved'),
                note:def.implemented?'Configuration preview only; posting also validates amounts, account restrictions and periods.':'Planned event: this simulator does not activate a posting handler.'};
        }),
    ],
    'POST /api/org/fin/mapping/propose': [
        fin('org.fin.mapping.propose', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.mapping.manage', 'Changing the account mapping');
            const reason = reasonOf(ctx.body);
            const m = readMapping(o(ctx.body.mapping));
            const problems = await mappingProblems(ctx.orgId, e.le.id, m);
            if (problems.length) throw new HttpError(400, problems.join(' '));
            const cur = await mappingOf(ctx.orgId, e.le.id);
            const expectedVersion = ctx.body.expectedVersion;
            if (expectedVersion !== undefined && (!Number.isInteger(Number(expectedVersion)) || Number(expectedVersion) !== cur.version)) throw new HttpError(409, 'The approved account mapping changed. Reload it before proposing your change.');
            const changed = ROLES.filter((r) => (cur.roles[r.code] ?? '') !== (m.roles[r.code] ?? '')).map((r) => `${r.code}: ${cur.roles[r.code] || '-'} to ${m.roles[r.code] || '-'}`);
            if (!changed.length && JSON.stringify(cur.byCategory) === JSON.stringify(m.byCategory) && JSON.stringify(cur.rules) === JSON.stringify(m.rules)) throw new HttpError(400, 'Nothing has changed.');
            const categoriesChanged = Array.from(new Set([...Object.keys(cur.byCategory), ...Object.keys(m.byCategory)])).flatMap((category) => {
                const before = cur.byCategory[category] ?? {}, after = m.byCategory[category] ?? {};
                return (['INVENTORY', 'CONSUMPTION'] as const).filter((role) => str(before[role]) !== str(after[role]))
                    .map((role) => `${category} ${role}: ${str(before[role]) || `${cur.roles[role] || '(unset)'} (default)`} to ${str(after[role]) || `${m.roles[role] || '(unset)'} (default)`}`);
            });
            const beforeRules = new Map(cur.rules.map((rule) => [rule.id, rule]));
            const afterRules = new Map(m.rules.map((rule) => [rule.id, rule]));
            const rulesChanged = Array.from(new Set([...beforeRules.keys(), ...afterRules.keys()])).flatMap((id) => {
                const before = beforeRules.get(id), after = afterRules.get(id);
                if (JSON.stringify(before) === JSON.stringify(after)) return [];
                const rule = after ?? before!;
                return [`${rule.event} ${rule.role} (${rule.categoryCode || 'all categories'} / ${rule.costCenterId || 'all cost centers'}): ${before?.account || '(none)'} to ${after?.account || '(removed)'}`];
            });
            const details = [...changed, ...categoriesChanged, ...rulesChanged];
            const summary = expectedVersion !== undefined
                ? details.slice(0, 8).join('; ') + (details.length > 8 ? `; and ${details.length - 8} more change(s)` : '')
                : `${changed.join('; ')}${Object.keys(m.byCategory).length ? `; ${Object.keys(m.byCategory).length} category override(s)` : ''}${m.rules.length ? `; ${m.rules.length} transaction determination rule(s)` : ''}`;
            return createRequest(ctx, { leId: e.le.id, type: 'mapping.save', title: `${e.le.code}: account mapping`, summary, payload: { mapping: m as unknown as Obj, ...(expectedVersion !== undefined ? { expectedVersion: cur.version } : {}) }, reason, scopeKey: `mapping_${e.le.id}` });
        }),
    ],

    // ----- Taxes -----

    'POST /api/org/fin/tax/get': [
        fin('org.fin.tax.get', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            needView(ctx, e);
            const [doc, chart, pending] = await Promise.all([getDoc(P(ctx.orgId).taxes(e.le.id)), chartOf(ctx.orgId, e.le.id), pendingFor(ctx, e.le.id, ['tax.save'])]);
            return { regimes: objs(doc?.data.regimes), version: Number(doc?.data.version) || 0, kinds: TAX_KINDS, types: await taxTypes(), accounts: Array.from(chart.values()).filter((a) => a.status === 'active' && a.postable && a.statement === 'BS').map((a) => ({ code: a.code, name: a.name })), country: str(e.le.attributes.countryCode), pending, can: flags(ctx, e) };
        }),
    ],
    'POST /api/org/fin/tax/propose': [
        fin('org.fin.tax.propose', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            need(ctx, e, 'FIN.tax.manage', 'Changing taxes');
            const reason = reasonOf(ctx.body);
            const regimes = readTaxes(ctx.body.regimes);
            return createRequest(ctx, { leId: e.le.id, type: 'tax.save', title: `${e.le.code}: taxes (${regimes.length} regime(s))`, summary: regimes.map((r) => `${str(r.code)} ${str(r.name)}: ${objs(r.rates).map((x) => `${str(x.code)} ${Number(x.rate)}% from ${str(x.validFrom)}${str(x.validTo) ? ` to ${str(x.validTo)}` : ''}`).join(', ')}`).join('; '), payload: { regimes: regimes as unknown as Obj }, reason, scopeKey: `tax_${e.le.id}` });
        }),
    ],

    // ----- Cost centers -----

    'POST /api/org/fin/cc/hierarchy': [
        fin('org.fin.cc.hierarchy',async ctx=>{
            const [units,scope,configs]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx),listDocs(P(ctx.orgId).ccs)]);
            const owned=ownedCostCenters(units,ctx.me),visible=new Set(visibleEntities(units,scope).map(x=>x.id));
            const byId=new Map(configs.map(d=>[d.id,d.data]));
            const costCenters=[...units.values()].filter(u=>u.level==='cost_center'&&u.status!=='inactive'&&visible.has(leOf(units,u.id)?.id??'')&&(owned.has(u.id)||ALL_FIN.some(p=>permAt(ctx,p,u.id,units,scope))));
            return {costCenters:costCenters.map(u=>{
                const full=chainOf(units,u.id).reverse();
                const first=scope.all?0:full.findIndex(n=>scope.ids.has(n.id));
                const path=first<0?[u]:full.slice(first);
                const f=byId.get(u.id);
                return {id:u.id,leId:leOf(units,u.id)?.id??'',path:path.map(n=>({id:n.id,code:n.code,name:n.name,level:n.level})),configured:f?.glConfigured===true,activated:f?.glConfigured===true?strs(f.allowedGl).length:0,budgetable:f?.glConfigured===true?strs(f.budgetGl).length:0};
            })};
        }),
    ],
    'POST /api/org/fin/cc/list': [
        fin('org.fin.cc.list', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            const owned = ownedCostCenters(e.units, ctx.me);
            const finAccess = ALL_FIN.some((p) => may(ctx, e, p));
            const ccs = Array.from(e.units.values()).filter((u) => u.level === 'cost_center' && leOf(e.units, u.id)?.id === e.le.id && (owned.has(u.id) || ALL_FIN.some(p=>permAt(ctx,p,u.id,e.units,e.scope))));
            if (!ccs.length && !finAccess) throw new HttpError(403, `You have no finance access in ${e.le.code}.`);
            const [fins, whs, bals, years] = await Promise.all([listDocs(P(ctx.orgId).ccs), listDocs(`organizations/${ctx.orgId}/warehouses`), runQuery({ from: [{ collectionId: 'fin_bal' }], where: fieldEq('leId', e.le.id) }, `organizations/${ctx.orgId}`), yearsOf(ctx.orgId, e.le.id)]);
            const fy = periodAt(years, today())?.year.fy ?? new Date().getUTCFullYear();
            const finBy = new Map(fins.map((f) => [f.id, f.data]));
            const wh = new Set(whs.map((w) => w.id));
            const actual = new Map<string, number>();
            const chart = await chartOf(ctx.orgId, e.le.id);
            for (const b of bals) {
                if (Number(b.data.fy) !== fy || chart.get(str(b.data.glCode))?.statement !== 'PL') continue;
                const c = str(b.data.ccId);
                actual.set(c, (actual.get(c) ?? 0) + (Number(b.data.drC) || 0) - (Number(b.data.crC) || 0));
            }
            return {
                fy,
                costCenters: ccs
                    .map((u) => {
                        const ch = chainOf(e.units, u.id);
                        const f = finBy.get(u.id);
                        return { id: u.id, code: u.code, name: u.name, department: ch.find((x) => x.level === 'department')?.name ?? '', site: ch.find((x) => x.level === 'site')?.name ?? '', costType: u.costType, costSubcategory: str(u.attributes.costSubcategory), costSubcategories: selectedCostCenterSubcategories(u.attributes), structureStatus: u.status, status: str(f?.status) || 'open', statusLabel: CC_STATUS[str(f?.status) || 'open'], restricted: f?.glConfigured===true?strs(f.allowedGl).length:0, glConfigured:f?.glConfigured===true, warehouse: wh.has(u.id), owned: owned.has(u.id), actual: (actual.get(u.id) ?? 0) / 100 };
                    })
                    .sort((a, b) => a.code.localeCompare(b.code)),
                can: flags(ctx, e),
            };
        }),
    ],
    'POST /api/org/fin/cc/get': [
        fin('org.fin.cc.get', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            const ccId = str(ctx.body.ccId);
            const cc = e.units.get(ccId);
            if (!cc || cc.level !== 'cost_center' || leOf(e.units, ccId)?.id !== e.le.id) throw new HttpError(404, 'Cost center not found in this legal entity.');
            const owned = ownedCostCenters(e.units, ctx.me).has(ccId);
            if (!owned && !ALL_FIN.some((p) => permAt(ctx, p, ccId, e.units, e.scope))) throw new HttpError(403, 'You have no finance access to this cost center.');
            const [f, chart, map, entity, wh, pending, others] = await Promise.all([ccFinOf(ctx.orgId, ccId), chartOf(ctx.orgId, e.le.id), mappingOf(ctx.orgId, e.le.id), entityOf(ctx.orgId, e.le.id), getDoc(`organizations/${ctx.orgId}/warehouses/${ccId}`), runQuery({ from: [{ collectionId: 'fin_requests' }], where: fieldEq('scopeKey', `cc_${ccId}`) }, `organizations/${ctx.orgId}`), listDocs(P(ctx.orgId).ccs)]);
            const eligibility=await ccGlEligibility(ctx.orgId,e.le.id);
            const canManage=permAt(ctx,'FIN.cc.manage',ccId,e.units,e.scope);
            const effectiveBudget=effectiveCcBudgetGl(f.glConfigured,f.allowedGl,f.budgetGl,eligibility.eligible,eligibility.budget);
            const planning=cc.status==='inactive'?null:await planningGlForCostCenter(ctx.orgId,ccId);
            const ch = chainOf(e.units, ccId);
            return {
                cc: { id: cc.id, code: cc.code, name: cc.name, costType: cc.costType, costSubcategory: str(cc.attributes.costSubcategory), costSubcategories: selectedCostCenterSubcategories(cc.attributes), structureStatus: cc.status, department: ch.find((x) => x.level === 'department')?.name ?? '', site: ch.find((x) => x.level === 'site')?.name ?? '', managerRoleCode: cc.managerRoleCode, warehouse: !!wh },
                status: f.status,
                statusLabel: CC_STATUS[f.status],
                statuses: CC_STATUS,
                allowedGl: f.allowedGl.filter(c=>canManage||eligibility.eligible.has(c)).map((c) => ({ code: c, name: chart.get(c)?.name ?? '', status: chart.get(c)?.status ?? 'missing' })),
                glConfigured:f.glConfigured,budgetGl:canManage?f.budgetGl:effectiveBudget,effectiveBudgetGl:planning?.codes??[],planningGl:planning,
                txnOff: f.txnOff,
                txnChoices: await ccTransactionChoices(ctx.orgId, e.le.id),
                budgetInherited:eligibility.budgetInherited,
                choosable: eligibility.accounts.filter(a=>canManage||f.allowedGl.includes(a.code)).map(a=>({code:a.code,name:a.name,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,organizationBudgetable:eligibility.budget.has(a.code),system:eligibility.sys.has(a.code)})),
                importFrom: others.filter((x) => str(x.data.leId) === e.le.id && x.id !== ccId && x.data.glConfigured===true && strs(x.data.allowedGl).length && (ownedCostCenters(e.units,ctx.me).has(x.id)||ALL_FIN.some(p=>permAt(ctx,p,x.id,e.units,e.scope)))).map((x) => ({ id: x.id, code: e.units.get(x.id)?.code ?? x.id, name: e.units.get(x.id)?.name ?? '', count: strs(x.data.allowedGl).length })),
                version: f.version,
                pending: await (async () => {
                    const open = pending.filter((x) => str(x.data.status) === 'pending');
                    const next = await nextApprovers(ctx, open.map((x) => ({ ...x.data, id: x.id })), e.units);
                    return open.map((x) => ({ id: x.id, title: str(x.data.title), makerName: str(x.data.makerName), next: next.get(x.id)?.text ?? '' }));
                })(),
                owned,
                can: { ...flags(ctx, e), cc_manage:canManage, journal: owned || permAt(ctx, 'FIN.journal.view', ccId, e.units, e.scope) },
            };
        }),
    ],
    'POST /api/org/fin/cc/propose': [
        fin('org.fin.cc.propose', async (ctx) => {
            const e = await env(ctx, ctx.body.leId);
            const ccId = str(ctx.body.ccId);
            const cc = e.units.get(ccId);
            if (!cc || cc.level !== 'cost_center' || leOf(e.units, ccId)?.id !== e.le.id) throw new HttpError(404, 'Cost center not found in this legal entity.');
            if(!permAt(ctx,'FIN.cc.manage',ccId,e.units,e.scope))throw new HttpError(403,'Cost center management authority required.');
            const reason = reasonOf(ctx.body);
            const cur = await ccFinOf(ctx.orgId, ccId);
            const explicit=ctx.body.glConfigured===true;
            if(!explicit)throw new HttpError(409,'Explicit GL configuration is required. Reload.');
            if(explicit&&Number(ctx.body.expectedVersion)!==cur.version)throw new HttpError(409,'Configuration changed. Reload.');
            let allowed=Array.from(new Set(strs(ctx.body.allowedGl)));
            let budgetGl=Array.from(new Set(strs(ctx.body.budgetGl)));
            if(allowed.length>5000||budgetGl.length>5000)throw new HttpError(400,'Too many GL accounts.');
            const fromCc=str(ctx.body.fromCcId);
            if(fromCc){
                if(leOf(e.units,fromCc)?.id!==e.le.id||(!ownedCostCenters(e.units,ctx.me).has(fromCc)&&!ALL_FIN.some(p=>permAt(ctx,p,fromCc,e.units,e.scope))))throw new HttpError(403,'Source cost center not in your scope.');
                const source=await ccFinOf(ctx.orgId,fromCc);
                allowed=[...new Set([...(ctx.body.merge===true?cur.allowedGl:[]),...source.allowedGl])];
                if(explicit)budgetGl=[...new Set([...(ctx.body.merge===true?cur.budgetGl:[]),...source.budgetGl])];
            }
            const eligibility=await ccGlEligibility(ctx.orgId,e.le.id);
            try{validateCcGlSelection(allowed,explicit?budgetGl:[],eligibility.eligible,eligibility.budget);}catch(e){throw new HttpError(400,(e as Error).message);}
            const status = str(ctx.body.status) || cur.status;
            if (!CC_STATUS[status]) throw new HttpError(400, 'Choose the cost center status.');
            // Transactions switched off for this cost center: only codes the legal entity's GL accounts can take.
            let txnOff = cur.txnOff;
            if (Array.isArray(ctx.body.txnOff)) {
                const known = new Set((await ccTransactionChoices(ctx.orgId, e.le.id)).map((x) => x.code));
                txnOff = Array.from(new Set(strs(ctx.body.txnOff))).slice(0, 300);
                for (const c of txnOff) if (!TXN_CODE_RE.test(c) || !known.has(c)) throw new HttpError(400, `${c} is not a transaction used by the GL accounts of ${e.le.code}.`);
            }
            const sameTxn = JSON.stringify([...txnOff].sort()) === JSON.stringify([...cur.txnOff].sort());
            if (status === cur.status && sameTxn && explicit===cur.glConfigured && JSON.stringify([...budgetGl].sort())===JSON.stringify([...cur.budgetGl].sort()) && JSON.stringify([...allowed].sort()) === JSON.stringify([...cur.allowedGl].sort())) throw new HttpError(400, 'Nothing has changed.');
            const offAdded = txnOff.filter((c) => !cur.txnOff.includes(c));
            const offRemoved = cur.txnOff.filter((c) => !txnOff.includes(c));
            const added = allowed.filter((g) => !cur.allowedGl.includes(g));
            const removed = cur.allowedGl.filter((g) => !allowed.includes(g));
            return createRequest(ctx, {
                leId: e.le.id,
                type: 'cc.config',
                title: `${cc.code} ${cc.name}: ${status !== cur.status ? CC_STATUS[status] : 'account list'}${fromCc ? ` (imported from ${e.units.get(fromCc)?.code ?? fromCc})` : ''}`,
                summary: `${status !== cur.status ? `Status ${CC_STATUS[cur.status]} to ${CC_STATUS[status]}. ` : ''}${added.length ? `Add ${added.join(', ')}. ` : ''}${removed.length ? `Remove ${removed.join(', ')}. ` : ''}${allowed.length ? `${allowed.length} account(s) allowed.` : explicit?'No user-selectable accounts.':'Every open account allowed.'} ${explicit?budgetGl.length+' budgetable GL accounts.':''}${offAdded.length ? ` Switch off ${offAdded.join(', ')}.` : ''}${offRemoved.length ? ` Switch on ${offRemoved.join(', ')}.` : ''}`,
                payload: { ccId, status, allowedGl: allowed,glConfigured:explicit,budgetGl,expectedVersion:cur.version, txnOff, importedFrom: fromCc },
                reason,
                scopeKey: `cc_${ccId}`,
            });
        }),
    ],

    // ----- Finance roles and their recommended written rules -----

    'POST /api/org/fin/roles/list': [
        fin('org.fin.roles.list', async (ctx) => {
            const [roles, positions, docs, users] = await Promise.all([listDocs(`organizations/${ctx.orgId}/roles`), listDocs(`organizations/${ctx.orgId}/positions`), listDocs(`organizations/${ctx.orgId}/role_docs`), orgUsers(ctx.orgId)]);
            const docOf = new Map(docs.map((d) => [d.id, d]));
            const jaccard = (a: string[], b: string[]) => {
                const A = new Set(a);
                const B = new Set(b);
                const inter = Array.from(A).filter((x) => B.has(x)).length;
                return inter / (new Set([...a, ...b]).size || 1);
            };
            const tpl = new Map(ROLE_TEMPLATES.map((t) => [t.id, t]));
            const manages = ctx.role === 'org_super_admin' || hasPerm(ctx.permissions, 'ADM.roles');
            if (!manages && !['FIN.setup.manage', 'FIN.setup.approve'].some((p) => hasPerm(ctx.permissions, p))) throw new HttpError(403, 'Finance roles and their rules need FIN.setup.manage, FIN.setup.approve or the right to manage security roles.');
            const finRoles = roles
                .map((r) => ({ id: r.id, name: str(r.data.name) || r.id, permissions: strs(r.data.permissions) }))
                .filter((r) => r.permissions.some((p) => p.startsWith('FIN.') || p === 'INV.issue'));
            const out = finRoles.map((r) => {
                let best: { rules: (typeof FIN_ROLE_RULES)[number]; score: number } | null = null;
                for (const rr of FIN_ROLE_RULES) {
                    const t = tpl.get(rr.template);
                    if (!t) continue;
                    const score = jaccard(r.permissions, t.permissions);
                    if (!best || score > best.score) best = { rules: rr, score };
                }
                const jobs = positions.filter((p) => strs(p.data.securityRoles).includes(r.id));
                const jobCodes = new Set(jobs.map((p) => p.id));
                const holders = users.filter((u) => str(u.data.status) !== 'disabled' && (directRoleIds(u).includes(r.id) || objs(u.data.assignments).some((a) => jobCodes.has(str(a.positionCode))))).length;
                const d = docOf.get(r.id);
                return {
                    id: r.id,
                    name: r.name,
                    finance: r.permissions.filter((p) => p.startsWith('FIN.') || p.startsWith('INV.issue')),
                    jobRoles: jobs.map((p) => `${p.id} ${str(p.data.title)}`.trim()),
                    holders,
                    doc: d ? { version: Number(d.data.version) || 1, updatedAt: str(d.data.updatedAt), purpose: str(d.data.purpose) } : null,
                    canEdit: ctx.role === 'org_super_admin' || (hasPerm(ctx.permissions, 'ADM.roles') && canGrant(ctx, r.permissions)),
                    recommended: best && best.score > 0 ? { ...best.rules, match: Math.round(best.score * 100) } : null,
                };
            });
            const covered = new Set(out.filter((x) => x.recommended && x.recommended.match >= 60).map((x) => x.recommended!.template));
            return {
                roles: out.sort((a, b) => a.name.localeCompare(b.name)),
                missing: FIN_ROLE_RULES.filter((r) => !covered.has(r.template)).map((r) => ({ ...r, permissions: tpl.get(r.template)?.permissions ?? [] })),
                manages,
            };
        }),
    ],

    // ----- Requests (approvals) -----

    'POST /api/org/fin/requests/list': [
        fin('org.fin.requests.list', async (ctx) => {
            const [units, scope] = await Promise.all([unitsOf(ctx.orgId), scopeOf(ctx)]);
            const les = new Map(visibleEntities(units, scope).map((l) => [l.id, l]));
            const want = str(ctx.body.leId);
            const docs = await listDocs(P(ctx.orgId).requests);
            const visible = docs.filter((d) => les.has(str(d.data.leId)) && (!want || str(d.data.leId) === want));
            const next = await nextApprovers(ctx, visible.map((d) => ({ ...d.data, id: d.id })), units);
            const rows: Obj[] = [];
            for (const d of docs) {
                const leId = str(d.data.leId);
                const le = les.get(leId);
                if (!le || (want && leId !== want)) continue;
                const mine = str(d.data.makerUid) === ctx.uid;
                const e: Env = { units, scope, le };
                if (!mine && !ALL_FIN.some((p) => may(ctx, e, p))) continue;
                const why = cannotDecide(ctx, d.data, units, scope);
                rows.push({ id: d.id, leCode: le.code, leId, type: str(d.data.type), typeLabel: str(d.data.typeLabel), title: str(d.data.title), status: str(d.data.status), makerName: str(d.data.makerName), createdAt: str(d.data.createdAt), decidedAt: str(d.data.decidedAt), amount: d.data.amount ?? null, mine, canDecide: !why, testOverride: !why&&financeTestOverride(ctx), testApproved:objs(d.data.history).some(h=>h.testOverride===true), step: ((objs(d.data.steps) as unknown as Step[]).find((s) => s.status === 'pending')?.positionTitle ?? ''), next: next.get(d.id)?.text ?? '' });
            }
            rows.sort((a, b) => str(b.createdAt).localeCompare(str(a.createdAt)));
            return { requests: rows.slice(0, 1500) };
        }),
    ],
    'POST /api/org/fin/requests/get': [
        fin('org.fin.requests.get', async (ctx) => {
            const id = str(ctx.body.id);
            if (!/^FCR\d{8}$/.test(id)) throw new HttpError(404, 'Request not found.');
            const d = await getDoc(P(ctx.orgId).request(id));
            if (!d) throw new HttpError(404, 'Request not found.');
            const e = await env(ctx, d.data.leId);
            if (str(d.data.makerUid) !== ctx.uid && !ALL_FIN.some((p) => may(ctx, e, p))) throw new HttpError(404, 'Request not found.');
            const why = cannotDecide(ctx, d.data, e.units, e.scope);
            const next = (await nextApprovers(ctx, [{ ...d.data, id: d.id }], e.units)).get(d.id) ?? null;
            return { ...d.data, leCode: e.le.code, leName: e.le.name, canDecide: !why, testOverride: !why&&financeTestOverride(ctx), whyNot: why, canWithdraw: str(d.data.makerUid) === ctx.uid && str(d.data.status) === 'pending', next };
        }),
    ],
    'POST /api/org/fin/requests/decide': [
        fin('org.fin.requests.decide', async (ctx) => {
            const id = str(ctx.body.id);
            if (!/^FCR\d{8}$/.test(id)) throw new HttpError(404, 'Request not found.');
            const decision = str(ctx.body.decision);
            if (!['approve', 'reject'].includes(decision)) throw new HttpError(400, 'Approve or reject.');
            const note = decision === 'reject' ? reasonOf(ctx.body) : oneLine(ctx.body.reason, 300);
            if (decision === 'approve' && ctx.body.acknowledge !== true) throw new HttpError(400, 'Confirm that you have checked what this request changes.');
            return decideRequest(ctx, id, decision as 'approve' | 'reject', note, async (d) => {
                if (ctx.body.bulkFinanceMapping === true) {
                    const reqType=str(d.data.type);
                    if(decision!=='approve'||!['mapping.save','gltxn.save'].includes(reqType)||
                        (d.data.amount!==null&&d.data.amount!==undefined))
                        throw new HttpError(403,'Bulk approval is restricted to non-value-bearing account-mapping configuration changes.');
                    const competing=(await runQuery({from:[{collectionId:'fin_requests'}],where:fieldEq('leId',str(d.data.leId))},
                        `organizations/${ctx.orgId}`)).filter(other=>other.id!==id&&str(other.data.status)==='pending'&&str(other.data.type)===reqType);
                    if(competing.length)throw new HttpError(409,
                        'Multiple pending '+reqType+' requests exist for this legal entity. Review competing mappings individually before approval.');
                }
            });
        }),
    ],
    'POST /api/org/fin/requests/withdraw': [
        fin('org.fin.requests.withdraw', async (ctx) => {
            const id = str(ctx.body.id);
            const reason = reasonOf(ctx.body);
            return withLock(ctx.orgId, `req_${id}`, async () => {
                const d = await getDoc(P(ctx.orgId).request(id));
                if (!d || str(d.data.makerUid) !== ctx.uid) throw new HttpError(404, 'Request not found.');
                if (str(d.data.status) !== 'pending') throw new HttpError(409, 'Only a pending request can be withdrawn.');
                await writeDoc(P(ctx.orgId).request(id), { ...d.data, status: 'withdrawn', decidedAt: nowIso(), history: [...objs(d.data.history), { at: nowIso(), by: ctx.uid, byName: nameOf(ctx.me), action: 'withdrawn', note: reason }] } as unknown as Fields);
                await record(ctx, 'org.fin.request.withdraw', id, reason);
            if(d.data.type==='mnt.wo.cost')try{const {syncOrderAfter}=await import('./maintenanceOperations');await syncOrderAfter(ctx,str((isObj(d.data.payload)?d.data.payload:{}).woCode),'finance.cost.withdraw');}catch(e){console.error('Maintenance status observation failed',id,e);}
                return { ok: true };
            });
        }),
    ],
};

/**
 * Decide a pending request (approve one Chart-of-Authority level, or reject). Shared by Finance and by
 * modules that route cost-bearing changes through the same engine (e.g. HR compensation activation),
 * so maker-checker, level-by-level approval, audit and handler application are identical everywhere.
 * `guard` may add module-specific checks once the request is loaded and the decider is authorized.
 */
export async function decideRequest(ctx: OrgContext, id: string, decision: 'approve' | 'reject', note: string, guard?: (d: { id: string; data: Obj }) => Promise<void> | void) {
    return withLock(ctx.orgId, `req_${id}`, async () => {
        const d = await getDoc(P(ctx.orgId).request(id));
        if (!d) throw new HttpError(404, 'Request not found.');
        const e = await env(ctx, d.data.leId);
        const why = cannotDecide(ctx, d.data, e.units, e.scope,true);
        if (why) throw new HttpError(403, why);
        if (guard) await guard(d);
        const at = nowIso();
        const steps = objs(d.data.steps) as unknown as Step[];
        const idx = steps.findIndex((s) => s.status === 'pending');
        const testOverride=financeTestOverride(ctx)&&decision==='approve'&&bypass(ctx,'finance.approval.test_override');
        const controls=testOverride?[...(ctx.bypassed??[])]:[];
        const history = [...objs(d.data.history), { at, by: ctx.uid, byName: nameOf(ctx.me), action: decision === 'approve' ? `approved ${steps[idx].level}` : 'rejected', note,...(testOverride?{testOverride:true,controls,priority:'high'}:{}) }];
        if (decision === 'reject') {
            await writeDoc(P(ctx.orgId).request(id), { ...d.data, status: 'rejected', decidedAt: at, decidedBy: ctx.uid, history } as unknown as Fields);
            await record(ctx, 'org.fin.request.reject', id, `${str(d.data.typeLabel)}: ${note}`.slice(0, 400));
            if(d.data.type==='mnt.wo.cost')try{const {syncOrderAfter}=await import('./maintenanceOperations');await syncOrderAfter(ctx,str((isObj(d.data.payload)?d.data.payload:{}).woCode),'finance.cost.reject');}catch(e){console.error('Maintenance status observation failed',id,e);}
            return { ok: true, status: 'rejected' };
        }
        const nextSteps = steps.map((s, i) => (i === idx ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx.me), at, note,...(testOverride?{testOverride:true,controls}: {}) } : s));
        if (nextSteps.some((s) => s.status === 'pending')) {
            await writeDoc(P(ctx.orgId).request(id), { ...d.data, steps: nextSteps as unknown as Fields[keyof Fields], history } as unknown as Fields);
            await record(ctx, 'org.fin.request.approve_level', id, `${steps[idx].level} approved`);
            if(d.data.type==='mnt.wo.cost')try{const {syncOrderAfter}=await import('./maintenanceOperations');await syncOrderAfter(ctx,str((isObj(d.data.payload)?d.data.payload:{}).woCode),'finance.cost.approve_level');}catch(e){console.error('Maintenance status observation failed',id,e);}
            return { ok: true, status: 'pending' };
        }
        const h = HANDLERS[str(d.data.type)];
        if (!h) throw new HttpError(500, 'Unknown request type.');
        const result = await h.apply(ctx, { ...d.data, id, _decisionAt:at, _testOverride:testOverride, ...(h.atomicFinalization ? { _finalApproval: { steps: nextSteps, history, at, note } } : {}) }, id);
        if (h.atomicFinalization) {
            // The journal/ledger commit already contains final FCR status and history.
            // NEVER replay a stale request document after an immutable posting.
            const finalized = await getDoc(P(ctx.orgId).request(id));
            if (!finalized || finalized.data.status !== 'approved' || finalized.data.decidedBy !== ctx.uid
                || finalized.data.result == null) {
                throw new HttpError(409, 'Atomic financial posting approval could not be verified. Check the transaction before retrying.');
            }
            try {
                await record(ctx, 'org.fin.request.approve', id, `${str(d.data.typeLabel)}: ${str(d.data.title)}. ${JSON.stringify(result).slice(0, 200)}`.slice(0, 400));
            } catch (auditError) {
                console.error('Atomic Finance posting committed, secondary activity audit requires reconciliation', id, auditError instanceof Error ? auditError.message : 'unknown');
            }
            return { ok: true, status: 'approved', result };
        }
        await writeDoc(P(ctx.orgId).request(id), { ...d.data, steps: nextSteps as unknown as Fields[keyof Fields], status: 'approved', decidedAt: at, decidedBy: ctx.uid, result: result as unknown as Fields[keyof Fields], history } as unknown as Fields);
        await record(ctx, 'org.fin.request.approve', id, `${str(d.data.typeLabel)}: ${str(d.data.title)}. ${JSON.stringify(result).slice(0, 200)}`.slice(0, 400));
        if(d.data.type==='mnt.wo.cost')try{const {syncOrderAfter}=await import('./maintenanceOperations');await syncOrderAfter(ctx,str((isObj(d.data.payload)?d.data.payload:{}).woCode),'finance.cost.approve');}catch(e){console.error('Maintenance status observation failed',id,e);}
        return { ok: true, status: 'approved', result };
    });
}

export { isSuper };
