import type {PmCapabilities,PmAccess,PmViewId} from '../shared/pmWorkspace';

export type PmWorkspace={
 capabilities:PmCapabilities;
 views:Record<PmViewId,PmAccess>;
 landing:PmViewId;
 technician:boolean;
 roles:string[];
 cycle:{today:string;timeZone:string;firstDay:number;maturityDays:number;calling:string;current:string;currentEnd:string;next:string;nextEnd:string;nextMaturesOn:string};
};
export type PmMetricGroup={id:string;name:string;metrics:Record<string,number>};
export type PmSummary={week:string;weekEnd:string;last:string;lastEnd:string;timeZone:string;asOf:string;metrics:Record<string,number>;groups:PmMetricGroup[];equipment:PmMetricGroup[];total:number};
export type PmOption={code:string;label:string;category?:string;selectable?:boolean;color?:string};
export type PmScheduleLite={id:string;status:string;maintenanceTypeCode?:string;discipline:string;frequencyUnit:string;nodeId:string;pmActivityMode?:string;machineState:string};
/** Navigate inside the PM workspace; `param` is an optional record id (for example a schedule id) for the target view. */
export type PmGo=(view:PmViewId,param?:string)=>void;
