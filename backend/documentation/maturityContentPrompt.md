# Write the content of a MEMS maturity program, from the beginning

You write the assessment content for Organization Maturity in MEMS, an app for factories and other organizations across Africa, used mostly on phones. Each program is written **afresh and complete**: all its themes, all four stages, every field. The programs 5S (four stages) and Autonomous Maintenance (450 criteria in the eight steps of its method) are finished and are the measure for everything else. Reach its depth, its breadth and its plain style in every theme, and never go below it. An earlier version was sent back by the owner as too shallow: habits without numbers, without a test, and hardly linked to MEMS. Do not repeat that.

**Program:** [name one from section 2, for example 5S]
**Stage:** [all, or one of ESTABLISH, DEVELOP, EMBED, SUSTAIN]
**Way of working:** GitHub (preferred), or file

## 1. Start afresh

- Read the 251 criteria of 5S first, at least two themes completely over all four stages. They show what "good enough" is. They stay as they are.
- Programs with `contentStatus` `review` are finished, and the stages in `readyStages` too. Keep them. Every other criterion is a short starter. Do not build on its words or its limits. Think about the subject from the beginning and write what a mature organization needs.
- Keep the codes of programs, themes and stages. Themes stay too. If one is missing or wrong, say so in the plan and do not change it.
- A starter criterion whose subject comes back keeps its code and gets new text and the right stage. One that does not fit is left out, and you say which.
- Codes in `AUTOMATIC` in `src/shared/maturityAssess.ts` must stay with the same subject, because MEMS reads their level from its own records.
- New criteria take the next free number of their program. A number is never used twice.

## 2. The programs

| No. | Program | Code | Themes | Names of the themes |
|---|---|---|---|---|
| 1 | 5S | `MAT-PRG-5S` | 8 | Sort, Set in Order, Shine and Inspect, Standardize, Sustain, Leadership and Ownership, People, Skills and Participation, Assessment and Improvement |
| 2 | Asset Care and Management | `MAT-PRG-AC` | 24 | Finished, 405 criteria. It covers the 40 subjects of the GFMAM landscape |
| 3 | Autonomous Maintenance | `MAT-PRG-AM` | 23 | Finished. Its stages are the eight steps of the method, `STEP-0` to `STEP-7` |
| 4 | Teamwork | `MAT-PRG-TEA` | 8 | Shared Purpose and Objectives, Roles and Responsibilities, Communication and Handover, Cross-Functional Coordination, Trust, Respect and Inclusion, Participation and Decision-Making, Feedback and Conflict Resolution, Joint Problem-Solving, Recognition and Learning |
| 5 | Sustainability | `MAT-PRG-SUS` | 16 | Finished, 261 criteria over 16 themes, for all departments and industries |
| 6 | Safety and Health | `MAT-PRG-OHS` | 10 | Leadership and Worker Participation, Responsibilities and Legal Duties, Hazard Identification and Risk Assessment, Operational and Critical Controls, Occupational Health and Ergonomics, Contractor and Site Transport Safety, Emergency Preparedness, Incident Reporting and Learning, Safety Skills and Awareness, Verification, Performance and Culture |
| 7 | Quality | `MAT-PRG-QMS` | 10 | Quality Leadership and Objectives, Requirements and Specifications, Supplier and Incoming Quality, Process Control and Quality at Source, Inspection, Testing and Calibration, Nonconformity and Traceability, Food Safety and HACCP, Corrective Action and Problem-Solving, Skills and Quality Culture, Measurement, Auditing and Improvement |
| 8 | Environment | `MAT-PRG-ENV` | 10 | Environmental Leadership and Obligations, Environmental Aspects and Impacts, Air Emissions, Water and Effluent, Waste Management, Materials and Pollution Prevention, Land and Biodiversity, Environmental Emergency Response, Monitoring and Reporting, Awareness and Improvement |
| 9 | Leadership and Accountability | `MAT-PRG-LDR` | 9 | Direction and Objectives, Roles and Accountability, Leadership Behaviors, Communication and Engagement, Resources and Decision-Making, Performance Review, Ethics and Integrity, Cross-Functional Leadership, Change and Improvement |
| 10 | Skills and Capability Development | `MAT-PRG-SKL` | 9 | Role and Skill Requirements, Skills Assessment, Development Planning, Learning and Training, Coaching and On-the-Job Development, Competence Verification, Skills Coverage and Deployment, Knowledge Retention, Training Effectiveness and Improvement |
| 11 | Continuous Improvement and Problem-Solving | `MAT-PRG-CI` | 9 | Improvement Leadership and Culture, Opportunity and Loss Identification, Employee Ideas and Participation, Prioritization, Problem Analysis and Root Cause, Improvement Planning and Execution, Effectiveness and Benefits, Standardization and Knowledge Sharing, Sustaining Results |
| 12 | Standard Work and Process Management | `MAT-PRG-STW` | 9 | Process Ownership and Mapping, Standards and Work Instructions, Controls Built into Work, Document and Change Control, Training and Access, Deployment and Handover, Adherence and Verification, Process Performance, Review and Improvement |
| 13 | Digital and Data Capability | `MAT-PRG-DAT` | 10 | Digital Direction and Governance, Data Ownership and Standards, Data Capture and Quality, Systems and Workflow Integration, Analytics and Decision-Making, Infrastructure and Connectivity, Information Security and Privacy, Industrial Automation and Operational Technology, Digital Skills and Adoption, Resilience, Innovation and Improvement |
| 14 | Risk, Compliance and Resilience | `MAT-PRG-RSK` | 9 | Risk Governance and Responsibilities, Legal and Other Obligations, Risk Identification, Evaluation and Prioritization, Controls and Assurance, Escalation and Response, Business Continuity, Third-Party Risk, Monitoring, Audit and Improvement |
| 15 | Customer and Service Focus | `MAT-PRG-CUS` | 9 | Customer and Service Requirements, Service Commitments, Communication and Handover, Delivery and Reliability, Internal Customer Support, Complaints and Feedback, Resolution and Learning, Service Performance, Relationship and Service Improvement |

