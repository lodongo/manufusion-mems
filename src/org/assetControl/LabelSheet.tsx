import { Download, Printer, X } from 'lucide-react';
import { Button } from '../../admin/kit';

// Printable sheet of asset labels (70 × 35 mm each, SVG from the server). Print uses the device's print service
// (A4 sheet or a label printer); each label can also be saved as SVG for a label-printer program.

const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .mems-label-sheet, .mems-label-sheet * { visibility: visible !important; }
  .mems-label-sheet { position: absolute; inset: 0; padding: 8mm; background: #fff; }
  .mems-label-sheet .no-print { display: none !important; }
  .mems-label-grid { display: grid; grid-template-columns: repeat(2, 70mm); gap: 4mm; }
  .mems-label-grid img { width: 70mm; height: 35mm; break-inside: avoid; }
}`;

export default function LabelSheet({ labels, onClose }: { labels: Array<{ tag: string; version: number; svg: string }>; onClose: () => void }) {
    const url = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const save = (l: { tag: string; version: number; svg: string }) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([l.svg], { type: 'image/svg+xml' }));
        a.download = `${l.tag}_label_v${l.version}.svg`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    return <div className='mems-label-sheet fixed inset-0 z-50 flex flex-col bg-page'>
        <style>{PRINT_CSS}</style>
        <div className='no-print flex shrink-0 items-center gap-2 border-b border-line bg-panel p-2'>
            <Button onClick={() => window.print()}><Printer className='h-4 w-4' />Print {labels.length}</Button>
            <span className='flex-1 text-xs text-soft'>Print on durable label stock; stick on a clean, flat, visible surface.</span>
            <button type='button' aria-label='Close' onClick={onClose} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line text-ink'><X className='h-5 w-5' /></button>
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
            <div className='mems-label-grid grid grid-cols-1 gap-3 sm:grid-cols-2'>
                {labels.map((l) => <figure key={l.tag} className='space-y-1'>
                    <img src={url(l.svg)} alt={`Label ${l.tag} version ${l.version}`} className='w-full max-w-[420px] rounded border border-line bg-white' />
                    <figcaption className='no-print flex items-center justify-between text-xs text-soft'>{l.tag} · v{l.version}
                        <button type='button' onClick={() => save(l)} className='flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-brand'><Download className='h-4 w-4' />SVG</button></figcaption>
                </figure>)}
            </div>
        </div>
    </div>;
}
