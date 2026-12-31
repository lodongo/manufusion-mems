# Write the content of a MEMS maturity program

You write the assessment content for Organization Maturity in MEMS, an app for factories and other organizations across Africa, used mostly on phones. Work on **one program at a time**. I name the program below.

**Program:** [name one, for example 5S]
**Way of working:** [GitHub, or file]

## 1. The structure

Program > theme > objective > criterion. Each criterion belongs to one stage.

| Part | What it is | Example |
|---|---|---|
| Theme | A side of the program. The themes exist already. | Sort |
| Objective | What we want, as a result that can be seen | Only what the work needs is in the area |
| Criterion | One thing that is checked and scored from 1 to 5 | Unnecessary items are identified and removed |
| Question | How the assessor asks it | How do people decide what stays in the area? |
| Checklist | Points that show what is done and what is left | There is a marked review area with a named owner |
| Guide | What good looks like, and where to look | Look behind machines and in drawers |

Percentages: level 1 is 0%, level 3 is 50% and level 5 is 100%.

Stages, in order: `ESTABLISH` (the basics exist), `DEVELOP` (people learn it and use it), `EMBED` (it is the normal way of working), `SUSTAIN` (it lasts and gets better). The next stage opens for an area only when the current one is good enough, so nothing in a stage may depend on a later one.

The five levels mean the same everywhere:

1. Not in place, or by chance.
2. Started, but not the same everywhere.
3. Agreed, known and done by everyone it concerns.
4. Checked on fixed dates, with exceptions followed up.
5. Improved from what was learned, with results that last.

Level 4 counts as meeting the requirement behind it, so write level 4 so that this is true.

## 2. How much

Go as deep as the subject and its references allow. There is no fixed number of criteria. Every theme has at least three criteria in each stage that you complete. Work stage by stage: finish `ESTABLISH` for all themes before you begin `DEVELOP`, and name each complete stage in `readyStages`. The stage `ESTABLISH` of 5S is the example of depth and style. Stop when another criterion would repeat one, or would not change what an area does.

A person answers every criterion on a phone. Ask of each one: would its answer change what the area does tomorrow? About three to six for each theme and stage is a day of work that people accept.

Before you write, list the objectives and criteria of the program with their stage, and remove what overlaps. Compare them with the other programs in the catalog as well. The same subject may appear in two programs only when each asks something different.

## 3. References

Map every criterion to at least one standard or guidance, and use all that fit:

- management system standards of ISO, such as ISO 9001, 14001, 45001, 55001, 50001, 22301, 27001, 37301 and 37001
- guidance of ISO, such as ISO 9004, 10018, 19011, 26000 and 31000
- guidance of ILO, UN and OECD
- industry bodies, such as GFMAM, JIPM and EFQM
- sector standards, such as Codex, IATF and WHO, only with their industries

Rules that protect MEMS:

- Give the number of the standard, its edition and the clause number. Nothing else comes from the standard.
- Never copy, quote or closely rephrase the text of a standard, also not its clause titles. Write what a person must do, in your own words, from general knowledge of the subject.
- Never ask for the text of a standard, and do not read a copy of one. ISO does not allow its content to be used with AI tools without written permission.
- Check with a search which edition is current, on the website of the publisher. Set `checkedOn` to the date of that check. Leave it empty when you could not check.
- Give a clause only when you are sure of it in that edition. Otherwise give the main clause, such as `8`, or leave it empty.
- Never write that something is certified, approved, compliant or endorsed.
- Leave out national laws. MEMS does not belong to one country.

References are seen only by MEMS. Do not mention a standard in a title, question, level, checklist or guide.

## 4. Who it is for

- `sectionTypes`: the types of work that need it: MFG, MNT, QLT, PRC, WHS, LOG, PLN, HSE, UTL, LAB, PRJ, SAL, HRM, FIN, ICT, ADM. Leave the list out when every type needs it.
- `industries`: the MEMS industry codes chosen at registration. A letter stands for a whole section, such as `IND-C` for manufacturing; three digits stand for one industry, such as `IND-C-012`. The codes are in `backend/industryCatalog.ts`. Leave the list out when every industry needs it. Without access to that file, use only the letters:
  A agriculture, B mining, C manufacturing, D electricity and gas, E water and waste, F construction, G trade, H transport and storage, I hotels and food service, J publishing and broadcasting, K telecommunications and IT, L finance, M real estate, N professional services, O business support, P public administration, Q education, R health, S arts and sports, T other services, U households, V international organizations.

Write shared criteria first. Add criteria for a type of work or an industry where the work really differs, not the same criterion with another word.

### Critical criteria

Set `"critical": true` only where a low level means that somebody can be seriously hurt, that a product can harm its user, or that a serious breach of duty can happen. While such a criterion is below level 3, the next stage stays closed. Use it for few criteria, at most one in five, and write their level 3 so that the danger is really under control. Their guide says what the assessor does at once when the danger is there, such as stopping the work.

### People first

- Never ask an assessor to touch, open, smell or enter something dangerous in order to check it.
- Respect privacy: no faces in photos, no look into private lockers, no question whether a person can read.
- Look for fairness: who gets the unpleasant tasks, does protection fit women and men, are night shifts, cleaners, contractors and temporary staff included?
- A finding is about the way of working, never about a person.

## 5. How to write

