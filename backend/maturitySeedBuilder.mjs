// Builds the GitHub-maintained starter maturity catalog. The complete assessment
// library is authored and reviewed separately; these examples are not certification criteria.
import { writeFileSync } from 'node:fs';
import themeText from './maturityThemes.mjs';

const definitions = [
 ['5S','5S'],
 ['AC','Asset Care and Management'],
 ['AM','Autonomous Maintenance'],
 ['TEA','Teamwork'],
 ['SUS','Sustainability'],
 ['OHS','Safety and Health'],
 ['QMS','Quality'],
 ['ENV','Environment'],
 ['LDR','Leadership and Accountability'],
 ['SKL','Skills and Capability Development'],
 ['CI','Continuous Improvement and Problem-Solving'],
 ['STW','Standard Work and Process Management'],
 ['DAT','Digital and Data Capability'],
 ['RSK','Risk, Compliance and Resilience'],
 ['CUS','Customer and Service Focus'],
];
const stages = [
 {code:'ESTABLISH',name:'Establish'}, {code:'DEVELOP',name:'Develop'},
 {code:'EMBED',name:'Embed'}, {code:'SUSTAIN',name:'Improve and Sustain'},
];
// One focused example per program, plus the five 5S themes. These are intentionally
// labelled as starter material rather than presented as exhaustive content.
const examples = {
 '5S':[
  [1,'Unnecessary items are identified and removed','How does the team distinguish necessary items and remove or control those that are not needed?','A documented sorting rule and designated review area; dated review and disposition records.'],
  [2,'Needed items have a defined, visible place','How does the team establish, identify and maintain locations for items needed for the work?','Agreed layout, location labels and observations of items in their designated places.'],
  [3,'Cleaning includes checking for abnormalities','How do people clean the workplace and identify abnormalities during routine care?','Cleaning standards, completed checks and reported abnormalities.'],
  [4,'Workplace standards are accessible and followed','How are workplace standards documented, communicated and applied across relevant shifts?','Current workplace standards, briefings and observations across shifts.'],
  [5,'Workplace standards are sustained','How does the team check whether agreed 5S practices are sustained and address recurring deterioration?','Assessment history, corrective actions and follow-up observations.'],
 ],
 'AC':[[9,'Maintainability is considered in equipment specifications','How are maintenance and operations involved before applicable equipment specifications are finalized?','Approved specifications, review records, acceptance actions and lessons learned.']],
 'AM':[[5,'Equipment users identify and report abnormalities','How do trained equipment users identify abnormalities and hand them to the appropriate team?','Inspection records, defect reports and response history.']],
 'TEA':[[3,'Teams exchange essential handover information','How do outgoing and incoming teams communicate open work, risks and changes?','Handover records, team interviews and examples of followed-up issues.']],
 'SUS':[[2,'Energy performance is monitored and improved','How does the site establish energy measures, review performance and act on material deviations?','Energy measures, review records and documented improvement actions.']],
 'OHS':[[4,'Critical safety controls are verified','How does the site identify and verify controls for its significant safety risks?','Risk assessments, control verification records and unresolved exceptions.']],
 'QMS':[[4,'Quality requirements are controlled during work','How do people know the applicable quality requirements and respond when output falls outside them?','Current specifications, checks and nonconformance records.']],
 'ENV':[[4,'Water and effluent controls are monitored','How are applicable water and effluent controls monitored and exceptions addressed?','Applicable requirements, monitoring records and corrective actions.']],
 'LDR':[[6,'Leaders review commitments and follow-up','How do leaders review performance, assign follow-up and check whether decisions are carried out?','Review minutes, decisions, assigned actions and follow-up records.']],
 'SKL':[[6,'Competence is verified against role requirements','How is a person’s capability verified before they are assigned work requiring that competence?','Role requirements, verification records and authorized assignments.']],
 'CI':[[5,'Recurring problems are analysed using evidence','How do teams investigate recurring losses and test whether proposed causes are supported?','Problem records, analysis, supporting observations and agreed actions.']],
 'STW':[[7,'People follow current work standards','How does the organization make current standards available and check that work follows them?','Current standards, briefings and observations of work.']],
 'DAT':[[3,'Important operational data has a defined owner','How are ownership, completeness and correction of important operational data managed?','Data ownership, quality checks and issue correction records.']],
 'RSK':[[2,'Applicable obligations are identified and reviewed','How does the site maintain and review the obligations relevant to its activities?','Obligations register, owners, review dates and follow-up records.']],
 'CUS':[[6,'Customer feedback is recorded and resolved','How are internal or external customer concerns recorded, assigned and resolved?','Feedback records, assigned actions, responses and closure checks.']],
};
// Light first-stage examples for every 5S theme, to show how a complete assessment feels. The full library comes separately.
examples['5S'].push(
 [1,'A sorting rule is agreed','Has the team agreed what stays in the area, what goes, and who decides?','A photo of the rule or of the review area.','ESTABLISH'],
 [2,'Places are marked','Are the places for tools and materials marked, so that a missing item is seen?','Photos of marked places.','ESTABLISH'],
 [3,'A cleaning plan exists','Is it written down what is cleaned, how often and by whom?','The plan, with a photo of the area.','ESTABLISH'],
 [6,'Leaders look at the area','Do leaders visit the area and talk about its condition?','A photo or record of a recent visit.','ESTABLISH'],
 [7,'People know the basics','Were the people of the area shown what 5S asks of them?','An attendance record or a photo of the briefing.','ESTABLISH'],
 [4,'One standard is on display','Is a picture of the good condition shown where the work is done?','A photo of the standard in place.','ESTABLISH'],
 [5,'Checks are planned','Is it agreed when the area is checked and by whom?','The check plan.','ESTABLISH'],
 [8,'Findings are followed up','Do findings of the last assessment have a person and a date?','Improvement actions in MEMS.','ESTABLISH'],
);
const programs=definitions.map(([code,name])=>{
 const themes=themeText[code].map(([label,description],i)=>({code:`MAT-THM-${code}-${String(i+1).padStart(2,'0')}`,name:label,description}));
 const criteria=(examples[code]||[]).map(([themeNo,title,question,evidence,stage='EMBED'],i)=>({
  code:`MAT-CRI-${code}-${String(themeNo).padStart(2,'0')}-${String(i+1).padStart(3,'0')}`,
  themeCode:themes[themeNo-1].code,stage,title,question,
  guidance:'Consider all applicable areas and shifts. Record a reason for exclusions. Use the highest level supported by the reviewed evidence.',
  evidenceExamples:evidence,visualGuidance:'Use a relevant approved photograph, diagram or document example where it helps the assessor.',
  references:[],levels:[
   {level:1,description:`No defined or repeatable practice is established for: ${title.toLowerCase()}.`},
   {level:2,description:`Some people address ${title.toLowerCase()}, but practices and records are inconsistent.`},
   {level:3,description:`The requirements and responsibilities for ${title.toLowerCase()} are defined and applied in the assessed scope.`},
   {level:4,description:`Application of ${title.toLowerCase()} is checked, exceptions are tracked and results are reviewed.`},
   {level:5,description:`The practice for ${title.toLowerCase()} is sustained and improved using evidence of its effectiveness.`},
  ]
 }));
 return {code:`MAT-PRG-${code}`,name,contentStatus:'starter',stages,themes,criteria};
});
writeFileSync(new URL('./maturityCatalog.json',import.meta.url),JSON.stringify({formatVersion:1,version:'0.3.0-starter',replaces:['0.1.0-starter','0.2.0-starter'],status:'starter',description:'Agreed program and theme structure with limited example criteria. Further criteria and source review are required.',programs},null,2)+'\n');
