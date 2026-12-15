// Work request priority presentation. The labels and codes are master data; only the colour and the order cue are
// worked out here. Every priority used to render the same red dot because the seeded master list carries one colour
// for all of them, so the picker could not tell "Emergency" from "Medium" at a glance.

export interface PriorityLike{code:string;label:string;color?:string}

/** Most urgent first, then calmer. Used when the master colours do not tell the priorities apart. */
export const PRIORITY_RAMP=['#dc2626','#ea580c','#d97706','#2563eb','#16a34a'] as const;

const byWord:Array<[RegExp,string]>=[
    [/emergenc|immediate|urgent/i,PRIORITY_RAMP[0]],
    [/critical|severe/i,PRIORITY_RAMP[1]],
    [/high|important/i,PRIORITY_RAMP[2]],
    [/medium|normal|moderate|standard/i,PRIORITY_RAMP[3]],
    [/low|minor|routine|planned|deferr/i,PRIORITY_RAMP[4]],
];

const HEX=/^#[0-9a-f]{6}$/i;

/** One colour per priority: the master colour when the list really uses different colours, else a severity ramp. */
export function priorityColors(list:ReadonlyArray<PriorityLike>):string[]{
    const given=list.map(p=>(p.color||'').trim().toLowerCase());
    const distinct=new Set(given.filter(Boolean)).size;
    if(list.length>1&&distinct===list.length&&given.every(c=>HEX.test(c)))return given;
    const used=new Set<string>();
    return list.map((p,index)=>{
        const named=byWord.find(([re])=>re.test(p.label)||re.test(p.code))?.[1];
        if(named&&!used.has(named)){used.add(named);return named;}
        const spread=list.length>1?Math.round(index*(PRIORITY_RAMP.length-1)/(list.length-1)):0;
        let pick:string=PRIORITY_RAMP[spread];
        for(let k=1;k<=PRIORITY_RAMP.length&&used.has(pick);k++)pick=PRIORITY_RAMP[(spread+k)%PRIORITY_RAMP.length];
        used.add(pick);
        return pick;
    });
}

/** 0 is the most urgent. Only used to choose an icon, so a tie or an unknown label is harmless. */
export function priorityRank(list:ReadonlyArray<PriorityLike>,code:string):number{
    const colors=priorityColors(list);
    const index=list.findIndex(p=>p.code===code);
    if(index<0)return list.length;
    return Math.max(0,PRIORITY_RAMP.indexOf(colors[index] as typeof PRIORITY_RAMP[number]));
}