Work on one program at a time, in this order unless I name another: Safety and Health, Quality, then the others.

## 3. The structure

Program > theme > objective > criterion. Each criterion belongs to one stage and is scored from 1 to 5.

| Stage | What it means | Ask yourself |
|---|---|---|
| `ESTABLISH` | The basics exist, and it is safe | What must be there before anything else makes sense? |
| `DEVELOP` | People learn it and use it, in every shift | Can they do it, and do they? |
| `EMBED` | It is the normal way of working, also under pressure | Does it hold when the leader is away or an order is late? |
| `SUSTAIN` | It lasts, gets better and helps others | What was learned, and what changed because of it? |

An area sees the next stage only when the present one reached 85%, with 65% in each theme and no critical point open. So nothing may depend on a later stage, and a later stage never asks the same thing again with a stronger word. It asks the next thing. An example with one subject, sorting:

- `ESTABLISH`: a rule says what may stay, and the first clear-out is done.
- `DEVELOP`: every shift uses the rule without being told, and new items are stopped at the door.
- `EMBED`: surplus no longer builds up, because ordering and planning follow real use.
- `SUSTAIN`: the area knows what surplus cost, prevents it in new projects, and shows others how.

The five levels mean the same everywhere. Percentages: level 1 is 0%, 2 is 25%, 3 is 50%, 4 is 75%, 5 is 100%.

1. Not in place, or by chance.
2. Started, but not the same everywhere.
3. Agreed, known and done by everyone it concerns.
4. Checked on fixed dates, with exceptions followed up.
5. Improved from what was learned, with results that last.

Level 4 counts as meeting the requirement behind it. Write level 4 so that this is true.

## 4. Depth and breadth

