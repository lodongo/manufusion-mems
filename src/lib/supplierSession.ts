// A test purchase lets the super admin answer as the supplier. The signed-in link is handed to the supplier page in memory only:
// nothing is written to the browser, and closing or reloading the page ends it.
export interface HeldSession { token: string; session: string; back: string }
let held: HeldSession | null = null;
export const holdSession = (s: HeldSession) => { held = s; };
export const heldSession = (token: string) => (held?.token === token ? held : null);
