import { HttpError, getDoc, listDocs, nowIso, runQuery, str, writeDoc, type Doc } from './core';
import { orgRoute } from './guards';
import { audit } from './audit';
import { KEYED, digest, markOf, markState } from './auditMark';

// ---------------------------------------------------------------------------
// Proof that nobody altered the audit trail. Each entry carries its own mark; every night the entries of the day are
// sealed together and the seal includes the seal of the day before. A changed, missing or added entry breaks its day,
// and a changed seal breaks every day after it. The storage layer already refuses to change either.
// ---------------------------------------------------------------------------

const DAY = 86_400_000, SEAL_CAP = 40_000, FIRST_DAYS = 30;
const next = (day: string, n = 1) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
async function entriesOf(orgId: string, day: string): Promise<Doc[]> {
    const out: Doc[] = [];
    const op = (o: string, v: string) => ({ fieldFilter: { field: { fieldPath: 'at' }, op: o, value: { stringValue: v } } });
    let from = `${day}T00:00:00.000Z`, seen = new Set<string>();
    // Read on from the last time seen instead of skipping, so a long day costs the same per page.
    for (;;) {
        const page = (await runQuery({ from: [{ collectionId: 'audit_events' }], where: { compositeFilter: { op: 'AND', filters: [op('GREATER_THAN_OR_EQUAL', from), op('LESS_THAN', `${next(day)}T00:00:00.000Z`)] } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'ASCENDING' }], limit: 1000 }, `organizations/${orgId}`))
            .filter((d) => str(d.data.at) >= from && str(d.data.at) < `${next(day)}T00:00:00.000Z`);
        const fresh = page.filter((d) => !seen.has(d.id));
        out.push(...fresh);
        if (out.length > SEAL_CAP) throw new HttpError(503, 'Too many entries on one day to seal at once.');
        if (page.length < 1000 || !fresh.length) return out;
        from = str(page[page.length - 1].data.at);
        seen = new Set(page.filter((d) => str(d.data.at) === from).map((d) => d.id));
    }
}
const sum = (docs: Doc[], prev: string, day: string) => digest([day, prev, ...docs.map((d) => `${d.id}=${markOf(d.data)}`).sort()].join('\n'));
const sealsPath = (orgId: string) => `organizations/${orgId}/audit_seals`;
const sealsOf = async (orgId: string) => (await listDocs(sealsPath(orgId))).sort((a, b) => a.id.localeCompare(b.id));

/** Seals every finished day that has no seal yet. Returns the number of days sealed. */
export async function sealOrganization(orgId: string, deadline = Date.now() + 60_000, now = new Date()): Promise<number> {
    const seals = await sealsOf(orgId), last = seals[seals.length - 1], yesterday = new Date(now.getTime() - DAY).toISOString().slice(0, 10);
    let day = last ? next(last.id) : next(yesterday, -FIRST_DAYS + 1), prev = last ? str(last.data.seal) : '', n = 0;
    for (; day <= yesterday && Date.now() < deadline; day = next(day)) {
        const docs = await entriesOf(orgId, day), seal = sum(docs, prev, day), data = { day, entries: docs.length, previous: prev, seal, keyed: KEYED(), sealedAt: nowIso() };
        if (!(await writeDoc(`${sealsPath(orgId)}/${day}`, data, { exists: false }))) return n;
        // The platform keeps its own copy, so replacing the seals of one organization would show.
        await writeDoc(`audit_seals/${orgId}_${day}`, { orgId, ...data }, { exists: false });
        prev = seal; n++;
    }
    return n;
}
export const SEAL_STATE = 'system/audit_seal_state';
/** Night job. Continues where it stopped. */
export async function executeAuditSeals(deadline: number): Promise<{ organizations: number; days: number }> {
    const orgs = (await listDocs('organizations')).map((x) => x.id).sort(), st = (await getDoc(SEAL_STATE))?.data ?? {}, from = str(st.cursor);
    let days = 0, done = 0, cursor = '';
    for (const id of orgs.filter((x) => x > from)) {
        if (Date.now() > deadline - 5_000) { cursor = orgs[orgs.indexOf(id) - 1] ?? ''; break; }
        try { days += await sealOrganization(id, deadline - 5_000); done++; } catch (e) { console.error('AUDIT_SEAL_FAILED', id, e instanceof Error ? e.message : e); }
    }
    await writeDoc(SEAL_STATE, { cursor, lastCompletedAt: cursor ? str(st.lastCompletedAt) : nowIso(), lastResult: { organizations: done, days } });
    return { organizations: done, days };
}

export interface DayCheck { day: string; entries: number; found: number; state: 'intact' | 'altered' | 'open' | 'unsealed'; note: string; sealedAt: string }
export async function checkTrail(orgId: string, from: string, to: string): Promise<DayCheck[]> {
    const seals = await sealsOf(orgId), by = new Map(seals.map((s) => [s.id, s])), today = nowIso().slice(0, 10), out: DayCheck[] = [];
    for (let day = from; day <= to; day = next(day)) {
        const s = by.get(day), docs = await entriesOf(orgId, day), changed = docs.filter((d) => markState(d.data) === 'changed').length;
        if (!s) { out.push({ day, entries: docs.length, found: docs.length, state: changed ? 'altered' : day >= today ? 'open' : 'unsealed', note: changed ? `${changed} changed` : day >= today ? 'Sealed tonight' : 'Not sealed yet', sealedAt: '' }); continue; }
        const before = by.get(next(day, -1)), copy = await getDoc(`audit_seals/${orgId}_${day}`), found = docs.length, was = Number(s.data.entries) || 0, notes: string[] = [];
        if (changed) notes.push(`${changed} changed`);
        if (found !== was) notes.push(found < was ? `${was - found} missing` : `${found - was} added later`);
        if (before && str(before.data.seal) !== str(s.data.previous)) notes.push('does not follow the seal of the day before');
        if (copy && str(copy.data.seal) !== str(s.data.seal)) notes.push('differs from the copy MEMS keeps');
        if (!notes.length && (s.data.keyed === true) === KEYED() && sum(docs, str(s.data.previous), day) !== str(s.data.seal)) notes.push('the content does not match its seal');
        out.push({ day, entries: was, found, state: notes.length ? 'altered' : 'intact', note: notes.join(', ') || 'Nothing changed', sealedAt: str(s.data.sealedAt) });
    }
    return out;
}

export const auditSealRoutes = {
    'POST /api/org/audit/check': [
        orgRoute('org.audit.check', 'ADM.audit', async (ctx) => {
            const to = str(ctx.body.to) || nowIso().slice(0, 10), from = str(ctx.body.from) || next(to, -6);
            if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))) || from > to || next(from, 31) < to) throw new HttpError(400, 'Choose a period of up to 31 days.');
            const days = await checkTrail(ctx.orgId, from, to), bad = days.filter((d) => d.state === 'altered');
            await audit([{ category: 'security', action: 'org.audit.check', outcome: bad.length ? 'failure' : 'success', priority: bad.length ? 'high' : 'normal', actor: ctx.actor, meta: ctx.meta, orgId: ctx.orgId, target: { type: 'audit', label: `${from} to ${to}` }, details: bad.length ? `Altered: ${bad.map((d) => d.day).join(', ')}` : `${days.length} day(s) checked, nothing altered` }]);
            return { days, keyed: KEYED(), sealed: days.filter((d) => d.sealedAt).length };
        }),
    ],
};