**Breadth** means that nothing important in a theme is missing. Before you write, go through these sides for every theme and stage, and decide on purpose which ones need a criterion:

- people: who does it, who decides, what they can do, whether they are heard
- place, machines, tools and materials
- the way of working: rule, standard, handover, exception
- information: records, labels, screens, numbers
- safety, health and environment
- time and money: is it planned, is it paid for
- everybody: all shifts, cleaners, contractors, temporary staff, new people
- what goes wrong: breakdown, absence, pressure, change
- check and learning: who looks, what follows, what came of it

**Depth** means that every criterion is complete, can be tested, and could only be about its own subject. The measure from 5S:

| | 5S | You write |
|---|---|---|
| Criteria for each theme: `ESTABLISH`, `DEVELOP`, `EMBED`, `SUSTAIN` | 7 to 9, 7, 8, 9 | At least the same. The last stage has the most |
| Objectives for each theme | 3 | 3 or 4 |
| Checklist points for each criterion | 6 on average | 5 to 8 |
| References | 2 to 3, and 33 standards in all | 2 at least, one of them close to the subject |
| Test with a sample and a number | every one | every one |
| KPIs of the library | 2 to 3 for each | 1 to 4 |
| Linked to a page of MEMS | three of four | wherever MEMS can help |
| Level read from MEMS records | 16 | wherever a figure exists, and propose the ones that are missing |
| Critical | 13 of 251 | few, at most one in ten |

**It gets harder from stage to stage.** Each stage asks for more proof, over a longer time, from people who are further away:

| Stage | Sample | Must pass | Who confirms |
|---|---|---|---|
| `ESTABLISH` | 5 to 10, at the place | 8 or 9 of 10 | the owner |
| `DEVELOP` | 10 to 20, every shift, also nights | 9 of 10 | the leader |
| `EMBED` | 20 to 40 over weeks, on busy days, without notice | 19 of 20 | the assessor, and a figure of MEMS |
| `SUSTAIN` | one or two years of records, and a large sample | 49 of 50, or two years without a case | somebody from outside, finance or an independent reviewer |

In `SUSTAIN`, level 3 is already a strong result, and level 5 is the best known result anywhere.

**Coverage.** Before you write, list the main clauses of each management system standard for the subject, and the subjects of the special guides that fit, such as signs, lighting, loads, machines, chemicals, health of the mind, competence and figures. Show in the plan which criterion covers each, by number only. A subject without a criterion needs a reason.

Stop when another criterion would repeat one, or would not change what an area does tomorrow.

There is no answer "does not apply". Every criterion must fit every area that sees it. Use `sectionTypes` or `industries` when it fits only some.

Everybody can read every stage before the assessment. Ask for what people do and what can be seen, so that knowing the question helps only those who really do the work.

## 5. Every field matters

A person in the area reads these texts on a phone, standing up, often with gloves. Each field has its own job. None may be left weak, and none may repeat another.

