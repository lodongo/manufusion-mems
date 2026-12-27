# Universal roles: sources

- Categories (2 digits) and subcategories (4 digits): International Standard Classification of Occupations, ISCO-08, International Labour Organization.
- Roles with a reference id: ESCO v1.2.1, European Commission. This service uses the ESCO classification of the European Commission. Names were shortened or put in sentence case, descriptions were shortened, codes, work areas, education, licence and hazard marks were added by MEMS and are not part of ESCO.
- Roles marked `mems`: added by MEMS for occupations that ESCO does not name.

Lines: `code|name|work area|education 1-4|L licence, H hazardous|reference|other names|description`.
A code is never changed, removed or used again. New roles take the next number of their subcategory.
Education follows the ISCO skill level. Hazard marks follow the kinds of work in ILO Recommendation 190; national law decides.

## Profiles (`profiles/{category}.txt`)

- Key duties, and part of the other sections: skills that ESCO lists for the role, shortened and sorted into sections by MEMS. The sorting, levels, classifications and reporting lines are not part of ESCO.
- Duties of roles marked `mems`, and the lines on output, hazards, quality, cost, losses, environment and people of each subcategory, classification and kind of goods: written by MEMS.
- Levels follow the usual career streams of job architecture: support, professional, supervisory, managerial and executive, placed by the major group of ISCO-08 and the title.
- Reporting lines: the usual chain of each field, refined by how many duties two roles share. They are a starting point; the real line of an organization is in its job roles.

Blocks: `=code|level|classification|reports to|works with|oversees`, then `O|objective` and one line for each responsibility with the letter of its section (see `src/shared/roleProfile.ts`). `~words` stands where no role of the list fits.
A change here reaches every organization with the next release. What MEMS Admin changed stays, and the new text waits beside it.
