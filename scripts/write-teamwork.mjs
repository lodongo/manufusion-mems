// Builds the authored Teamwork release into the existing GitHub master. Other
// programs and the eight established Teamwork theme identities are retained.
import {readFileSync, writeFileSync} from 'node:fs';

const path = 'backend/maturityCatalog.json';
const root = JSON.parse(readFileSync(path, 'utf8'));
const program = root.programs.find(p => p.code === 'MAT-PRG-TEA');
if (!program || program.themes.length !== 8 || program.criteria.length !== 1 || root.version !== '0.18.0-starter') throw Error('Unexpected catalog: do not overwrite a newer master.');

// Each row is one distinct, stage-specific assessment claim. The script only
// supplies the common assessment machinery; it does not invent the claims.
const rows = {};
let current = '';
for (const line of readFileSync('scripts/teamwork-subjects.txt','utf8').trim().split('\n')) {
  if (line.startsWith('@')) { current = line.slice(1); rows[current] = {}; continue; }
  const stage = {E:'ESTABLISH',D:'DEVELOP',B:'EMBED',S:'SUSTAIN'}[line[0]];
  if (!stage || !current || rows[current][stage]) throw Error(`Bad subject row: ${line}`);
  rows[current][stage] = line.slice(2).split(';').map(x => x.trim()).filter(Boolean);
}
const [P,I,C,A,L,H,F] = [
 ['People engagement','International Organization for Standardization','https://www.iso.org/standard/69979.html'],
 ['Workplace cooperation and workforce management','International Labour Organization','https://www.ilo.org/score'],
 ['Working together and continuous improvement','Shingo Institute','https://shingo.org/shingo-model/'],
 ['Planning an induction','Acas, United Kingdom','https://www.acas.org.uk/inductions/planning-an-induction-programme'],
 ['Labour standards and country ratifications','International Labour Organization','https://www.ilo.org/normlex/'],
 ['Discipline and grievance guidance','Acas, United Kingdom','https://www.acas.org.uk/acas-code-of-practice-on-disciplinary-and-grievance-procedures/html'],
 ['Feedback and performance support','Acas, United Kingdom','https://www.acas.org.uk/performance-management']
].map(([title,publisher,url])=>({title,publisher,url}));
const sourceFor = (kind) => ({general:[P,I],voice:[I,L],people:[P,L],hr:[A,I],discipline:[H,L],performance:[F,P],improvement:[I,C]})[kind];
const countrySources = [
 ['Kenya: labour laws and regulations','Ministry of Labour and Skills Development','https://www.labour.go.ke/laws-regulations'],
 ['Uganda: Employment Amendment Act 2026','Uganda Legal Information Institute','https://ulii.org/en/akn/ug/act/2026/10/eng@2026-06-05'],
 ['Tanzania: Employment and Labour Relations Act','TanzLII','https://tanzlii.org/en/akn/tz/act/2004/6/eng@2025-03-14'],
 ['South Africa: Labour Relations Act','South African Government','https://www.gov.za/documents/labour-relations-act'],
 ['Ghana: Labour Act 2003','Ministry of Employment and Labour Relations','https://www.melr.gov.gh/files/publications/Labour_Act_-_2003.pdf']
].map(([title,publisher,url])=>({title,publisher,url}));
const focus = {
 '09':'Compare the reporting line and planned coverage with the people actually available, including the handoff to HR.',
 '10':'Listen for orientation, disagreement, agreed routines, effective work and transition. A team may move between them.',
 '01':'Follow an objective from the site plan to a real team decision and ask who receives the output.',
 '11':'Ask separately how the leader adapts support, gives authority and responds to a challenge.',
 '02':'Follow a task across two roles and ask each person who decides and who provides cover.',
 '12':'Follow one meeting issue through its decision, owner, due date and feedback to the shift.',
 '03':'Compare the outgoing and incoming accounts of the same open work, risk and next owner.',
 '04':'Follow a request from the sending function to acceptance and handback by the receiving function.',
 '06':'Ask a worker and leader to explain the same decision boundary and what happens outside it.',
 '13':'Trace an issue to the first receiver, acknowledgement, next escalation and answer to the reporter.',
 '05':'Ask privately about the availability and trustworthiness of support without asking for a personal allegation.',
 '14':'Check how workers can participate and receive a response without revealing who raised a concern.',
 '15':'Ask the authorised HR contact to identify the local rule, the worker contact and the independent support route.',
 '07':'Check how feedback is invited and followed up, and how a confidential grievance can go beyond the leader.',
 '16':'Check participation, workload and whether feedback changed anything; do not ask for medical histories.',
 '17':'Compare the task skill needed with an actual learning opportunity and an appropriate competence check.',
 '18':'Ask members on different shifts whether they were included and whether an activity helped their work.',
 '08':'Follow an employee idea or problem from evidence and a named action to verification of its effect.',
 '19':'Recalculate a sample figure from its source and check the definition, period and missing denominator.',
 '20':'Ask how contributions are recognised and how the criteria avoid discouraging safety reporting.',
 '21':'Trace a redacted service question from contact through response, protecting the identity and case details.',
 '22':'Ask an authorised HR reviewer how role criteria, selection evidence and candidate privacy were checked.',
 '23':'Follow a newcomer from preparation and welcome through role instruction, support and feedback.',
 '24':'Check the review process and follow-up with the employee and an authorised HR reviewer, without individual ratings.',
 '25':'Check how opportunities and role-related criteria are communicated, then ask about access without naming candidates.',
 '26':'Ask an authorised reviewer to verify notice, response, impartiality and appeal against the local procedure.',
 '27':'Follow a transition through responsibility handover, knowledge transfer and optional private feedback.'
};
// name, illustration, KPI codes, primary standard, evidence, practical caution, source group
const meta = {
 '09':['Organisation Design and Team Structure','leadership',['MOR09','MOR07'],'ISO-30409','an organisation chart, shift cover and an anonymised vacancy plan','Check the real staffing of day and night shifts, not only the approved structure.','general'],
 '10':['Team Formation, Development and Transitions','formation',['MOR01','MOR02'],'TUCKMAN','a team agreement, a transition plan and conversations with members','Teams can revisit earlier formation stages after change; do not force a fixed sequence.','general'],
 '01':['Shared Purpose, Strategy and Systems Thinking','leadership',['DEL10','MOR01'],'SHINGO','a team purpose, a work plan and an example of a shared decision','Ask how the work affects the next team and the person who receives its output.','improvement'],
 '11':['Leadership and Situational Leadership','leadership',['MOR01','MOR06'],'ISO-10018','a leader routine, a coaching example and staff feedback','Speak with people separately and include the shifts the leader sees least.','general'],
 '02':['Roles, Responsibilities and Accountability','leadership',['MOR05','DEL04'],'ISO-10018','a role description, a responsibility map and a real handover','Check what people actually do when responsibility crosses a team boundary.','general'],
 '12':['Team Operating Routines and Meetings','improvement',['DEL04','MAT02'],'ILO-SCORE','an agenda, an action record and a decision sent to the next shift','A full calendar is not proof that people were heard or that actions helped.','improvement'],
 '03':['Communication, Information and Shift Handover','handover',['MOR15','DEL04'],'ILO-SCORE','a redacted handover, an open-work list and an incoming-shift confirmation','The incoming person should understand outstanding work, risks and ownership. Task turnaround is not proof of a shift handover.','general'],
 '04':['Shift Handover and Cross-Functional Collaboration','handover',['DEL07','MAT02'],'ILO-SCORE','an agreed request, the receiving team response and a handback','Ask both the team sending work and the team receiving it.','improvement'],
 '06':['Autonomy, Delegation and Decision-Making','leadership',['MOR01','GOV03'],'ISO-10018','a decision-rights guide, a team decision and an escalation','Autonomy stays within safety, legal, financial and competence limits.','general'],
 '13':['Escalation and Response','handover',['DEL07','MAT02'],'ILO-SCORE','an escalation route, a redacted issue and its response','Check an alternative route when the normal contact is unavailable or involved in the concern.','general'],
 '05':['Trust, Respect, Inclusion and Psychological Safety','voice',['MOR12','MOR01'],'ISO-45003','an accessible reporting route, anonymised feedback and an improvement action','Do not request identities, medical information or personal allegations in an open assessment.','voice'],
 '14':['Employee Voice, Consultation and Freedom to Speak','voice',['MOR12','EFF17'],'ILO-CORE','a consultation plan, an anonymised response and feedback on what changed','Do not identify a person who raised a concern. Respect independent worker representation.','voice'],
 '15':['Employee Rights, Labour Relations and Fair Work','voice',['GOV01','MOR10'],'ILO-CORE','local rights information, a protected contact route and anonymised process checks','Applicable law and collective agreements depend on the jurisdiction; obtain qualified local advice.','voice'],
 '07':['Feedback, Difficult Conversations and Conflict Resolution','feedback',['MOR06','MOR01'],'ACAS-DG','a feedback route, a redacted action and a private conversation with consent','A people concern may need HR or an independent route; do not make an employee repeat a private allegation.','discipline'],
 '16':['Team Engagement, Satisfaction and Wellbeing','voice',['MOR01','MOR12'],'ISO-45003','an anonymised team pulse, a workload review and feedback on an action','Participation is voluntary. Do not infer a person\'s health or show small identifiable survey groups.','people'],
 '17':['Skills, Competence and Team Learning','onboarding',['MOR04','MOR05'],'ISO-30422','a skills matrix, a redacted learning plan and a competence check','Training attendance alone does not prove a person can safely perform the task.','hr'],
 '18':['Team Building, Relationships and Shared Identity','formation',['MOR01','EFF17'],'ISO-10018','a team agreement, an accessible activity and feedback from participants','Team building includes working together; social activities should not exclude or pressure anyone.','general'],
 '08':['Joint Problem-Solving and Operational Excellence','improvement',['EFF17','MAT02'],'ILO-SCORE','a problem statement, its action and the result after the change','People closest to the work should help test a cause and the effect of a solution.','improvement'],
 '19':['Team KPIs, Performance and Results','improvement',['MAT01','DEL10'],'ISO-30414','a KPI definition, source data and a team review','Show the count as well as the percentage. No denominator means no data, not zero.','general'],
 '20':['Recognition, Reward and Motivation','feedback',['MOR01','EFF17'],'ISO-10018','recognition criteria, a redacted example and employee feedback','Do not reward people for hiding incidents or require someone to accept public recognition.','people'],
 '21':['HR Partnership and Employee Services','feedback',['MOR14','MOR10'],'ISO-30415','an HR contact route, an anonymised request and its response','Assess the service without collecting payroll, medical or individual case details.','hr'],
 '22':['Workforce Planning, Recruitment and Selection','onboarding',['MOR09','MOR13'],'ISO-30405','an approved role, objective selection criteria and a redacted process review','Use lawful role-related criteria and ask HR to protect candidate identities.','hr'],
 '23':['Onboarding, Induction and Team Integration','onboarding',['MOR11','MOR04'],'ISO-30405','a redacted induction plan, a competence check and newcomer feedback','Do not wait for a maturity stage to provide essential safety instruction or respect employment rights.','hr'],
 '24':['Performance Management and Appraisals','feedback',['MOR06','MOR04'],'ISO-30422','a redacted review process, an agreed development action and employee feedback','Capability, unclear expectations and misconduct can need different responses. Do not collect individual appraisal content.','performance'],
 '25':['Career Development, Promotion and Succession','onboarding',['MOR13','MOR07'],'ISO-30415','published role criteria, a development route and anonymised selection-process evidence','A team without a promotion case can test readiness without claiming proven outcomes.','hr'],
 '26':['Discipline, Grievances and Fair Treatment','feedback',['GOV01','MOR12'],'ACAS-DG','a procedure, an anonymised process check and an independent appeal route','Use only information an authorised HR reviewer may disclose. Rules vary by country; protect every person involved.','discipline'],
 '27':['Employee Movement, Retention and Exit','formation',['MOR02','MOR07'],'ISO-30409','a redacted transition plan, a knowledge handover and aggregate feedback','Do not require a departing person to give private reasons. Separate no data from a zero rate.','hr']
};
const standards = [
 ['ISO-30409','ISO 30409:2016','International Organization for Standardization','Workforce planning','https://www.iso.org/standard/64150.html'],
 ['ISO-30405','ISO 30405:2023','International Organization for Standardization','Recruitment','https://www.iso.org/standard/79488.html'],
 ['ISO-30422','ISO 30422:2022','International Organization for Standardization','Learning and development','https://www.iso.org/standard/76365.html'],
 ['ISO-30415','ISO 30415:2021','International Organization for Standardization','Diversity and inclusion','https://www.iso.org/standard/71164.html'],
 ['ISO-30414','ISO 30414:2025','International Organization for Standardization','Human capital reporting','https://www.iso.org/standard/30414'],
 ['ISO-10018','ISO 10018:2020','International Organization for Standardization','People engagement','https://www.iso.org/standard/69979.html'],
 ['ISO-45003','ISO 45003:2021','International Organization for Standardization','Psychosocial risks','https://www.iso.org/standard/64283.html'],
 ['ILO-CORE','ILO fundamental principles and rights at work','International Labour Organization','Fundamental rights at work','https://www.ilo.org/fundamental-principles-and-rights-work'],
 ['ILO-SCORE','ILO SCORE workplace cooperation','International Labour Organization','Cooperation and responsible enterprises','https://www.ilo.org/score'],
 ['ACAS-DG','Acas code of practice on disciplinary and grievance procedures','Acas, United Kingdom','Fair processes; country-specific guidance','https://www.acas.org.uk/acas-code-of-practice-on-disciplinary-and-grievance-procedures/html'],
 ['TUCKMAN','Tuckman and Jensen, Stages of Small-Group Development Revisited, 1977','Group & Organization Studies','Team development hypothesis','https://journals.sagepub.com/doi/10.1177/105960117700200404'],
 ['SHINGO','Shingo Model','Shingo Institute','People and organisational excellence','https://shingo.org/shingo-model/']
].map(([code,name,publisher,topic,url])=>({code,name,publisher,kind:'guidance',topic,url,clauses:[],checkedOn:'2027-01-02'}));
for (const s of standards) { const at = root.standards.findIndex(x=>x.code===s.code); if(at<0)root.standards.push(s);else root.standards[at]={...root.standards[at],...s}; }

