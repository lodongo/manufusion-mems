// Keeps the maturity master in GitHub sound: backend/maturityCatalog.json.
//   npm run maturity:check                 checks the master, or a file: npm run maturity:check -- file.json
//   npm run maturity:merge -- file.json    puts the programs, standards and types of work of a file into the master
import { readFileSync, writeFileSync } from 'node:fs';
import { checkCatalog, mergeCatalog, parseMaturityCatalog, type MaturityCatalog } from '../backend/maturityCore';
import { industryCodes, KPI_NAMES } from '../backend/maturityMaster';

const [command = 'check', file] = process.argv.slice(2), PATH = 'backend/maturityCatalog.json', read = (p: string) => parseMaturityCatalog(readFileSync(p, 'utf8'));
const report = (c: MaturityCatalog) => { const { errors, notes } = checkCatalog(c, industryCodes(), KPI_NAMES); for (const e of errors) console.error('Error  ' + e); for (const n of notes.slice(0, 40)) console.log('Note   ' + n); console.log(`${c.version}: ${c.programs.length} programs, ${c.programs.reduce((n, p) => n + p.criteria.length, 0)} criteria, ${errors.length} errors, ${notes.length} notes.`); return errors.length; };
if (command === 'merge') {
    if (!file) throw new Error('Name the file to merge.');
    const next = mergeCatalog(read(PATH), read(file));
    if (report(next)) process.exit(1); writeFileSync(PATH, JSON.stringify(next, null, 1) + '\n'); console.log('Merged into ' + PATH);
} else if (report(read(file ?? PATH))) process.exit(1);