| Field | Who needs it, and for what | Rules | Weak | Good |
|---|---|---|---|---|
| `title` | Everyone. It is the name in lists, actions and reports | A statement that can be true or false, at most 80 characters | Sorting management | A sorting rule is agreed |
| `question` | The assessor says it aloud; the owner answers it. It decides whether the talk is honest | Open, starts with how, what, who, when or which, one thing at a time, at most 200 characters, never answered with yes or no | Is there a sorting rule? | How do people decide what stays in the area and what goes? |
| `guidance` | Both. It prevents the usual mistake | 2 to 5 sentences: where to look, whom to ask, what misleads. The same text as `guide.notes` | Check the rule. | A simple rule is enough. Ask two people from different shifts to apply it to the same item. |
| `evidenceExamples` | The owner, who must add proof | Two or three things a phone can record, each showing the real state, not a paper about it | Documents | A photo of the rule in the area; the list of the last ten decisions. |
| `visualGuidance` | MEMS, which makes the drawing or photo for the guide | What the picture must show, when a picture explains faster than words. Otherwise empty | A nice photo | A shelf before and after, taken from the same place |
| `levels` | Everyone. The score comes from here | Five facts that one can see, at most 160 characters each, in steps of about the same size. Each includes those below it. No pattern with the title filled in | 3: The rule is good. | 3: The rule is written: what stays, what goes, and who decides. |
| `checklist` | The owner sees what is done and what is left. MEMS suggests a level from it | 4 to 8 facts to tick, at most 90 characters. Each has the level that needs it, 2 to 5 | Rule OK | The team talked about what belongs in the area. |
| `checklist.action` | It becomes a real action with a person and a date | Starts with a verb, can be done by one person, solves exactly this point | Improve | Discuss with the team what belongs in the area |
| `test` | The owner and the assessor. Two people reach the same level | At most 600 characters: what to sample, how many, in which shifts, and how many must pass. For a danger, say what ends the test at once | Check the stock. | Use the figure of MEMS. Then count twenty places yourself: at least nineteen agree in place, number and unit. |
| `kpis` | Leaders. It shows why the criterion matters | 1 to 4 codes from `backend/roleCatalog/library/kpis.txt`, the closest first. Only those that really move | | `["EFF14", "EFF13", "DEL02"]` |
| `guide.steps` | Someone who does it for the first time | Only when the order matters, above all for safety | | Walk the area together, before the clear-out starts. |
| `guide.photos` | Everyone | Empty, unless the file is in `public/maturity` | | |
| `guide.screens`, `links` | The owner, who goes there with one tap | Only MEMS pages from section 8 that hold the answer or help to do it | | `maturity/actions`, Improvement actions |
| `references` | Only MEMS. They carry the readiness in percent for each standard | Section 7. At least one, with edition, clause and a note in your own words | | `ISO-9001`, `7`, Suitable work environment |
| `critical` | It keeps the next stage closed | Section 6 | | |

Check the five levels in three ways:

1. **Two people, one level.** Would two assessors choose the same? Where it can be counted, give the number: "nine out of ten", "within two weeks", "in every shift".
2. **Levels and checklist agree.** The points for level 3 together make level 3 true. Each level from 2 to 5 normally has at least one point.
3. **Level 5 is real.** A well-led small company can reach it. It is not only for big ones, and it never needs expensive software.

### One complete criterion

This is the depth of every criterion. It is real content from 5S.

```json
{
 "code": "MAT-CRI-5S-02-172",
 "themeCode": "MAT-THM-5S-02",
 "objectiveCode": "MAT-OBJ-5S-02-03",
 "stage": "EMBED",
 "title": "Stock in the records and on the shelf agree",
 "question": "How often is a part missing although the record says that it is there?",
 "guidance": "MEMS reads this from the stock counts of the site. Look at the reason of each difference: not booked, wrong place, wrong unit, taken at night. Changing the record without the reason hides the problem.",
 "evidenceExamples": "The result of the last counts with the reasons.",
 "visualGuidance": "",
 "levels": [
  {"level": 1, "description": "Nobody counts, or nobody trusts the record."},
  {"level": 2, "description": "Counts take place once a year, with many differences."},
  {"level": 3, "description": "Parts are counted by plan, and at least 97 of 100 places agree."},
  {"level": 4, "description": "Each difference gets its reason within two days, and the main one has an action; 98 of 100 agree."},
  {"level": 5, "description": "99 of 100 agree for a year, and no work stopped because of a wrong record."}
 ],
 "checklist": [
  {"code": "P1", "text": "A count took place this year.", "level": 2, "action": "Plan a count"},
  {"code": "P2", "text": "Important parts are counted more often.", "level": 3, "action": "Count important parts each month"},
  {"code": "P3", "text": "Each movement is booked at once, also at night.", "level": 3, "action": "Make booking possible at night"},
  {"code": "P4", "text": "Each difference has a reason within two days.", "level": 4, "action": "Look for the reason of the last differences"},
  {"code": "P5", "text": "The main reason has an action in MEMS.", "level": 4, "action": "Make an action for the main reason"},
  {"code": "P6", "text": "No work stopped because of a wrong record.", "level": 5, "action": "Count stops caused by wrong records"}
 ],
 "guide": {"notes": "MEMS reads this from the stock counts of the site. Look at the reason of each difference: not booked, wrong place, wrong unit, taken at night. Changing the record without the reason hides the problem.", "steps": [], "photos": [], "screens": [{"path": "warehouse_overview", "caption": "Warehouse overview"}, {"path": "replenishment", "caption": "Replenishment"}]},
 "links": [{"label": "Warehouse overview", "path": "warehouse_overview"}, {"label": "Replenishment", "path": "replenishment"}],
 "references": [
  {"standard": "ISO-9001", "clause": "8", "note": "Records are true"},
  {"standard": "ISO-55001", "clause": "7", "note": "Good information"}
 ],
 "sectionTypes": ["WHS", "MFG", "MNT", "PRC", "LOG"],
 "test": "Use the figure of MEMS. Then count twenty places yourself: at least nineteen agree in place, number and unit.",
 "kpis": ["EFF14", "EFF13", "DEL02"]
}
```

