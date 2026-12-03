import { Printer, X } from 'lucide-react';
import { Button } from '../../admin/kit';

// Printable count sheets of one count document: one page per sheet (A, B, C), each for its named counter, with the
// assets to look for (or blank lines in a blind count) and the signature lines. The signed sheet is photographed when
// the counter submits it.

export interface SheetData {
    org: string; session: string; title: string; code: string; location: string; start: string; end: string; blind: boolean; recountOf: string;
    sheets: Array<{ key: string; counterName: string }>; items: Array<{ tag: string; name: string; className: string }>; lines: number; printedAt: string; printedBy: string;
}

// Paper colours are fixed (not theme roles): a count sheet prints black on white whatever the app theme.
const PAPER = { background: '#ffffff', color: '#111111' } as const;
const MUTED = { color: '#555555' } as const;
const LINE = { borderBottom: '1px solid #9ca3af' } as const;
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .mems-count-sheet, .mems-count-sheet * { visibility: visible !important; }
  .mems-count-sheet { position: absolute; inset: 0; background: #fff; color: #000; }
  .mems-count-sheet .no-print { display: none !important; }
  .mems-count-page { break-after: page; padding: 10mm; box-shadow: none !important; border: 0 !important; }
  .mems-count-scroll { overflow: visible !important; height: auto !important; }
}`;

export default function CountSheet({ data, onClose }: { data: SheetData; onClose: () => void }) {
    const rows = data.blind ? Array.from({ length: Math.max(data.lines, 5) }, () => null) : data.items;
    return <div className='mems-count-sheet fixed inset-0 z-50 flex flex-col bg-page'>
        <style>{PRINT_CSS}</style>
        <div className='no-print flex shrink-0 items-center gap-2 border-b border-line bg-panel p-2'>
            <Button onClick={() => window.print()}><Printer className='h-4 w-4' />Print {data.sheets.length} sheet{data.sheets.length === 1 ? '' : 's'}</Button>
            <span className='flex-1 text-xs text-soft'>Then confirm printed on the document: counting opens.</span>
            <button type='button' aria-label='Close' onClick={onClose} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line text-ink'><X className='h-5 w-5' /></button>
        </div>
        <div className='mems-count-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
            {data.sheets.map((s) => <section key={s.key} style={PAPER} className='mems-count-page mb-4 space-y-3 rounded-xl border border-line p-4 text-[13px] shadow-sm'>
                <header style={{ borderBottom: '1px solid #000' }} className='flex flex-wrap items-start justify-between gap-2 pb-2'>
                    <div><p className='font-semibold'>{data.org}</p><p className='text-lg font-bold'>Asset count sheet {s.key}</p><p>{data.title}</p></div>
                    <div className='text-right font-mono text-xs'><p>{data.code}{data.recountOf ? ` (recount of ${data.recountOf})` : ''}</p><p>{data.session}</p><p>{data.start} to {data.end}</p></div>
                </header>
                <dl className='grid grid-cols-2 gap-2 text-xs'>
                    <div><dt style={MUTED}>Location</dt><dd className='font-semibold'>{data.location}</dd></div>
                    <div><dt style={MUTED}>Counter (sheet {s.key})</dt><dd className='font-semibold'>{s.counterName}</dd></div>
                    <div className='col-span-2'><dt style={MUTED}>How to count</dt><dd>Scan every asset you find here with the MEMS scanner, assigned to your sheet. {data.blind ? 'Blind count: write each asset you find on a line.' : 'Tick each asset you find; add any asset not listed on a blank line.'} Do not count assets in your own custody.</dd></div>
                </dl>
                <div className='overflow-x-auto'>
                    <table className='w-full border-collapse text-xs'>
                        <thead><tr style={{ borderBottom: '1px solid #000' }} className='text-left'><th className='w-8 py-1'>#</th><th className='py-1'>Asset tag</th><th className='py-1'>Name</th><th className='w-14 py-1'>Found</th><th className='w-20 py-1'>Condition 1–5</th><th className='py-1'>Note</th></tr></thead>
                        <tbody>
                            {rows.map((r, i) => <tr key={i} style={LINE} className='h-8'><td>{i + 1}</td><td className='font-mono'>{r?.tag ?? ''}</td><td>{r?.name ?? ''}</td><td>☐</td><td></td><td></td></tr>)}
                            {Array.from({ length: 5 }, (_, i) => <tr key={`x${i}`} style={LINE} className='h-8'><td>{rows.length + i + 1}</td><td></td><td></td><td>☐</td><td></td><td></td></tr>)}
                        </tbody>
                    </table>
                </div>
                <footer className='grid grid-cols-1 gap-4 pt-4 text-xs sm:grid-cols-3'>
                    <p>Counter: ____________________<br />Signature and date</p>
                    <p>Supervisor: ____________________<br />Signature and date</p>
                    <p style={MUTED}>Printed {data.printedAt.slice(0, 16).replace('T', ' ')} by {data.printedBy}</p>
                </footer>
            </section>)}
        </div>
    </div>;
}
