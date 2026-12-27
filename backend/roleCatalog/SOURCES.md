# Universal roles: sources

- Categories (2 digits) and subcategories (4 digits): International Standard Classification of Occupations, ISCO-08, International Labour Organization.
- Roles with a reference id: ESCO v1.2.1, European Commission. This service uses the ESCO classification of the European Commission. Names were shortened or put in sentence case, descriptions were shortened, codes, work areas, education, licence and hazard marks were added by MEMS and are not part of ESCO.
- Roles marked `mems`: added by MEMS for occupations that ESCO does not name.

Lines: `code|name|work area|education 1-4|L licence, H hazardous|reference|other names|description`.
A code is never changed, removed or used again. New roles take the next number of their subcategory.
Education follows the ISCO skill level. Hazard marks follow the kinds of work in ILO Recommendation 190; national law decides.

Groups that ISCO-08 names only by what is left over carry a name of what they hold, such as 3119 Production, commissioning and automation technicians. The code is the ISCO-08 code.

## Profiles (`profiles/{category}.txt`)

- Responsibilities and technical expertise of roles with a reference id: skills and knowledge that ESCO lists for the role, with their descriptions, sorted into sections, shortened and put into one spelling by MEMS.
- Responsibilities of roles marked `mems`: key duties written by MEMS, and task statements of the closest occupation in the O*NET 31.1 Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the CC BY 4.0 license. O*NET is a trademark of USDOL/ETA. MEMS has modified this information: titles were shortened, spelling changed and tasks bound to one country left out. USDOL/ETA has not approved, endorsed or tested these modifications. Their technical expertise is taken from the closest ESCO roles.
- Duties about kinds of goods, school subjects and close neighbours of a subcategory: written by MEMS.
- Levels follow the usual career streams of job architecture: support, professional, supervisory, managerial and executive, placed by the major group of ISCO-08 and the title.
- Reporting lines: the usual chain of each field, refined by how many duties two roles share. They are a starting point; the real line of an organization is in its job roles.

Blocks: `=code|level|classification|reports to|works with|oversees`, then `O|objective`, `~word=text` where the words of the subcategory do not fit, and one line for each responsibility: section letter and number, title, explanation (see `src/shared/roleProfile.ts`). `~words` stands where no role of the list fits. `S01|@S1` takes its text from the library.

Codes: role, section, number, then the guide. `7233-018.03.02.A1` is the first assessment criterion of the second responsibility in section 03 of role 7233-018. **A number is never changed or used again.** A new responsibility takes the next number of its section, also when an older one is taken out.

## Library (`library/{kind}.txt`)

Written by MEMS: assessment criteria, learning, guided questions and evidence for 32 kinds of duty and 51 responsibilities that every role shares, what each group of levels adds, the guide for technical expertise, one line for each section of the 35 technical classifications, and the hazards, quality, cost, losses, environment and people of each subcategory. `src/shared/roleGuide.ts` puts the guide of a responsibility together from them.

These texts are a sound starting point for assessors, not a certified standard. Where the law or a licensing body sets criteria for an occupation, those come first.

A change here reaches every organization with the next release. What MEMS Admin changed stays, and the new text waits beside it.

## General roles, industries and core skills

- A general role names no industry. Duties, expertise and explanations that belong to one industry were taken out of the general roles. Their numbers are retired: a line such as `^D16;X07` keeps the highest number ever given, so no code is used twice.
- `library/industries.txt` holds one entry for each named industry of the MEMS industry list (`backend/industryCatalog.ts`, letter and number of `IND-H-019` become `H19`), and two more: `H21` airport operations and `H22` port and harbour operations. Written for MEMS.
- `library/functions.txt` holds the duties of senior functions, such as finance or operations, with places for the words of an industry. `roles` names the general roles that use them, `in` the only sections where they fit. The last part of a line is the kind of duty that guides it. Written for MEMS.
- An industry version, `1120-002-H21`, is put together when it is read (`src/shared/roleIndustry.ts`). Its own responsibilities start at number 61. Put a new line at the end of its section, so that the other numbers stay.
- Core skills are the line `*|N026:1,2;M116:1` of a profile: `N026:1` is `HR_NSK_026_001` and `M116:1` is `HR_MSK_116_001`. Every code comes from the HR skills catalog (`backend/hrSkillsExpanded.ts`). They were matched by the subject of the role and its level.

## Hierarchy, self-management and KPIs

Written by MEMS (`src/shared/roleCascade.ts` reads them).

- Eight levels: `CHF` chief, `DIR` director, `REG` regional manager, `MGR` manager, `SEC` section manager, `SUP` supervisor, `SPC` specialist, `EXE` execution. The level of a role gives its place.
- `library/themes.txt`: each shared responsibility has a title and an explanation for every level (`MGR|title|explanation`), criteria for the top (`at`) and for people who lead (`am`). `a` holds the ones for people who do.
- `library/cascades.txt`: three core duties for each function on all levels. `k` names the kind of duty on each of the eight levels.
- `library/ladders.txt`: the role that stands on each level of a function.
- `library/kpis.txt`: KPIs with area, unit, direction (`hi`, `lo`, `in`), typical target, warning limit, frequency, functions, levels, the KPI above (`parent`), formula and variants (`v|name|formula|target`). Typical targets are common reference values and starting points, not a benchmark of one industry. The code of `EFF01` is `KPI-EFF-01`, of its second variant `KPI-EFF-01.V2`. A code is never used again.
- Section 17, self-management, is the same for everybody and changes with the level.