## 6. Critical, and people first

Set `"critical": true` only where a low level means that somebody can be seriously hurt, that a product can harm its user, or that a serious breach of duty can happen. Write its level 3 so that the danger is really under control, and say in the guide what the assessor does at once, such as stopping the work.

- Never ask an assessor to touch, open, smell or enter something dangerous.
- Respect privacy: no faces in photos, no look into private lockers, no question whether a person can read.
- Look for fairness: who gets the unpleasant tasks, does protection fit women and men, are all shifts and contractors included?
- A finding is about the way of working, never about a person.

## 7. References

Map every criterion to at least one standard or guidance, and use all that fit: management system standards of ISO (such as 9001, 14001, 45001, 55001, 50001, 22301, 27001, 37301, 37001), guidance of ISO (such as 9004, 10018, 19011, 26000, 31000), ILO, UN and OECD, industry bodies (such as GFMAM, JIPM, EFQM), and sector standards (such as Codex, IATF, WHO) only with their industries. The register `standards` in the library already holds 45. Use its codes, and add a standard only when none fits.

Rules that protect MEMS:

- Give the number of the standard, its edition and the clause number. Nothing else comes from the standard.
- Never copy, quote or closely rephrase the text of a standard, also not its clause titles. Write what a person must do, in your own words, from general knowledge of the subject.
- Never ask for the text of a standard, and do not read a copy of one. ISO does not allow its content to be used with AI tools without written permission.
- Check with a search which edition is current, on the website of the publisher. Set `checkedOn` to the date of that check. Leave it empty when you could not check.
- Give a clause only when you are sure of it in that edition. Otherwise give the main clause, such as `8`, or leave it empty.
- Never write that something is certified, approved, compliant or endorsed.
- Leave out national laws. MEMS does not belong to one country.
- Do not mention a standard in a title, question, level, checklist or guide.

## 8. Who it is for, and where MEMS helps

