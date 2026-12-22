import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pmAllocationFindings} from '../../backend/maintenancePmPersonnelCore.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const person=(id,over={})=>({id,name:id.toUpperCase(),roleEligible:true,available:true,conflict:false,remainingTargetHours:null,missing:[],positions:['ELEC'],...over});
const base={hours:1,requiredRoles:[{code:'ELEC',count:1}],requiredSkills:['SK1'],requiredPeople:1};

test('a planner-named PM team proceeds; availability, rota, leave, overlap, loading, skills and headcount are advisory',()=>{
 const people=[person('a',{available:false,conflict:true,remainingTargetHours:0,missing:['SK1']})];
 const f=pmAllocationFindings(['a'],people,{...base,requiredPeople:2,namedTeam:true});
 assert.deepEqual(f.blockers,[]);
 assert.ok(f.warnings.some(w=>/not confirmed available/.test(w)));
 assert.ok(f.warnings.some(w=>/overlapping scheduled work/.test(w)));
 assert.ok(f.warnings.some(w=>/loading target/.test(w)));
 assert.ok(f.warnings.some(w=>/Required skills not covered: SK1/.test(w)));
 assert.ok(f.warnings.some(w=>/below the planned headcount of 2/.test(w)));
 const roles=pmAllocationFindings(['a'],[person('a',{roleEligible:false,positions:[]})],{...base,namedTeam:true});
 assert.deepEqual(roles.blockers,[]);assert.ok(roles.warnings.some(w=>/role eligibility not confirmed/.test(w)));
});

test('identity stays strict: outside the work-group pool, duplicates or no team never proceed',()=>{
 assert.match(pmAllocationFindings(['x'],[person('a')],{...base,namedTeam:true}).blockers.join(),/x: not in the work group personnel pool/);
 assert.match(pmAllocationFindings(['a','a'],[person('a')],{...base,namedTeam:true}).blockers.join(),/only one slot/);
 assert.match(pmAllocationFindings([],[person('a')],{...base,namedTeam:true}).blockers.join(),/Name the PM team/);
 const notNamed=pmAllocationFindings(['a'],[person('a',{roleEligible:false,positions:[]})],{...base,namedTeam:false});
 assert.match(notNamed.blockers.join(),/role not eligible for PM execution/);
 assert.match(notNamed.blockers.join(),/does not cover each assessed role/);
});

test('proposals, allocation, windows and the planning screen honour the planner allocation',()=>{
 const portfolio=read('backend/maintenancePmPortfolio.ts'),ops=read('backend/maintenanceOperations.ts'),capacity=read('backend/maintenanceCapacity.ts'),ui=read('src/org/MntPmCommonPlan.tsx'),dash=read('src/org/MntPmPlanningDashboard.tsx');
 assert.match(portfolio,/if\(namedAssignments&&ids\.length&&!fallback\)\{const f=pmAllocationFindings\(/);
 assert.match(portfolio,/status:'proposed',advisory:true,warnings/);
 assert.match(ops,/const verification=pmAllocationFindings\(ids,recommendation\.people/);
 assert.match(ops,/if\(ids\.length<requiredPersons&&!\(pmNamedTeam&&ids\.length>=directPersons\)\)throw/);
 // All allocations retain competency gaps and task-level training evidence, while selected coaching requires supervision before release.
 assert.match(ops,/const skillAssessment=await allocationSkills\(task,ids\),skillGaps=skillAssessment\.missing;/);
 assert.match(ops,/const trainingRequirements=coaching\.requirements;/);
 assert.match(ops,/Assign qualified supervision for the selected coaching skills before execution/);
 assert.match(ops,/plannerAuthoritative:verification\.warnings\.length>0/);
 assert.match(ops,/Planner-confirmed despite: /);
 assert.match(ops,/const constraints=pmState\?new Map/);
 assert.match(ops,/existing\?\.id\|\|'',!!pmState\);/);
 assert.match(capacity,/personnelAdvisory=false/);
 assert.match(capacity,/\(c\.active\?hard:warnings\)\.push\(key\+': no active maintenance execution role/,'execution role stays a hard requirement');
 assert.match(ops,/advisory:\[\.\.\.\(pmRotaAllows\(/);assert.match(ops,/plannerConfirmedDespite:advisories/);
 assert.doesNotMatch(ui,/label:'No approved leave conflict'/);
 assert.match(ui,/!p\.advisory\?\.length&&/,'suggestions still prefer people on duty');
 assert.match(ui,/planner allocation accepted/);
 assert.doesNotMatch(dash,/r\.start&&!r\.leaveConflict\)/);
});
