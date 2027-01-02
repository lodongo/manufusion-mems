import { github } from './adminOperations';
import { audit } from './audit';
import { commitChecked, getDoc, HttpError, isObj, str } from './core';
import { cleanEntry, parseLibrary, SHAPE, type Entry } from '../src/shared/roleGuide';
import { entryStamp, libraryPath, packLibrary, plainEntry, type StoredEntry } from './hrRoleLibrary';

const PATH = 'backend/roleCatalog/library/kpis.txt';
const CODE = /^[A-Z]{3}\d{2}$/;
export type KpiEntries = Record<string, Entry>;
export type KpiSource = { sha: string; text: string; entries: KpiEntries };

/** The actual GitHub master, not the copy bundled with the running server. */
export async function githubKpis(): Promise<KpiSource> {
    let file: { sha?: string; content?: string; encoding?: string };
    try { file = await github(`/contents/${PATH}?ref=develop`); }
    catch {
        // The source repository is public; read access does not depend on write credentials.
        try {
            const response = await fetch(`https://api.github.com/repos/lodongo/manufusion-mems/contents/${PATH}?ref=develop`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'MEMS-KPI' } });
            if (!response.ok) throw new Error('Unavailable');
            file = await response.json() as typeof file;
        } catch { throw new HttpError(503, 'The KPI master in GitHub could not be read. The database has not been changed.'); }
    }
    if (!file.sha || typeof file.content !== 'string' || file.encoding !== 'base64') throw new HttpError(503, 'The KPI master in GitHub could not be read.');
    const text = Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8');
    try { return { sha: file.sha, text, entries: parseLibrary(text) }; }
    catch { throw new HttpError(503, 'The KPI master in GitHub is not readable.'); }
}

export function kpiText(entries: KpiEntries): string {
    const lines: string[] = [];
    for (const entry of Object.values(entries)) {
        if (!CODE.test(entry.key) || /[\r\n|]/.test(entry.title)) throw new Error('Invalid KPI code or title.');
        lines.push(`=${entry.key}|${entry.title}`);
        for (const [key, values] of Object.entries(entry.f)) {
            if (!/^[A-Za-z]+$/.test(key)) throw new Error('Invalid KPI field.');
            for (const value of values) {
                if (!value || /[\r\n]/.test(value)) throw new Error('Invalid KPI field value.');
                lines.push(`${key}|${value}`);
            }
        }
    }
    return lines.length ? lines.join('\n') + '\n' : '';
}

/** Validate each incoming record through the same rules as the existing editor. */
export function readKpiPackage(json: string): KpiEntries {
    let root: { formatVersion?: unknown; kpis?: unknown };
    try { root = JSON.parse(json); } catch { throw new HttpError(400, 'Choose a valid KPI JSON file.'); }
    if (!root || root.formatVersion !== 1 || !Array.isArray(root.kpis) || root.kpis.length > 1000) throw new HttpError(400, 'Use KPI format version 1 with at most 1,000 KPIs.');
    const entries: KpiEntries = {};
    for (const value of root.kpis) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Each KPI must be an object.');
        const item = value as Record<string, unknown>, key = typeof item.key === 'string' ? item.key : '';
        if (!CODE.test(key) || Object.prototype.hasOwnProperty.call(entries, key)) throw new HttpError(400, `Invalid or duplicate KPI code: ${key || '(empty)'}.`);
        if (typeof item.title !== 'string' || item.title.length > 120 || /[\r\n|]/.test(item.title) || !item.f || typeof item.f !== 'object' || Array.isArray(item.f)) throw new HttpError(400, `${key}: give a valid title and fields.`);
        for (const [field, values] of Object.entries(item.f as Record<string, unknown>)) {
            if (!Object.prototype.hasOwnProperty.call(SHAPE.kpis, field) || !Array.isArray(values) || values.length > 20 || values.some((v) => typeof v !== 'string' || v.length > 700 || /[\r\n]/.test(v))) throw new HttpError(400, `${key}: invalid field ${field}.`);
        }
        try { entries[key] = cleanEntry('kpis', { key, title: '', f: {} }, item); }
        catch (e) { throw new HttpError(400, `${key}: ${e instanceof Error ? e.message : 'Invalid KPI.'}`); }
        if (entries[key].f.area[0] !== key.slice(0, 3)) throw new HttpError(400, `${key}: the area must agree with its code.`);
    }
    return entries;
}

export function kpiPackage(entries: KpiEntries): string {
    return JSON.stringify({ formatVersion: 1, kpis: Object.values(entries).map(plainEntry) }, null, 2) + '\n';
}