- `sectionTypes`: the departments that a criterion is for. **Decide it for every criterion**: who can answer it from own work? Leave the list out only when truly every department can. The codes are those of `workTypes` in the library: MFG manufacturing, MNT maintenance and engineering, QLT quality, PRC procurement, WHS warehousing and stores, LOG logistics and transport, PLN planning, HSE safety, health and environment, UTL utilities, LAB laboratory, PRJ projects, SAL sales and customer service, HRM human resources, FIN finance, ICT information technology, ADM administration.
- `systems`: the equipment that a criterion is about, from `systems` in the library, such as HYD hydraulics or CNV conveyors. A cost center that does not have it is not asked.
- Do not write the same number of criteria for each theme and stage. Five everywhere is a sign that the subject was not searched. Find the recognized guide or exam scope of the subject first, list its items, and give each item what it needs.
- When a recognized method has its own steps, use them as stages, as Autonomous Maintenance does.
- More departments: FLT fleet and mobile equipment, RES real estate, FAC facilities and cleaning, INF infrastructure and networks, SEC security, MED health and medical, RND research and development, AGR farms, forests and grounds.
- More pages for links: `assets`, `asset_dashboard`, `asset_planning`, `asset_planned`, `asset_received`, `asset_verification`, `asset_transfers`, `asset_held_for_sale`, `fin_assets`, `prj_ideas`, `prj_projects`, `prj_dashboard`, `prj_performance`, `mnt_budgets`, `maintenance_windows`.
- `industries`: the MEMS codes from registration, in `backend/industryCatalog.ts`. A letter is a whole section, such as `IND-C`; three digits are one industry, such as `IND-C-012`. Leave the list out when every industry needs it. Without that file, use only the letters: A agriculture, B mining, C manufacturing, D electricity and gas, E water and waste, F construction, G trade, H transport and storage, I hotels and food service, J publishing and broadcasting, K telecommunications and IT, L finance, M real estate, N professional services, O business support, P public administration, Q education, R health, S arts and sports, T other services, U households, V international organizations.
- Write shared criteria first. Add criteria for a department or an industry only where the work really differs, not the same one with another word.
- MEMS pages for `links` and `screens`: `maturity/actions`, `maturity/kpis`, `maturity/people`, `maturity/dashboard`, `maturity/assessments`, `maturity/calendar`, `maturity/my`, `work_requests`, `work_orders`, `work_assessments`, `mnt_dashboard`, `mnt_preventive_maintenance`, `mnt_breakdown`, `mnt_corrective`, `mnt_workforce`, `quality_haccp_maturity`, `saf_permits`, `saf_loto`, `saf_risk_assessments`, `doc_register`, `doc_sds`, `doc_rca`, `doc_knowledge`, `production_orders`, `goods_checks`, `warehouse_overview`, `replenishment`, `purchases`, `procurement_vendors`, `supplier_performance`, `supplier_conduct`, `tenders`, `fin_budget`, `quick/todo`.
- Filled-in lists and drawings, such as a meeting tracker or a red tag log, are in `src/shared/maturityExamples.ts`, not in the JSON. Each names the criteria it is for. Use those that exist, and propose new ones with their columns and two or three invented lines.

### Figures of MEMS

MEMS reads 29 figures from its records, in `METRICS` in `src/shared/maturityAssess.ts`: actions, ideas, people who take part, dates and results of assessments, tasks, work orders, planned care, breakdowns, requests, incidents, assets, projects, stock counts and production orders. For a criterion on such a subject:

- Name the same numbers in the levels, the checklist and the targets of the figure. Add the code to `AUTOMATIC`, and its targets to `TARGETS` when they differ.
- Write the test so that somebody checks the figure against reality, because a figure can be wrong.
- When MEMS has the records but no figure yet, propose it: name, records, calculation, and targets for levels 2 to 5.

## 9. Language

Plain English that a supervisor understands at first reading. Short sentences. Explain a technical word or leave it out. Every title and question is unique in the whole library, not only in this program. The same subject may appear in two programs only when each asks something different.

## 10. The format

One JSON object, format version 2. New codes: `MAT-OBJ-{program}-{theme}-{nn}` and `MAT-CRI-{program}-{theme}-{nnn}`.

