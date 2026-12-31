import { PREFS, readPrefs, type Prefs } from '../shared/maturityTeam';
import { post } from './maturityUi';

// How a person likes to work in an assessment. The phone answers at once; the server keeps it for the next device.
const KEY = 'mems.maturity.view';
let now: Prefs | null = null;
export function keepPrefs(next?: Prefs, send = false): Prefs {
    if (next) { now = readPrefs(next); try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* only for this visit */ } if (send) void post('view/save', { prefs: now }).catch(() => undefined); return now; }
    if (!now) try { const raw = localStorage.getItem(KEY); now = raw ? readPrefs(JSON.parse(raw)) : null; } catch { now = null; } return now ?? PREFS;
}
export const knowsPrefs = () => { keepPrefs(); return now !== null; };
