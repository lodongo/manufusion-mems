import { useCallback, useRef, type MouseEvent, type PointerEvent } from 'react';
import { createDoubleTapTracker, type PointInfo, type TargetLike } from './doubleTap';

// Double tap (touch, pen) or double click (mouse) anywhere on a wizard page moves to the next page.
//
// It is a shortcut for the visible Next button, never a second path: the caller passes the same validated handler.
// Pointer events are used for every input type, so there is no separate dblclick path to double-fire. The rules (what
// counts, what is ignored) live in ./doubleTap so they can be tested without a browser.
//
// The action runs from the click that follows the second tap, not from pointerup: that click is swallowed, so a card
// the first tap selected is not toggled again, and the next page is never under the finger while the browser still has
// a click to deliver (it would press whatever sits at that spot).

export type DoubleTarget = { element: Element; card: string };

const point = (event: PointerEvent<HTMLElement>): PointInfo => ({
    x: event.clientX, y: event.clientY, primary: event.isPrimary, pointerType: event.pointerType, button: event.button,
});

export function useDoubleActivate(onDouble: (target: DoubleTarget) => void, enabled: boolean) {
    const tracker = useRef<ReturnType<typeof createDoubleTapTracker>>(null as never);
    if (!tracker.current) tracker.current = createDoubleTapTracker();
    const latest = useRef(onDouble);
    latest.current = onDouble;
    const live = useRef(enabled);
    live.current = enabled;

    const onPointerDown = useCallback((event: PointerEvent<HTMLElement>) => { tracker.current.pointerDown(point(event)); }, []);
    const onPointerUp = useCallback((event: PointerEvent<HTMLElement>) => {
        const target = event.target instanceof Element ? event.target : null;
        tracker.current.pointerUp(point(event), target as TargetLike | null, enabled);
    }, [enabled]);
    const onClickCapture = useCallback((event: MouseEvent<HTMLElement>) => {
        const hit = tracker.current.takeClick();
        if (!hit || !live.current || !(event.target instanceof Element)) return;
        event.preventDefault();
        event.stopPropagation();
        // A double click would otherwise leave a word selected on the page.
        try { window.getSelection()?.removeAllRanges(); } catch { /* selection is cosmetic */ }
        latest.current({ element: event.target, card: hit.card });
    }, []);

    return { onPointerDown, onPointerUp, onClickCapture };
}