const confidential = new Set(['05','07','14','15','16','20','21','22','23','24','25','26','27']);
const criticalClaims = new Set([
 'Leaders explain that retaliation for raising a concern is unacceptable',
 'A confidential concern is not discussed in an open team meeting',
 'A person can raise a concern beyond their manager',
 'The team knows how to report an unsafe condition',
 'A person is not penalised for seeking advice on their rights',
 'Essential safety information is provided before relevant work starts',
 'A safety-critical gap is addressed before the affected work starts',
 'A sensitive complaint can bypass a person involved in it',
 'The employee has an opportunity to respond before a decision',
 'Access to case records is limited to authorised people',
 'An employee is not punished merely for raising a good-faith concern',
 'A team is not rewarded for suppressing safety reports'
]);
const stages = ['ESTABLISH','DEVELOP','EMBED','SUSTAIN'];
const lower = s=>s[0].toLowerCase()+s.slice(1);
const themeCode = code=>`MAT-THM-TEA-${code}`;
let next = 2;
const themes=[], objectives=[], criteria=[];
const order=['09','10','01','11','02','12','03','04','06','13','05','14','15','07','16','17','18','08','19','20','21','22','23','24','25','26','27'];
for (const number of order) {
 const [name, image, kpis, reference, evidence, caution, group] = meta[number];
 const block=rows[number]; if(!block)throw Error('Missing theme '+number);
 const t=themeCode(number);
 themes.push({code:t,name,description:caution});
 for(let i=1;i<=3;i++) objectives.push({code:`MAT-OBJ-TEA-${number}-${String(i).padStart(2,'0')}`,themeCode:t,title:number==='03'&&i===1?'Teams exchange essential handover information':`${['Understand and prepare','Put into practice','Review and improve'][i-1]}: ${name}`,description:''});
 for(const stage of stages) {
  const expected={ESTABLISH:7,DEVELOP:7,EMBED:8,SUSTAIN:9}[stage];
  if(block[stage]?.length!==expected)throw Error(`${number} ${stage}: expected ${expected}`);
  for(const [index,claim] of block[stage].entries()) {
   const preserved=number==='03'&&stage==='EMBED'&&index===0;
   const code=preserved?'MAT-CRI-TEA-03-001':`MAT-CRI-TEA-${number}-${String(next++).padStart(3,'0')}`;
   const title=preserved?'Teams exchange essential handover information':claim;
   const question=preserved?'How do outgoing and incoming teams communicate open work, risks and changes?':`What shows that ${lower(claim)}?`;
   const isCritical=criticalClaims.has(claim);
   const notes=`${caution} ${focus[number]} For this point, examine whether ${lower(claim)}. Look at ${evidence}. If there was no relevant case, use a realistic scenario and record that actual outcomes are not yet observed.`;
   const privacy=confidential.has(number)?' An authorised reviewer should use redacted examples and report findings without names or individual case details.':'';
   const sample={ESTABLISH:'up to 10 recent examples and expect at least 8 of 10',DEVELOP:'up to 10 recent examples across shifts and expect at least 9 of 10',EMBED:'up to 20 recent examples across shifts and expect at least 19 of 20',SUSTAIN:'up to 50 relevant examples or the available history and expect at least 49 of 50'}[stage];
   let test=isCritical?`${focus[number]} Check all applicable examples available, including different shifts, for this point: ${lower(claim)}. One serious rights or safety failure means level 3 is not met and needs immediate escalation through the protected route. If there are no cases, test a scenario and record that outcomes are unproven.${privacy}`:`${focus[number]} Check ${sample} for this point: ${lower(claim)}. If fewer exist, check all and state the sample size; if none exist, test a scenario and record that outcomes are unproven.${privacy}`;
   const common=`${claim}.`;
   let levels=[
    `There is no agreed way to show that ${lower(claim)}.`,
    `Some people can show that ${lower(claim)}, but ownership or coverage is unclear.`,
    `${common} The people concerned know how this works and can use the agreed route.`,
    `${common} An owner checks how it works and follows up exceptions.`,
    `${common} People affected help review an improvement, and it is checked again over time.`
   ].map((description,i)=>({level:i+1,description}));
   let checklist=[
    ['P1',2,'A person is named to coordinate this part of the work.','Name a person to coordinate this part of the work'],
    ['P2',3,common,`Resolve any gap so that ${lower(claim)}`],
    ['P3',3,'People affected can explain how they take part or obtain help.','Ask affected people how they can take part or obtain help'],
    ['P4',4,'The owner checks relevant examples or a realistic scenario.','Check relevant examples or a realistic scenario'],
    ['P5',4,'Any exception has an owner and a follow-up date.','Give each exception an owner and follow-up date'],
    ['P6',5,'People affected helped review an improvement.','Review an improvement with the people affected']
   ].map(([point,level,text,action])=>({code:point,level,text,action}));
   if(claim==='Improvement actions are verified by their due dates'){
    if(code!=='MAT-CRI-TEA-08-546')throw Error('The automatic action criterion code changed.');
    levels=[
     'Fewer than 60 of 100 actions due were verified on time. No records means the result is not measured.',
     'At least 60 of 100 actions due were verified by their due dates.',
     'At least 75 of 100 actions due were verified by their due dates.',
     'At least 85 of 100 actions due were verified by their due dates.',
     'At least 95 of 100 actions due were verified by their due dates.'
    ].map((description,i)=>({level:i+1,description}));
    checklist=[['P1',2,'At least 60% of due actions were verified on time.','Find why the overdue actions were delayed'],['P2',3,'At least 75% of due actions were verified on time.','Agree an owner and due date for every action'],['P3',3,'Actions still open after their due date are included.','Include open overdue actions in the review'],['P4',4,'At least 85% of due actions were verified on time.','Follow up overdue actions with their owners'],['P5',4,'A sample of verified dates agrees with the action records.','Check the recorded verification dates'],['P6',5,'At least 95% of due actions were verified on time.','Remove recurring causes of late verification']].map(([point,level,text,action])=>({code:point,level,text,action}));
    test='Use the MEMS figure for improvement actions due in this area in the last 90 days, including actions still overdue. Compare up to ten due dates and verification dates with their records. If none were due, the figure is unavailable; do not enter zero.';
   }
   const photos=[{file:`tea/${image}.webp`,caption:`AI-generated illustration: ${name}. It is an example, not a photograph of your workplace.`}];
   if(number==='04'&&stage==='ESTABLISH'&&index===5)photos.push({file:'ohs/team-lift.webp',caption:'Two people coordinate a lift. Follow the local handling assessment.',credit:'Health and Safety Executive, Crown copyright',license:'Open Government Licence v3.0. Contains public sector information published by the Health and Safety Executive',source:'https://www.hse.gov.uk/pubns/indg383.htm'});
   const refs=[reference,reference==='ISO-10018'?'ILO-SCORE':'ISO-10018'].map(standard=>({standard,clause:'',note:'Background for the team practice; apply local requirements separately.'}));
   if(['15','26'].includes(number))refs.push({standard:'LAW-NAT',clause:'',note:'Check the law and agreements applicable to this place.'});
   const c={code,themeCode:t,objectiveCode:`MAT-OBJ-TEA-${number}-${String(preserved?1:(index%3)+1).padStart(2,'0')}`,stage,...(isCritical?{critical:true}:{}),title,question,guidance:notes,evidenceExamples:evidence+'. Use redacted examples for personal information.',visualGuidance:'The guide illustration is fictional. It is not evidence of this workplace.',levels,checklist,
    guide:{notes,steps:[focus[number],`Check whether ${lower(claim)}.`, 'Give any gap an owner and follow it through.'],photos,screens:[{path:'maturity/actions',caption:'Improvement actions'}],sources:((number==='15'||number==='26')?[L,...countrySources]:sourceFor(group)).map(x=>({...x}))},
    links:[{label:'Improvement actions',path:'maturity/actions'}],references:refs,test,kpis};
   criteria.push(c);
  }
 }
}
program.themes=themes; program.objectives=objectives; program.criteria=criteria; program.contentStatus='review'; program.readyStages=stages;
root.formatVersion=2; root.replaces=[...new Set([...(root.replaces??[]),root.version])]; root.version='0.19.0-starter';
// Keep the other programs' formatting intact. Each Teamwork field remains on
// its own line; compact nested arrays avoid exceeding GitHub transfer limits.
const marker='__TEAMWORK_CRITERIA_FOR_SERIALIZATION__';
program.criteria=marker;
const formatted=JSON.stringify(root,null,1);
const needle=`"criteria": "${marker}"`;
if(formatted.split(needle).length!==2)throw Error('Teamwork serialization marker is not unique.');
const lines=criteria.map(c=>`    {\n${Object.entries(c).map(([key,value])=>`     ${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')}\n    }`).join(',\n');
writeFileSync(path,formatted.replace(needle,`"criteria": [\n${lines}\n   ]`)+'\n');
console.log(`Teamwork: ${themes.length} themes, ${objectives.length} objectives, ${criteria.length} criteria. Original handover: ${criteria.some(c=>c.code==='MAT-CRI-TEA-03-001')}.`);
