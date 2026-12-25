// A supplier page opened from inside MEMS: from the supplier portal, or by the super admin from a test purchase.
// The link is handed over in memory only. `session` means the code was already given; otherwise the page asks for it, and
// `code` is filled in only for a test. Closing or reloading the page ends it.
export interface HeldSession { token: string; session: string; back: string; backLabel: string; code?: string; sentTo?: string }
let held: HeldSession | null = null;
export const holdSession = (s: HeldSession) => { held = s; };
export const heldSession = (token: string) => (held?.token === token ? held : null);
/** The code was accepted: coming back to the same page does not ask again. */
export const keepSession = (token: string, session: string) => { if (held?.token === token) held = { ...held, session, code: undefined }; };

// The portal sign-in. It lives in this browser tab, so that opening the mail app for a code does not lose it on a phone.
// It ends with the tab, on signing out, or on the server after an hour without use.
export interface PortalSession { portal: string; email: string; session: string }
const KEY = 'mems.supplierPortal';
let portal: PortalSession | null = null;
export function portalSession(id: string): PortalSession | null {
    if (!portal) try { portal = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as PortalSession | null; } catch { portal = null; }
    return portal?.portal === id && portal.session ? portal : null;
}
export function setPortalSession(s: PortalSession | null) {
    portal = s;
    try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch { /* kept in memory */ }
}
// What the test sign-in fills in on the portal page.
let hint: { portal: string; email: string; code: string } | null = null;
export const hintPortal = (h: typeof hint) => { hint = h; };
export const portalHint = (id: string) => (hint?.portal === id ? hint : null);
