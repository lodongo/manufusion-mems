import { useCallback, useEffect, useRef, useState } from 'react';

// A file input that never reports back is the worst failure on a phone: the person taps "From gallery", nothing
// seems to happen and nothing is said. The browser or app wrapper gives no error for it, so this watches the tap:
//  - the picker did not open at all (the page never lost focus), or
//  - the picker opened and closed without a file or a cancel event.
// In both cases a visible hint says what happened and what to try. It is cleared the moment a file or a cancel
// arrives, so a normal pick never shows it.

export type PickerKind = 'camera' | 'gallery';

const NO_OPEN_MS = 2800;
const NO_RESULT_MS = 1600;

export function useFilePickerWatch() {
    const [hint, setHint] = useState('');
    const armed = useRef<PickerKind | null>(null);
    const left = useRef(false);
    const timers = useRef<number[]>([]);

    const clearTimers = useCallback(() => { timers.current.forEach(t => window.clearTimeout(t)); timers.current = []; }, []);
    const settle = useCallback(() => { armed.current = null; left.current = false; clearTimers(); setHint(''); }, [clearTimers]);
    const later = useCallback((ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); }, []);

    const message = (kind: PickerKind, opened: boolean) => {
        const name = kind === 'camera' ? 'camera' : 'gallery';
        return opened
            ? 'Nothing came back from the ' + name + '. If you chose a photo, tap ' + (kind === 'camera' ? 'Take photo' : 'From gallery') + ' and choose it again. A photo stored on this device works best; use Take photo if it keeps happening.'
            : 'The ' + name + ' did not open. Tap ' + (kind === 'camera' ? 'Take photo' : 'From gallery') + ' again. If it still does not open, use ' + (kind === 'camera' ? 'From gallery' : 'Take photo') + ' or update the MEMS app.';
    };

    /** Call from the input's click, before the system picker opens. */
    const arm = useCallback((kind: PickerKind) => {
        clearTimers();
        armed.current = kind;
        left.current = false;
        setHint('');
        later(NO_OPEN_MS, () => { if (armed.current === kind && !left.current) { armed.current = null; setHint(message(kind, false)); } });
    }, [clearTimers, later]);

    useEffect(() => {
        const away = () => { if (armed.current) left.current = true; };
        const back = () => {
            const kind = armed.current;
            if (!kind || !left.current) return;
            clearTimers();
            later(NO_RESULT_MS, () => { if (armed.current === kind) { armed.current = null; left.current = false; setHint(message(kind, true)); } });
        };
        const onVisibility = () => { if (document.visibilityState === 'hidden') away(); else back(); };
        // `cancel` does not bubble but it can be caught on the way down. A cancelled picker is not a fault.
        const onCancel = () => { if (armed.current) settle(); };
        window.addEventListener('blur', away);
        window.addEventListener('focus', back);
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('cancel', onCancel, true);
        return () => {
            window.removeEventListener('blur', away);
            window.removeEventListener('focus', back);
            document.removeEventListener('visibilitychange', onVisibility);
            document.removeEventListener('cancel', onCancel, true);
            clearTimers();
        };
    }, [clearTimers, later, settle]);

    return { pickerHint: hint, armPicker: arm, pickerSettled: settle };
}