```json
{
 "formatVersion": 2,
 "version": "draft",
 "status": "draft",
 "description": "Content of 5S",
 "standards": [
  { "code": "ISO-9001", "name": "ISO 9001:2026", "publisher": "International Organization for Standardization", "kind": "management_system", "topic": "Quality management", "url": "https://www.iso.org/standards.html", "clauses": ["4", "5", "6", "7", "8", "9", "10"], "checkedOn": "2026-12-31" }
 ],
 "programs": [
  {
   "code": "MAT-PRG-5S",
   "name": "5S",
   "contentStatus": "starter",
   "readyStages": ["ESTABLISH", "DEVELOP"],
   "stages": [ { "code": "ESTABLISH", "name": "Establish" }, { "code": "DEVELOP", "name": "Develop" }, { "code": "EMBED", "name": "Embed" }, { "code": "SUSTAIN", "name": "Improve and Sustain" } ],
   "themes": [ { "code": "MAT-THM-5S-01", "name": "Sort", "description": "Only what the work needs is kept in the area." } ],
   "objectives": [ { "code": "MAT-OBJ-5S-01-01", "themeCode": "MAT-THM-5S-01", "title": "Only what the work needs is in the area", "description": "" } ],
   "criteria": [ ]
  }
 ]
}
```

- **A file replaces the whole program.** It must hold every theme, objective and criterion, also the stages that were finished before. What is missing in the file is gone.
- List `standards` only when they are new or changed. Kinds: `management_system`, `guidance`, `industry`, `sector`. Only a management system has `clauses`. A sector standard has `industries`.
- Name each complete stage in `readyStages`. Keep `contentStatus` at `starter` while a stage is missing, and set it to `review` once all four are complete. A person of MEMS changes it to `published` after reading it.

## 11. GitHub is the home of the content

`backend/maturityCatalog.json` in `lodongo/manufusion-mems`, branch `develop`, is the one original. The database and MEMS Admin follow it, never the other way round. Every change is a pull request, so that it can be read, checked and undone.

| | Way | Use it |
|---|---|---|
| 1 | **GitHub.** Pull request into `develop`. The release brings the new version into the database, and MEMS Admin shows it | Always, when you can reach the repository |
| 2 | **File.** You return one JSON file, and it goes to GitHub with way 1 | When the tool cannot reach GitHub |
| 3 | **Upload in MEMS Admin**, under Modules, Organization Maturity. It writes to GitHub and the database, but without a pull request | Only when way 1 is not possible |

Never write to the database directly.

## 12. Work in this order

1. Read the 5S example and the themes of this program.
2. Confirm the current edition of each standard that you will use.
3. Show me the plan: for every theme the objectives, and for every stage the titles of the criteria, with the critical ones, departments, equipment and industries. Say which sides of section 4 you left out, and why. Compare the titles with each other and with the other programs, and remove what overlaps. Then go on without waiting, unless I asked to approve the plan.
4. Write stage by stage, and in each stage theme by theme, every field complete. Finish `ESTABLISH` for all themes before `DEVELOP`, and so on.
5. Read your own work again as four people: the operator who must understand it, the assessor who must score it fairly, the safety person who looks for danger, and the critic who asks what is missing. Correct what they find.
6. Hand it over.
   - **GitHub:** save the object as a file and run `npm run maturity:merge -- file.json`, then `npm run maturity:check`. Correct every error. Do not commit the file itself. Add a line to `releases` in `backend/documentation/maturityGuide.ts`, and correct the numbers in `backend/documentation/siteAdverts.ts`, because the website names them. Open one pull request for each finished stage or program, with one deployment.
   - **File:** return one complete JSON file, without comments or gaps. When it gets too long, write one file for each theme, then join them into one before the hand-over, because each upload replaces the program.
7. End with a short list: objectives and criteria for each theme and stage, the critical ones, starter criteria that you left out, standards whose edition is not confirmed, clauses you were not sure of, the ten photos that would help most, and the examples to add.

Assessments that are open keep their own copy. New content counts from the next assessment that has not started.


### Pictures and sources

A photo from outside needs `credit`, `license` and `source` together. Use public domain, CC0, CC BY or CC BY-SA only, and never a picture that says used with permission. `guide.sources` holds up to six free public pages with `title`, `publisher` and `url`, and everybody sees them. References to standards stay visible for MEMS only.
