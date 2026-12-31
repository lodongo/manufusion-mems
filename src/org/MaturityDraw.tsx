import { useEffect, useRef, useState } from 'react';
import { Circle, MoveUpRight, PenLine, Undo2, X } from 'lucide-react';
import { Button, Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import { Alert } from '../components/ui';
import { post } from './maturityUi';

// Drawing on a photo: a line, an arrow or a circle shows what is meant. The photo itself stays as it is; the drawing is
// saved as a second file, with the fingerprint and the day of the photo below it.

type Tool = 'arrow' | 'circle' | 'pen';
type Mark = { tool: Tool; color: string; at: Array<[number, number]> };
const COLORS: Array<[string, string]> = [['#e11d2e', 'Red'], ['#facc15', 'Yellow'], ['#2563eb', 'Blue'], ['#ffffff', 'White']], TOOLS: Array<[Tool, string, typeof Circle]> = [['arrow', 'Arrow', MoveUpRight], ['circle', 'Circle', Circle], ['pen', 'Line', PenLine]];

function draw(g: CanvasRenderingContext2D, m: Mark, unit: number) {
    const [a, b] = [m.at[0], m.at[m.at.length - 1]]; const path = () => {
        g.beginPath(); if (m.tool === 'pen') { g.moveTo(...a); for (const p of m.at.slice(1)) g.lineTo(...p); if (m.at.length === 1) g.lineTo(a[0] + 0.1, a[1]); }
        else if (m.tool === 'circle') g.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(unit, Math.abs(b[0] - a[0]) / 2), Math.max(unit, Math.abs(b[1] - a[1]) / 2), 0, 0, 2 * Math.PI);
        else { const w = Math.atan2(b[1] - a[1], b[0] - a[0]), head = unit * 5; g.moveTo(...a); g.lineTo(...b); for (const s of [-1, 1]) { g.moveTo(...b); g.lineTo(b[0] - head * Math.cos(w + s * 0.5), b[1] - head * Math.sin(w + s * 0.5)); } }
        g.stroke();
    };
    // A dark or light edge keeps the mark readable on every photo.
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = m.color === '#ffffff' || m.color === '#facc15' ? 'rgba(0,0,0,.65)' : 'rgba(255,255,255,.8)'; g.lineWidth = unit * 1.9; path(); g.strokeStyle = m.color; g.lineWidth = unit; path();
}
export default function MaturityDraw({ run, consultId = '', file, onDone, onClose }: { run: string; consultId?: string; file: { id: string; name: string }; onDone: (f: { id: string; name: string }) => void; onClose: () => void }) {
    const canvas = useRef<HTMLCanvasElement>(null), image = useRef<HTMLImageElement | null>(null), now = useRef<Mark | null>(null), [marks, setMarks] = useState<Mark[]>([]), [tool, setTool] = useState<Tool>('arrow'), [color, setColor] = useState(COLORS[0][0]), [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const paint = (list: Mark[]) => { const c = canvas.current, i = image.current, g = c?.getContext('2d'); if (!c || !i || !g) return; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height); for (const m of list) draw(g, m, Math.max(c.width, c.height) / 160); };
    useEffect(() => { let on = true; void (async () => { try { const r = await post<{ mime: string; content: string }>('attachment/open', { id: file.id, bytes: true, seen: true }), i = new Image(); await new Promise<void>((ok, no) => { i.onload = () => ok(); i.onerror = () => no(new Error('The photo could not be opened.')); i.src = `data:${r.mime};base64,${r.content}`; }); if (!on) return; const k = Math.min(1, 1600 / Math.max(i.naturalWidth, i.naturalHeight)); image.current = i; canvas.current!.width = Math.round(i.naturalWidth * k); canvas.current!.height = Math.round(i.naturalHeight * k); paint([]); setReady(true); } catch (e) { if (on) setProblem(messageOf(e)); } })(); return () => { on = false; }; }, [file.id]);
    useEffect(() => { if (ready) paint(marks); }, [marks, ready]);
    useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } }; window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true); }, [onClose]);
    const spot = (e: React.PointerEvent): [number, number] => { const c = canvas.current!, b = c.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * c.width, ((e.clientY - b.top) / b.height) * c.height]; };
    async function save() {
        setBusy(true); setProblem(''); try { const c = canvas.current!; let out = ''; for (const q of [0.8, 0.65, 0.5, 0.35]) { out = c.toDataURL('image/jpeg', q); if (out.length <= 600_000) break; } const name = `${file.name.replace(/\.[^.]+$/, '').replace(/ \(drawing\)$/, '').slice(0, 140)} (drawing).jpg`; onDone(await post<{ id: string; name: string }>('attachment/upload', { id: run, consultId, name, mime: 'image/jpeg', drawnFrom: file.id, content: out.slice(out.indexOf(',') + 1) })); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    }
    return <div role='dialog' aria-modal='true' aria-label='Draw on the photo' className='fixed inset-0 z-[95] flex flex-col bg-page'>
        <header className='flex shrink-0 items-center gap-1 border-b border-line bg-panel px-1.5 pt-[env(safe-area-inset-top)]'><button type='button' aria-label='Close' onClick={onClose} className='flex h-14 w-11 items-center justify-center text-soft'><X aria-hidden className='h-5 w-5' /></button><h2 className='min-w-0 flex-1 truncate text-sm font-semibold text-ink'>Draw on the photo</h2><button type='button' aria-label='Undo' disabled={!marks.length || busy} onClick={() => setMarks((l) => l.slice(0, -1))} className='flex h-14 w-11 items-center justify-center text-ink disabled:opacity-40'><Undo2 aria-hidden className='h-5 w-5' /></button><Button busy={busy} disabled={!marks.length} onClick={() => void save()}>Save</Button></header>
        {problem && <div className='p-3'><Alert tone='error'>{problem}</Alert></div>}
        <div className='flex min-h-0 flex-1 items-center justify-center p-2'>{!ready && !problem && <Spinner />}<canvas ref={canvas} aria-label={`Photo ${file.name}`} hidden={!ready} className='max-h-full max-w-full touch-none rounded-lg'
            onPointerDown={(e) => { if (busy) return; e.currentTarget.setPointerCapture(e.pointerId); now.current = { tool, color, at: [spot(e)] }; paint([...marks, now.current]); }} onPointerMove={(e) => { const m = now.current; if (!m) return; if (m.tool === 'pen') m.at.push(spot(e)); else m.at[1] = spot(e); paint([...marks, m]); }}
            onPointerUp={() => { const m = now.current; now.current = null; if (m && (m.tool === 'pen' || m.at.length > 1)) setMarks((l) => [...l, m]); else paint(marks); }} onPointerCancel={() => { now.current = null; paint(marks); }} /></div>
        <footer className='flex shrink-0 flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-line bg-panel p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]'><div role='radiogroup' aria-label='Tool' className='flex gap-2'>{TOOLS.map(([k, label, Icon]) => <button key={k} type='button' role='radio' aria-checked={tool === k} aria-label={label} onClick={() => setTool(k)} className={`flex h-12 w-12 items-center justify-center rounded-xl border-2 text-ink ${tool === k ? 'border-brand bg-brand/10' : 'border-line'}`}><Icon aria-hidden className='h-5 w-5' /></button>)}</div>
            <div role='radiogroup' aria-label='Color' className='flex gap-2'>{COLORS.map(([k, label]) => <button key={k} type='button' role='radio' aria-checked={color === k} aria-label={label} onClick={() => setColor(k)} className={`flex h-12 w-10 items-center justify-center rounded-xl border-2 ${color === k ? 'border-brand' : 'border-transparent'}`}><span className='h-7 w-7 rounded-full border border-muted' style={{ background: k }} /></button>)}</div></footer>
    </div>;
}
