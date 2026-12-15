// Double tap / double click detection without React or the DOM, so the rules can be tested on their own.
//
// A double activation is two quick taps (WINDOW_MS) close together (SLOP_PX), each a tap and not a drag or scroll,
// on empty page space, on text or on a selection card (a button that carries aria-pressed). It never counts inside a
// text field, select, label or link, on an ordinary action button, or inside an element marked data-no-dblnext.

export const WINDOW_MS = 380;
export const SLOP_PX = 32;
export const TAP_PX = 12;
export const CLICK_MS = 700;
export const NEVER = 'input, textarea, select, label, a, [contenteditable="true"], [role="slider"], [data-no-dblnext]';
export const CONTROL = 'button, [role="button"]';
export const CARD_ATTRIBUTE = 'data-card-code';

/** The parts of an Element the rules need. */
export interface TargetLike {
    closest(selector: string): TargetLike | null;
    hasAttribute(name: string): boolean;
    getAttribute(name: string): string | null;
}
export interface PointInfo { x: number; y: number; primary: boolean; pointerType: string; button: number }
export type TapResult = { kind: 'ignored' } | { kind: 'single' } | { kind: 'double'; card: string };

export function createDoubleTapTracker(now: () => number = Date.now) {
    let down: { x: number; y: number } | null = null;
    let last: { x: number; y: number; at: number } | null = null;
    let pending: { card: string; at: number } | null = null;
    return {
        pointerDown(point: PointInfo) {
            down = point.primary ? { x: point.x, y: point.y } : null;
        },
        pointerUp(point: PointInfo, target: TargetLike | null, enabled: boolean): TapResult {
            const start = down;
            down = null;
            if (!enabled || !point.primary || !start || !target) { last = null; return { kind: 'ignored' }; }
            if (point.pointerType === 'mouse' && point.button !== 0) { last = null; return { kind: 'ignored' }; }
            // A drag, a scroll or a text selection is not a tap.
            if (Math.hypot(point.x - start.x, point.y - start.y) > TAP_PX) { last = null; return { kind: 'ignored' }; }
            if (target.closest(NEVER)) { last = null; return { kind: 'ignored' }; }
            const control = target.closest(CONTROL);
            if (control && !control.hasAttribute('aria-pressed')) { last = null; return { kind: 'ignored' }; }
            const at = now();
            const previous = last;
            if (previous && at - previous.at <= WINDOW_MS && Math.hypot(point.x - previous.x, point.y - previous.y) <= SLOP_PX) {
                last = null;
                const card = target.closest(`[${CARD_ATTRIBUTE}]`)?.getAttribute(CARD_ATTRIBUTE) || '';
                pending = { card, at };
                return { kind: 'double', card };
            }
            last = { x: point.x, y: point.y, at };
            return { kind: 'single' };
        },
        /** The click that follows the second tap. The caller runs its action from this click, in the capture phase, and
         * swallows it: the second tap then cannot toggle a card again, and the new page is not under the finger while
         * the browser still has a click to deliver, so nothing on it is pressed by mistake. Returns null for any other
         * click (keyboard, a later tap) and for a click that never arrived in time. */
        takeClick(): { card: string } | null {
            const held = pending;
            pending = null;
            return held && now() - held.at <= CLICK_MS ? { card: held.card } : null;
        },
    };
}
