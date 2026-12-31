// Builds the GitHub-maintained starter maturity catalog. The complete assessment
// library is authored and reviewed separately; these examples are not certification criteria.
import { writeFileSync } from 'node:fs';

const definitions = [
 ['5S','5S',['Sort','Set in Order','Shine and Inspect','Standardize','Sustain','Leadership and Ownership','People, Skills and Participation','Assessment and Improvement']],
 ['AC','Asset Care and Management',['Strategy and Governance','Asset Information and Hierarchy','Asset Criticality and Risk','Reliability and Failure Management','Preventive and Predictive Maintenance','Work Identification, Planning and Scheduling','Execution and Handover','Spares, Tools and External Services','Early Equipment Management','Asset Lifecycle, Renewal and Disposal','Performance and Cost','Skills, Safety and Technical Standards']],
 ['AM','Autonomous Maintenance',['Ownership, Roles and Safety','Initial Cleaning and Inspection','Contamination and Difficult-to-Access Areas','Basic Care Standards','Abnormalities and Defect Handling','Operator Skills and Competence','Autonomous Routines and Visual Controls','Operator–Maintainer Collaboration','Performance and Improvement']],
 ['TEA','Teamwork',['Shared Purpose and Objectives','Roles and Responsibilities','Communication and Handover','Cross-Functional Coordination','Trust, Respect and Inclusion','Participation and Decision-Making','Feedback and Conflict Resolution','Joint Problem-Solving, Recognition and Learning']],
 ['SUS','Sustainability',['Strategy and Governance','Energy and Resource Efficiency','Climate and Emissions','Water and Material Stewardship','Circularity and Lifecycle Thinking','Responsible Supply Chain','People and Community','Sustainable Investment and Resilience','Measurement, Reporting and Improvement']],
 ['OHS','Safety and Health',['Leadership and Worker Participation','Safety Responsibilities and Obligations','Hazard Identification and Risk Assessment','Operational and Critical Controls','Occupational Health and Ergonomics','Contractor and Site Transport Safety','Emergency Preparedness','Incident Reporting and Learning','Safety Skills and Awareness','Verification, Performance and Culture']],
 ['QMS','Quality',['Quality Leadership and Objectives','Requirements and Specifications','Supplier and Incoming Quality','Process Controls and Quality at Source','Inspection, Testing and Calibration','Nonconforming Outputs and Traceability','Food Safety and HACCP, Where Applicable','Corrective Action and Problem-Solving','Skills and Quality Culture','Measurement, Auditing and Improvement']],
 ['ENV','Environment',['Environmental Leadership and Obligations','Environmental Aspects and Impacts','Air Emissions','Water and Effluent','Waste Management','Materials and Pollution Prevention','Land and Biodiversity','Environmental Emergency Response','Monitoring and Reporting','Awareness and Improvement']],
 ['LDR','Leadership and Accountability',['Direction and Objectives','Roles and Accountability','Leadership Behaviours','Communication and Engagement','Resources and Decision-Making','Performance Review','Ethics and Integrity','Cross-Functional Leadership','Change and Improvement']],
 ['SKL','Skills and Capability Development',['Role and Skill Requirements','Skills Assessment','Development Planning','Learning and Training','Coaching and On-the-Job Development','Competence Verification','Skills Coverage and Deployment','Knowledge Retention','Training Effectiveness and Improvement']],
 ['CI','Continuous Improvement and Problem-Solving',['Improvement Leadership and Culture','Opportunity and Loss Identification','Employee Ideas and Participation','Prioritization','Problem Analysis and Root Cause','Improvement Planning and Execution','Effectiveness and Benefits','Standardization and Knowledge Sharing','Sustainment']],
 ['STW','Standard Work and Process Management',['Process Ownership and Mapping','Standards and Work Instructions','Controls Embedded in Work','Document and Change Control','Training and Access','Deployment and Handover','Adherence and Verification','Process Performance','Review and Improvement']],
 ['DAT','Digital and Data Capability',['Digital Direction and Governance','Data Ownership and Standards','Data Capture and Quality','Systems and Workflow Integration','Analytics and Decision-Making','Infrastructure and Connectivity','Information Security and Privacy','Industrial Automation and Operational Technology','Digital Skills and Adoption','Resilience, Innovation and Improvement']],
 ['RSK','Risk, Compliance and Resilience',['Risk Governance and Responsibilities','Legal and Other Obligations','Risk Identification','Evaluation and Prioritization','Controls and Assurance','Escalation and Response','Business Continuity','Third-Party Risk','Monitoring, Audit and Improvement']],
 ['CUS','Customer and Service Focus',['Customer and Service Requirements','Service Commitments','Communication and Handover','Delivery and Reliability','Internal Customer Support','Complaints and Feedback','Resolution and Learning','Service Performance','Relationship and Service Improvement']],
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
const programs=definitions.map(([code,name,names])=>{
 const themes=names.map((label,i)=>({code:`MAT-THM-${code}-${String(i+1).padStart(2,'0')}`,name:label}));
 const criteria=(examples[code]||[]).map(([themeNo,title,question,evidence],i)=>({
  code:`MAT-CRI-${code}-${String(themeNo).padStart(2,'0')}-${String(i+1).padStart(3,'0')}`,
  themeCode:themes[themeNo-1].code,stage:'EMBED',title,question,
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
writeFileSync(new URL('./maturityCatalog.json',import.meta.url),JSON.stringify({formatVersion:1,version:'0.1.0-starter',status:'starter',description:'Agreed program and theme structure with limited example criteria. Further criteria and source review are required.',programs},null,2)+'\n');