export function checkKpiParents(entries: KpiEntries): void {
    for (const start of Object.keys(entries)) {
        const seen = new Set<string>(); let key = start;
        while (key && key !== '-') {
            if (seen.has(key)) throw new HttpError(400, `${start}: KPI parents form a cycle.`);
            if (!entries[key]) throw new HttpError(400, `${start}: parent KPI ${key} is not in the master.`);
            seen.add(key); key = entries[key].f.parent?.[0] ?? '';
        }
    }
}

/** Carry safe older Admin edits into GitHub; never silently replace a conflicting newer master. */
export function reconcileKpis(source: KpiEntries, stored: Record<string, StoredEntry>, chosen: KpiEntries = {}): { entries: KpiEntries; pending: string[] } {
    const entries = { ...source }, pending: string[] = [];
    for (const [key, item] of Object.entries(stored)) {
        if (Object.prototype.hasOwnProperty.call(chosen, key)) continue;
        const remote = source[key];
        if (!remote) { pending.push(key); continue; }
        if (!item.edited) continue;
        if (remote && (entryStamp(item) === entryStamp(remote) || (!item.offer && item.base === entryStamp(remote)))) entries[key] = plainEntry(item);
        else pending.push(key);
    }
    for (const [key, value] of Object.entries(chosen)) entries[key] = plainEntry(value);
    return { entries, pending };
}

/** Reconcile the database without losing Admin edits that still need a decision. */
export function storedKpis(entries: KpiEntries, prior: Record<string, StoredEntry>, pending: string[], removeMissing = false): Record<string, StoredEntry> {
    const out: Record<string, StoredEntry> = removeMissing ? {} : { ...prior }, held = new Set(pending);
    for (const key of held) if (prior[key] && !entries[key]) out[key] = { ...prior[key], edited: true };
    for (const [key, entry] of Object.entries(entries)) {
        const old = prior[key], stamp = entryStamp(entry);
        out[key] = held.has(key) && old ? { ...old, base: stamp, offer: plainEntry(entry) } : { ...plainEntry(entry), base: stamp, edited: false, offer: null };
    }
    return out;
}

/** Read the live GitHub master first, then safely refresh its database mirror. */
export async function ensureGithubKpis(): Promise<{ sha:string; changed:boolean; pending:number }> {
    const source = await githubKpis(), path = libraryPath('kpis');
    for (let attempt=0;attempt<3;attempt++) {
        const doc = await getDoc(path); let value:unknown;
        try { value=JSON.parse(str(doc?.data.entries)||'{}'); } catch { throw new HttpError(500,'The KPI database mirror could not be read.'); }
        if(!isObj(value))throw new HttpError(500,'The KPI database mirror is invalid.');
        const prior=value as unknown as Record<string,StoredEntry>, pending=Object.entries(prior).filter(([code,item])=>!source.entries[code]||(item.edited&&entryStamp(item)!==entryStamp(source.entries[code]))).map(([code])=>code);
        const items=storedKpis(source.entries,prior,pending,true);
        if(doc?.data.githubMaster===true&&doc.data.githubSha===source.sha&&JSON.stringify(items)===JSON.stringify(prior))return {sha:source.sha,changed:false,pending:pending.length};
        if(await commitChecked([{path,data:{...packLibrary(items),githubMaster:true,githubSha:source.sha,updatedBy:'SYSTEM'},precondition:doc?{updateTime:doc.updateTime!}:{exists:false}}])){
            await audit([{category:'system',action:'kpi.github.sync',actor:{uid:'SYSTEM',email:'system'},target:{type:'kpi_master',id:source.sha},details:`GitHub master synchronized; ${pending.length} earlier edits await a decision.`}]);
            return {sha:source.sha,changed:true,pending:pending.length};
        }
    }
    throw new HttpError(409,'The KPI database mirror changed during synchronization. Retry from MEMS Admin.');
}

export async function publishGithubKpis(source: KpiSource, entries: KpiEntries): Promise<{ sha: string; changed: boolean }> {
    const text = kpiText(entries);
    if (text === source.text) return { sha: source.sha, changed: false };
    let result: { content?: { sha?: string } };
    try { result = await github(`/contents/${PATH}`, 'PUT', { message: 'Update shared KPI master', branch: 'develop', sha: source.sha, content: Buffer.from(text).toString('base64') }); }
    catch { throw new HttpError(409, 'The KPI master could not be saved to GitHub. Refresh and try again; the database was not changed.'); }
    if (!result.content?.sha) throw new HttpError(503, 'GitHub did not confirm the KPI revision. Check the master before trying again.');
    return { sha: result.content.sha, changed: true };
}
