/** Budget cycle set-up: the actuals/RE cutoff used by Actuals + RE preparation for one target financial year.
 * Reference-year periods up to and including the cutoff use posted actuals; later periods use RE estimates.
 * Planning parameter only: it does not post, close periods, or grant spending authority.
 */
export const CUTOFF_MODES=['rolling','fixed'] as const;
export type CutoffMode=typeof CUTOFF_MODES[number];
export type CutoffSetup={mode:CutoffMode;cutoff:number};
export type SetupPeriod={no:number;status:string;special?:boolean};
export type ResolvedCutoff={mode:CutoffMode;cutoff:number;lastClosed:number;configured:boolean;provisional:boolean};
const CLOSED=new Set(['closed','locked']);

/** Last reference-year period of an unbroken run of closed or locked periods from the first period. */
export function lastClosedPeriod(periods:readonly SetupPeriod[]):number{
 let last=0;
 for(const p of [...periods].sort((a,b)=>a.no-b.no)){if(!CLOSED.has(p.status))break;last=p.no;}
 return last;
}

export function validateCutoffSetup(raw:unknown,periods:readonly SetupPeriod[]):CutoffSetup{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid cutoff set-up.');
 const x=raw as Record<string,unknown>;
 if(!periods.length)throw Error('The reference financial year has no periods.');
 const mode=x.mode;
 if(typeof mode!=='string'||!(CUTOFF_MODES as readonly string[]).includes(mode))throw Error('Choose rolling or fixed cutoff.');
 if(mode==='rolling')return {mode:'rolling',cutoff:0};
 const cutoff=x.cutoff;
 if(typeof cutoff!=='number'||!Number.isSafeInteger(cutoff)||(cutoff!==0&&!periods.some(p=>p.no===cutoff)))throw Error('Select a reference-year period as the actuals cutoff.');
 return {mode:'fixed',cutoff};
}

/** Where no set-up was saved, the rolling cutoff applies. */
export function resolveCutoff(setup:CutoffSetup|null,periods:readonly SetupPeriod[]):ResolvedCutoff{
 const lastClosed=lastClosedPeriod(periods),s=setup??{mode:'rolling' as const,cutoff:0};
 const cutoff=s.mode==='rolling'?lastClosed:s.cutoff;
 return {mode:s.mode,cutoff,lastClosed,configured:!!setup,provisional:cutoff>lastClosed};
}
