import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';

/** A list whose order is set by dragging a row up or down by its handle, or with the arrows (also from a keyboard). */
export default function SortList({ items, onMove, label }: { items: Array<{ key: string; name: string; body: ReactNode }>; onMove: (from: number, to: number) => void; label: string }) {
    const rows = useRef<Array<HTMLLIElement | null>>([]), [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
    const move = (from: number, to: number) => { if (to >= 0 && to < items.length && to !== from) onMove(from, to); };
    const over = (y: number) => { let at = 0; for (let i = 0; i < items.length; i++) { const r = rows.current[i]?.getBoundingClientRect(); if (r && y > r.top) at = i; } return at; };
    const down = (i: number) => (e: PointerEvent<HTMLButtonElement>) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, to: i }); };
    const track = (e: PointerEvent<HTMLButtonElement>) => { if (drag) setDrag({ ...drag, to: over(e.clientY) }); };
    const drop = () => { if (drag) move(drag.from, drag.to); setDrag(null); };
    const keys = (i: number) => (e: KeyboardEvent) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, i + (e.key === 'ArrowUp' ? -1 : 1)); } };
    const arrow = 'flex h-6 w-9 items-center justify-center text-muted disabled:opacity-30';
    return <ol aria-label={label} className='divide-y divide-line'>{items.map((x, i) => <li key={x.key} ref={(el) => { rows.current[i] = el; }} className={`flex items-center gap-1 ${drag?.from === i ? 'opacity-50' : ''} ${drag && drag.to === i && drag.from !== i ? 'bg-line' : ''}`}>
        <button type='button' aria-label={`Drag ${x.name} up or down`} onPointerDown={down(i)} onPointerMove={track} onPointerUp={drop} onPointerCancel={() => setDrag(null)} onKeyDown={keys(i)} className='flex min-h-12 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-muted'><GripVertical aria-hidden className='h-5 w-5' /></button>
        <div className='min-w-0 flex-1'>{x.body}</div>
        <span className='flex shrink-0 flex-col'><button type='button' aria-label={`Move ${x.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)} className={arrow}><ChevronUp aria-hidden className='h-4 w-4' /></button><button type='button' aria-label={`Move ${x.name} down`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} className={arrow}><ChevronDown aria-hidden className='h-4 w-4' /></button></span>
    </li>)}</ol>;
}

/** Puts the entries that match in a new order, and leaves every other entry where it is. */
export function reorder<T>(all: T[], match: (x: T) => boolean, from: number, to: number): T[] {
    const own = all.filter(match), [one] = own.splice(from, 1); own.splice(to, 0, one); let k = 0;
    return all.map((x) => (match(x) ? own[k++] : x));
}
