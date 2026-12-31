// What people did in an area, one record for each program in a cost center: maturity_activity/{cost center}__{program}.
// It holds the last five weeks. The lasting record is the list of changes of each assessment and the audit trail.
import { commitChecked, getDoc, nowIso, str, type Doc } from './core';
import { addEvent, type Area, type Event, type Kind } from '../src/shared/maturityActivity';

export const activityPath = (orgId: string) => `organizations/${orgId}/maturity_activity`;
const line = (e: Event) => [e.t, e.u, e.c, e.k, e.f ?? '', e.o ?? ''].join('|');
const read = (s: string): Event => { const [t, u, c, k, f, o] = s.split('|'); return { t, u, c, k: k as Kind, f: f ? Number(f) : null, o: o ? Number(o) : null }; };
export const areaOf = (d: Doc): Area => ({ sectionId: str(d.data.sectionId), programCode: str(d.data.programCode), total: Number(d.data.total) || 0, events: (Array.isArray(d.data.events) ? d.data.events : []).map((x) => read(str(x))) });
/** Never stops the work itself: a lost event only makes the numbers of the day a little lower. */
export async function noteActivity(orgId: string, uid: string, at: { sectionId: string; programCode: string; total?: number }, events: Array<{ k: Kind; c?: string; f?: number | null; o?: number | null }>): Promise<void> {
    if (!at.sectionId || !at.programCode || !events.length) return; const path = `${activityPath(orgId)}/${at.sectionId}__${at.programCode}`;
    try {
        for (let i = 0; i < 4; i++) {
            const old = await getDoc(path), now = nowIso(); let list = old ? areaOf(old).events : []; for (const e of events) list = addEvent(list, { t: now, u: uid, c: e.c ?? '', k: e.k, f: e.f, o: e.o });
            if (await commitChecked([{ path, data: { sectionId: at.sectionId, programCode: at.programCode, total: at.total ?? (Number(old?.data.total) || 0), events: list.map(line), updatedAt: now }, precondition: old ? { updateTime: old.updateTime } : { exists: false } }])) return;
        }
    } catch (e) { console.warn('Maturity activity was not counted', e); }
}
