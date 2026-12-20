import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=(name)=>readFileSync(new URL('../../src/org/'+name,import.meta.url),'utf8');
test('work request separates Request, Work Assessment, Assessment Tasks and Summary in the top menu',()=>{
 const ui=src('WorkRequests.tsx');
 assert.match(ui,/aria-label='Work request menu'/);
 assert.doesNotMatch(ui,/grid-cols-\[64px_minmax\(0,1fr\)\]/);
 assert.doesNotMatch(ui,/Related or duplicate request/);
 assert.doesNotMatch(src('MntWorkOrder.tsx'),/lg:grid-cols-\[260px/);
 assert.match(ui,/\['request','Work Request'/);
 assert.match(ui,/\['assessment','Work Assessment'/);
 assert.match(ui,/\['tasks','Assessment Tasks'/);
 assert.match(ui,/\['summary','Summary'/);
 assert.match(ui,/overflow-x-hidden/);
 assert.doesNotMatch(ui,/flex gap-2 overflow-x-auto pb-1'>\s*\{buttons.map/);
});
test('failure mode and assembly selection belong to assessment, not request enrichment',()=>{
 const ui=src('WorkRequests.tsx');
 assert.doesNotMatch(ui,/function EnrichRequest/);
 assert.doesNotMatch(ui,/Add assembly & details|Complete missing request details and impacts/);
 assert.ok(ui.includes("label='Assembly to assess (optional)'"));
 assert.match(ui,/title='2\. Failure mode \*'/);
 assert.match(ui,/assemblyId, natureCode: nature/);
});
test('activities start as a list, with add action and individual editor with separate Tools and Equipment',()=>{
 const ui=src('MntTaskAssessment.tsx');
 assert.match(ui,/useState<TaskAssessment\[]>\(/);
 assert.match(ui,/useState<number\|null>\(null\)/);
 assert.match(ui,/\+ Add activity/);
 assert.match(ui,/\['Assessment setup','Internal Task','Spares','Services','Resources','Tools','Equipment','Safety','Safety Review','Review'\]/);
 assert.match(ui,/<AddSpare /,'Spares are added from the selected warehouse, the catalogue or free text');
 assert.match(ui,/Warehouse \(select first\)/);
 assert.match(ui,/Save activity<\/Button>/);
 assert.match(ui,/Done — back to activities/);
 assert.match(ui,/Save assessment for review/);
});
test('reviewer is read-only and task changes are not lost silently on navigation',()=>{
 const tasks=src('MntTaskAssessment.tsx');
 const ui=src('WorkRequests.tsx');
 assert.match(tasks,/if\(!editable\)return <div/);
 assert.match(tasks,/<ReviewAssessment tasks=\{\[task\]\}/);
 assert.match(ui,/tasksDirty&&!\(await appConfirm/);
 assert.match(ui,/function AssessmentSummary/);
 assert.match(ui,/canReview/);
 assert.match(ui,/editable=\{can.assess&&!can.reviewAssessment\}/);
 assert.match(ui,/if \(can.assess && !can.reviewAssessment\)/);
});

test('awaiting assessment action is visible without a saved draft and explains denied authority',()=>{const ui=src('MntWorkOrder.tsx');assert.match(ui,/wo\.workflowCode==='WO010'/);assert.match(ui,/Continue assessment/);assert.match(ui,/disabled=\{!can\.assess\} onClick=\{openAssessment\}/);assert.match(ui,/assessmentBlockReason/);assert.match(ui,/classificationSaved\(wo\)/);});

test('service assessment excludes commercial sourcing and Resources is internal-only',()=>{const ui=src('MntTaskAssessment.tsx'),sourcing=src('mntSourcing.tsx');assert.match(ui,/title='Resources'/);assert.match(sourcing,/Specialist personnel required for this service/);assert.doesNotMatch(ui,/title='External specialist resource'/);assert.doesNotMatch(sourcing.slice(sourcing.indexOf('export function ServiceEditor'),sourcing.indexOf('// ----- Work-order task')),/Supplier category and vendors|Execution date|num\('expectedCost'/);});

test('mobile resource role summaries drill into subtask allocations and overhead is planning-only',()=>{const assess=src('MntTaskAssessment.tsx'),plan=src('MntWorkOrder.tsx');assert.match(assess,/Decrease .*headcount/);assert.match(assess,/Increase .*headcount/);assert.match(assess,/<details key=\{r.roleCode\}/);assert.match(assess,/formatHours\(r.persons\*r.hours\)/);assert.doesNotMatch(assess,/Additional overhead resources|including overhead/);assert.match(plan,/Additional overhead resources/);assert.match(plan,/Add overhead role/);});

test('equipment task safety is registry-first and bulk catalogue adoption is supported',()=>{const assessment=src('MntTaskAssessment.tsx'),registry=src('EquipmentTasks.tsx'),picker=src('MntGenericTaskPicker.tsx');assert.match(assessment,/Equipment task safety/);assert.match(assessment,/registryReady\(task\)/);assert.match(assessment,/Previously recorded work risks/);assert.doesNotMatch(assessment,/Additional work-specific hazards/);assert.match(registry,/Safety equipment and safeguards/);assert.match(registry,/Organization task risk references/);assert.match(registry,/taskCodes:codes.slice/);assert.match(picker,/Adopt selected/);});

test('the shared safety editor has no subtask matching requirement and reviews generic screening answers',()=>{const assessment=src('MntTaskAssessment.tsx'),registry=src('EquipmentTasks.tsx');assert.match(registry,/const safetyOnly=!canEditDefinition\|\|!definitionOpen/);assert.match(registry,/Reclassify task/);assert.match(registry,/classificationReviewed/);assert.match(assessment,/<EquipmentTasks key=/);assert.doesNotMatch(assessment,/initialSteps=\{legacySteps/);const api=readFileSync(new URL('../../backend/safEquipment.ts',import.meta.url),'utf8');assert.doesNotMatch(api,/JSON.stringify\(steps\)!==JSON.stringify\(workSteps\)/);});

test('work assessment exposes program review tabs, cost and resource summary and explicit planning handoff',()=>{const ui=src('MntTaskAssessment.tsx');assert.match(ui,/Safety Review/);assert.match(ui,/LOTO Program/);assert.match(ui,/Short Intervention Program/);assert.match(ui,/FinalAssessmentSummary/);assert.match(ui,/Assessment commitment and planning handoff/);assert.match(ui,/Commit assessment/);assert.match(ui,/Submit for planning/);assert.match(ui,/setInterval\(refresh,15000\)/);assert.match(ui,/border-emerald-500/);const api=readFileSync('backend/maintenance.ts','utf8');assert.match(api,/case 'commit_task_assessment'/);assert.match(api,/case 'submit_committed_assessment'/);assert.match(api,/committedDraft.tasks/);});

test('Assessment safety review and PDF are scoped to selected tasks, with conditional program tabs and described mitigation',()=>{const ui=src('MntTaskAssessment.tsx'),pdf=src('assessmentSummaryPdf.ts');assert.match(ui,/assembleTaskRiskReport\(\{\.\.\.data,tasks:\[record\]\}/);assert.match(ui,/scope.loto.length\?\[\['loto'/);assert.match(ui,/scope.short.length\?\[\['short'/);assert.match(ui,/row.mitigation.map/);assert.match(ui,/Download assessment summary PDF/);assert.match(pdf,/if\(energy\)/);assert.match(pdf,/if\(devices\)/);assert.match(pdf,/scope.rows.map/);assert.match(pdf,/r.mitigation.join/);});

test('assessment task cards omit the long description and preserve task title and summary chips',()=>{
 const ui=src('MntTaskAssessment.tsx');
 const start=ui.indexOf("if(current===null)return");
 const end=ui.indexOf("if(!editable)return",start);
 assert.ok(start>=0&&end>start);
 const list=ui.slice(start,end);
 assert.doesNotMatch(list,/\{t\.description\}/);
 assert.match(list,/t\.title\|\|t\.description\|\|'Untitled task'/);
 assert.match(list,/onClick=\{\(\)=>openTask\(i\)\}/);
 assert.match(list,/t\.spares\?\.length/);
 assert.match(list,/t\.services\?\.length/);
 assert.match(ui,/legacySteps\(task\.subtasks,task\.description\)/);
});

test('assessment footer keeps Back, icon-only Delete and Next on a single centered row',()=>{
 const ui=src('MntTaskAssessment.tsx');
 const footer=ui.slice(ui.indexOf("aria-label='Task assessment navigation'"));
 assert.match(ui,/grid-cols-\[minmax\(0,1fr\)_auto_minmax\(0,1fr\)\]/);
 const back=footer.indexOf('>Back</Button>');
 const remove=footer.indexOf("aria-label='Delete task'");
 const next=footer.indexOf('>Next</Button>');
 assert.ok(back>=0&&back<remove&&remove<next);
 assert.match(footer,/disabled=\{step===0\} onClick=\{\(\)=>setStep\(i=>assessmentSectionStep\(sections,i,-1,reuseSafety\)\)\}/);
 assert.match(footer,/disabled=\{step===sections.length-1\} onClick=\{\(\)=>setStep\(i=>assessmentSectionStep\(sections,i,1,reuseSafety\)\)\}/);
 assert.match(footer,/<Trash2 className='h-5 w-5' aria-hidden='true'\/><\/Button>/);
 assert.match(footer,/setDirty\(true\);setTasks\(old=>old.filter\(\(_,i\)=>i!==current\)\);setCurrent\(null\)/);
 assert.doesNotMatch(footer,/Previous section|Next section|>Remove task</);
});

test('Confirmed work order classification is sequential and gates all task entry',()=>{
 const ui=src('MntWorkOrder.tsx'),wr=src('WorkRequests.tsx'),api=readFileSync('backend/maintenance.ts','utf8');
 const confirm=wr.slice(wr.indexOf("{mode === 'to_assess'"),wr.indexOf("{mode === 'assess'",wr.indexOf("{mode === 'to_assess'")));
 assert.doesNotMatch(confirm,/type='date'|scheduledStart:|scheduledEnd:/);
 assert.match(ui,/data-technical-classification/);
 assert.match(ui,/Save &amp; continue/);
 assert.match(ui,/Confirm conversion of all/);
 assert.match(wr,/Start Technical Classification/);
 assert.doesNotMatch(ui,/Which maintenance type\?/);
 assert.match(ui,/!classificationSaved\(wo\)/);
 assert.match(ui,/Today or any future date/);
 assert.match(api,/technicalClassificationIssue\(d\)/);
 assert.match(api,/expectedStart:'',expectedEnd:'',expectedDateSource:'unavailable'/);
});

test('classification uses a bounded full-screen workspace, vertical scroll and fixed confirmation footer',()=>{
 const wr=src('WorkRequests.tsx'),ui=src('MntWorkOrder.tsx');
 assert.match(wr,/if\(classifying\)return <div data-wr-classification className=\{screen.className\+' min-h-0 min-w-0 overflow-hidden gap-2'\}/);
 assert.match(ui,/data-classification-scroll className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto/);
 assert.match(ui,/touchAction:'pan-y'/);
 assert.match(ui,/scrollBody.current.scrollTop=0/);
 assert.match(ui,/data-assembly-confirmation/);assert.match(ui,/!changingAssembly\?<Card/);
 assert.match(ui,/setChangingAssembly\(true\)\}>Change/);
 assert.match(ui,/onClick=\{advance\}><CheckCircle2 size=\{18\}\/> OK/);
 assert.match(ui,/onPick=\{v=>\{set\('assemblyId',v\);setChangingAssembly\(false\);\}\}/);
 assert.match(ui,/data-classification-actions[\s\S]*Confirm conversion of all[\s\S]*onClick=\{saveDraft\}/);
 assert.match(wr,/setConfirmedOrders\(codes\)/);
 assert.match(wr,/confirmedOrders.map/);
});

test('priority belongs to the request and the original brief stays above scrolling content',()=>{
 const wr=src('WorkRequests.tsx'),ui=src('MntWorkOrder.tsx'),api=readFileSync('backend/maintenance.ts','utf8');
 assert.match(wr,/classificationVersion:4,maintenanceCategoryCode:categoryCode,priorityCode/);assert.match(wr,/action: 'edit', title, description, priorityCode/);
 assert.doesNotMatch(ui,/What is the priority\?/);assert.doesNotMatch(wr,/id='as-prio'/);assert.match(api,/priority=pick\(l.priorities,str\(request.data.priorityCode\),'Work Request priority'\)/);
 const brief=wr.indexOf('data-wr-pinned-brief'),scroll=wr.indexOf("overflow-x-hidden overflow-y-auto overscroll-contain px-1 py-3 sm:px-4",brief);assert.ok(brief>0&&scroll>brief);
 assert.match(wr,/data-wr-pinned-brief className='shrink-0/);assert.ok(ui.indexOf('data-original-notification')<ui.indexOf('<TextArea label="Describe the technical gap observed *"'));
});

test('activity adoption is scoped by the persisted work order and never falls back to unfiltered generic tasks',()=>{
 const api=readFileSync('backend/maintenance.ts','utf8'),ui=src('MntTaskAssessment.tsx');
 const start=api.indexOf("'POST /api/org/mnt/assessment/activities'");
 const route=api.slice(start,api.indexOf("'POST /api/org/mnt/tasks/generic'",start));
 assert.match(route,/orgRoute\('org.mnt.assessment.activities','MNT.assessment.edit'/);
 assert.match(route,/await requireWorkOrderAssessor\(ctx,doc\)/);
 assert.match(route,/assemblyId=str\(d.assemblyId\),categoryCode=str\(d.maintenanceCategoryCode\),subcategoryCode=str\(d.maintenanceSubcategoryCode\)/);
 assert.match(route,/place.unit\?\.id!==str\(d.unitId\)\|\|place.defaultAssetTag!==str\(d.assetTag\)/);
 assert.match(route,/a.assemblyId===assemblyId&&a.categoryCode===categoryCode&&a.subcategoryCode===subcategoryCode/);
 assert.match(route,/detail.activity.maintenanceCategoryCode\)!==categoryCode\|\|str\(detail.activity.maintenanceSubcategoryCode\)!==subcategoryCode/);
 assert.doesNotMatch(route,/ctx.body.(assemblyId|categoryCode|subcategoryCode)/);
 assert.match(ui,/recordType!=='wo'&&<GenericTaskPicker/);
 assert.match(ui,/Suggested activities/);
 assert.match(ui,/label='Tasks' itemLabel='task'/);
 assert.match(ui,/label='Activity name \*'/);
 assert.match(ui,/subtaskDurations:durations/);
});

test('adopted asset activity identity survives draft and validated assessment and is not editable instructions',()=>{
 const api=readFileSync('backend/maintenance.ts','utf8'),validation=readFileSync('backend/maintenanceTaskAssessment.ts','utf8'),ui=src('MntTaskAssessment.tsx');
 assert.match(api,/await verifyAssetActivityReferences\(ctx,doc,b.tasks as Obj\[\]\)/);
 assert.match(api,/await verifyAssetActivityReferences\(ctx,record,tasks as unknown as Obj\[\]\)/);
 assert.match(api,/previous&&stableJson\(previous\)!==stableJson\(ref\?\?null\)/);
 assert.match(api,/detail.version!==ref.version/);
 assert.match(validation,/assetActivityReference:assetRef/);
 assert.match(ui,/assetActivityReference:detail.assetActivityReference/);
 assert.match(ui,/t.assetActivityReference\?\.activityCode===a.activityCode/);
 assert.match(api,/equipmentTaskSafetySnapshot/);
});

test('confirmed solution preloads the initial local activity and ordered catalogue tasks appear before adoption',()=>{
 const api=readFileSync('backend/maintenance.ts','utf8'),catalogue=readFileSync('backend/libraryStandardTypes.ts','utf8'),ui=src('MntTaskAssessment.tsx');
 assert.match(api,/solution=str\(d.solutionScope\)/);
 assert.match(api,/readCandidateActivityIndex\(\[\{assemblyId,assemblyName:place.assembly.name,reference\}\],true\)/);
 assert.match(catalogue,/includeTaskPreview=false/);
 assert.match(catalogue,/taskPreview:tasks.map\(\(t,i\)=>\(\{sequence:i\+1/);
 assert.match(ui,/title:recordType==='wo'&&!tasks.length\?\(activities.data\?\.solution\|\|''\).slice\(0,120\)/);
 assert.match(ui,/aria-label='Catalogue tasks'/);
 assert.match(ui,/a.taskPreview.map\(t=>/);
 assert.match(ui,/\+ Add task/);
});

test('WO activity adoption uses configured assembly task and SAF proposals, not just master summaries',()=>{
 const api=readFileSync('backend/maintenance.ts','utf8'),ui=src('MntTaskAssessment.tsx'),safety=src('EquipmentTasks.tsx');
 assert.match(api,/await readSiteCatalogueActivity\(ctx,assemblyId,reference,activityCode\)/);
 assert.match(api,/site_catalogue_activities\/\$\{assemblyId\}~\$\{a.activityCode\}/);
 assert.match(api,/saved\?\.data.adopted===false/);
 assert.match(api,/configuredSafety:\{revision:configured.revision,matrixVersion:configured.matrixVersion,tasks:configuredTasks,executionAuthorized:false\}/);
 assert.match(ui,/assemblySafety=\{configuredSafety.data\?\.assetActivityReference.activityCode===task.assetActivityReference\?\.activityCode/);
 assert.match(safety,/initialProposalRows\(assemblySafety,data\)/);
 assert.match(safety,/p.decision.code!==first.decision.code/);
 assert.match(safety,/count.get\(h\)===1&&!inherited.has\(h\)/);
 assert.match(safety,/before:sameMatrix\?row.before:\{\},after:sameMatrix\?row.after:\{\}/);
 assert.match(safety,/Adopt configured risk/);
 assert.match(ui,/Verify the selected assembly and scope before adopting an activity/);
});
