import { Button } from '../admin/kit';
import { Alert } from '../components/ui';
import type { MntData } from './MntWorkOrder';

export type JumpToPlan = (id:string,taskId?:string,section?:string)=>void;
export type Blocker = {key:string;message:string;taskId:string;taskTitle:string;resourceId:string};
const tabs:Record<string,string>={spares:'Spares',services:'Services',people:'Personnel',tools:'Tools',equipment:'Equipment'};
const labels:Record<string,string>={posting:'Cost center and GL',schedule:'Schedule dates',cost:'Cost approval',risk:'Risk review',external_specialist:'External specialist'};

export function ReadinessLink({issue,onGo}:{issue:Blocker;onGo:JumpToPlan}){
    const {key,taskId,resourceId}=issue, section=tabs[key];
    const target=section
        ? (resourceId&&['spares','services'].includes(key)?'mnt-resource-'+resourceId:'mnt-task-section')
        : key==='posting'?'mnt-wo-posting':key==='external_specialist'?'mnt-specialist-'+taskId:'mnt-plan-'+key;
    return <Button variant="secondary" className="h-auto min-h-11 whitespace-normal py-2" onClick={()=>onGo(target,taskId,section)}>
        Go to {section||labels[key]}
    </Button>;
}

export function WindowReadiness({data,onGo,onAssess}:{data:MntData;onGo:JumpToPlan;onAssess:()=>void}){
    const {wo,checklist,permissions}=data;
    if(data.windowReady||!['planning','plan_ready','released','assessment','draft'].includes(wo.status))return null;
    if(wo.status==='released')return <Alert tone="warn">
        <div className="space-y-2 text-sm">
            <p>The release is missing a readiness confirmation. A planner must return the order to planning and confirm readiness.</p>
            {data.permissions.plan&&<Button variant="secondary" onClick={()=>onGo('mnt-return-plan')}>Go to planning</Button>}
        </div>
    </Alert>;
    const issues:Blocker[]=checklist?.blockers||[], first=issues[0];
    const orderApproval=wo.orderStageApprovalPending&&wo.orderApprovalStage==='before_assessment';
    const preventive=wo.source==='preventive_maintenance';
    const awaitingAssessment=!wo.assessmentTasks?.length||!(wo.assessmentReady??wo.assessmentReviewCurrent);
    const review=wo.assessmentTasksAt&&wo.assessmentReview?.status!=='changes_requested'&&wo.assessmentApprovalRequired!==false;
    const needsPlan=preventive&&(awaitingAssessment||data.pmPlanningBlocker);
    const action=orderApproval?'Go to work order approval':needsPlan?'Go to PM planning':awaitingAssessment?review?'Go to assessment review':'Go to assessment':null;
    const go=()=>{
        if(orderApproval)return onGo('mnt-order-approval');
        if(needsPlan)return onGo('mnt-planning');
        if(!review&&permissions.assess)return onAssess();
        onGo(review?'mnt-assessment-review':'mnt-assessment');
    };
    const message=orderApproval?'Work order approval is required before assessment.':needsPlan?(data.pmPlanningBlocker||'Complete the PM plan.'):
        awaitingAssessment?review?'The assessment needs approval.':'Complete the work order assessment.':
        first?(first.taskTitle?first.taskTitle+' · ':'')+first.message:
        !permissions.confirmReadiness?'A planner with release permission must confirm readiness.':
        'All checks passed. Confirm readiness to open Maintenance windows.';
    return <Alert tone={action||first||!permissions.confirmReadiness?'warn':'info'}>
        <div className="space-y-2 text-sm">
            <p className="font-semibold">Maintenance windows require confirmed readiness</p>
            <p className="break-words">{message}</p>
            {action?<Button variant="secondary" onClick={go}>{action}</Button>:<div className="flex flex-wrap gap-2">
                {first&&(permissions.plan||tabs[first.key]||first.key==='posting')&&<ReadinessLink issue={first} onGo={onGo}/>}
                <Button variant="secondary" onClick={()=>onGo('mnt-readiness-actions')}>
                    {issues.length?'Review blockers ('+issues.length+')':'Go to readiness'}
                </Button>
            </div>}
        </div>
    </Alert>;
}