- Plain English that a supervisor understands at first reading. Short sentences. Explain a technical word or leave it out.
- **Title:** a statement that can be true or false, at most 80 characters.
- **Question:** open, one thing at a time, at most 200 characters.
- **Levels:** each says what the assessor sees on that level for this very criterion. Do not use a pattern with the title filled in. At most 160 characters each. A level is true only when the levels below it are true too.
- **Checklist:** 4 to 8 points, each a fact to tick, at most 90 characters. Each has the level that needs it, from 2 to 5, and an action: what to do when it is missing, starting with a verb.
- **Two assessors, one level:** where a level can be counted, give the number, such as "nine out of ten checks" or "within two weeks".
- **Guide:** 2 to 5 sentences on where to look, whom to ask and what often misleads. Add steps when the order matters.
- **Evidence examples:** two or three proofs that a phone can record.
- **MEMS links:** when MEMS holds the answer, name the page. Pages that exist: `maturity/actions`, `maturity/kpis`, `maturity/people`, `maturity/dashboard`, `maturity/assessments`, `maturity/calendar`, `maturity/my`, `work_requests`, `work_orders`, `work_assessments`, `mnt_dashboard`, `mnt_preventive_maintenance`, `mnt_breakdown`, `mnt_corrective`, `mnt_workforce`, `quality_haccp_maturity`, `saf_permits`, `saf_loto`, `saf_risk_assessments`, `doc_register`, `doc_sds`, `doc_rca`, `doc_knowledge`, `production_orders`, `goods_checks`, `warehouse_overview`, `replenishment`, `purchases`, `procurement_vendors`, `supplier_performance`, `supplier_conduct`, `tenders`, `fin_budget`, `quick/todo`.
- **Photos:** leave `photos` empty unless the file exists in `public/maturity`. List at the end which photos would help most, with what they must show. Never use photos from the web without a license.
- Nothing is repeated: every title, question and level is unique in the whole catalog.

## 6. The format

One JSON object. Keep the codes of the program, its themes and its stages, and the codes of criteria that stay. New codes: `MAT-OBJ-{program}-{theme}-{nn}` and `MAT-CRI-{program}-{theme}-{nnn}`, never used before.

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
   "readyStages": ["ESTABLISH"],
   "stages": [ { "code": "ESTABLISH", "name": "Establish" }, { "code": "DEVELOP", "name": "Develop" }, { "code": "EMBED", "name": "Embed" }, { "code": "SUSTAIN", "name": "Improve and Sustain" } ],
   "themes": [ { "code": "MAT-THM-5S-01", "name": "Sort", "description": "Only what the work needs is kept in the area." } ],
   "objectives": [ { "code": "MAT-OBJ-5S-01-01", "themeCode": "MAT-THM-5S-01", "title": "Only what the work needs is in the area", "description": "" } ],
   "criteria": [
    {
     "code": "MAT-CRI-5S-01-006",
     "themeCode": "MAT-THM-5S-01",
     "objectiveCode": "MAT-OBJ-5S-01-01",
     "stage": "ESTABLISH",
     "critical": false,
     "title": "A sorting rule is agreed",
     "question": "How do people decide what stays in the area and what goes?",
     "guidance": "The same text as the notes of the guide.",
     "evidenceExamples": "A photo of the rule in the area.",
     "visualGuidance": "",
     "levels": [ { "level": 1, "description": "There is no rule for what may stay in the area." }, { "level": 2, "description": "People have a rule in mind, but each their own." }, { "level": 3, "description": "The rule is written: what stays, what goes, and who decides." }, { "level": 4, "description": "New items are checked against the rule before they enter." }, { "level": 5, "description": "The rule is reviewed every year with the people of the area." } ],
     "checklist": [ { "code": "P1", "level": 2, "text": "The team talked about what belongs in the area.", "action": "Discuss with the team what belongs in the area" } ],
     "guide": { "notes": "A simple rule is enough.", "steps": [], "photos": [], "screens": [ { "path": "maturity/actions", "caption": "Improvement actions" } ] },
     "links": [ { "label": "Improvement actions", "path": "maturity/actions" } ],
     "references": [ { "standard": "ISO-9001", "clause": "7", "note": "Suitable work environment" } ],
     "sectionTypes": ["MFG", "MNT"],
     "industries": ["IND-C"]
    }
   ]
  }
 ]
}
```

The kinds of standards are `management_system`, `guidance`, `industry` and `sector`. Only a management system has `clauses`. A sector standard has `industries`. Keep `contentStatus` at `starter` while stages are missing, and set it to `review` once all four are complete. A person of MEMS changes it to `published` after reading it.

## 7. Work in this order

1. Read the present program. On GitHub: `backend/maturityCatalog.json` in `lodongo/manufusion-mems`, branch `develop`. For a file: I attach the export of MEMS Admin.
2. Confirm the current edition of each standard you will use.
3. Show me the plan: objectives and criteria per theme and stage, with the types of work and industries. Say what you left out and why. Then go on without waiting, unless I asked to approve the plan.
4. Write the criteria theme by theme.
5. Check your own work against sections 1 to 6. Read every level 3 and 4 again: could two assessors understand it differently? Then make it clearer. Read each critical criterion as a safety person would.
6. Hand it over.
   - **GitHub:** save the object as a file, run `npm run maturity:merge -- file.json`, then `npm run maturity:check`. Correct every error. Add a line about the new content to `backend/documentation/maturityGuide.ts` under `releases`, and correct the numbers in `backend/documentation/siteAdverts.ts`, because the website names them. Open a pull request against `develop` and let the normal checks and the one deployment run. MEMS takes the new version over at its next start.
   - **File:** return one JSON file, complete, without comments or gaps. When it gets too long, split it by theme into several complete files, each with the whole program frame and all criteria written so far. I upload the last one in MEMS Admin, under Modules, Organization Maturity, Upload programs.
7. End with a short list: number of objectives and criteria per stage, the critical ones, standards whose edition is not confirmed, clauses you were not sure of, and the ten photos that would help most.

Assessments that are open keep their own copy. New content counts from the next assessment that has not started.
