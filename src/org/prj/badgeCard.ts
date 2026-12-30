import { downloadDataUrl } from '../../lib/xlsx';

// The badge as a picture, 54 by 85.6 mm at 300 dots an inch. The same picture is shown, printed and saved, in any alphabet.
const W = 638, H = 1011;
export interface BadgeFacts { buyer: string; project: string; name: string; title: string; company: string; number: string; no: number; until: string; plate: string; picture: string; url: string }
export async function badgePicture(b: BadgeFacts): Promise<string> {
    const { default: QR } = await import('qrcode'), canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const g = canvas.getContext('2d'); if (!g) throw new Error('This browser could not draw the badge.');
    const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('The photo could not be drawn.')); i.src = src; }), text = (s: string, y: number, size: number, weight = 700, colour = '#0f172a', max = W - 60) => { let k = size, t = s; const font = () => { g.font = `${weight} ${k}px system-ui, sans-serif`; }; font(); while (g.measureText(t).width > max && k > size * 0.6) { k -= 2; font(); } while (g.measureText(t).width > max && t.length > 4) t = `${t.replace(/…$/, '').slice(0, -1)}…`; g.fillStyle = colour; g.textAlign = 'center'; g.fillText(t, W / 2, y); };
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); g.fillStyle = '#0f3d2e'; g.fillRect(0, 0, W, 132); text(b.buyer, 58, 38, 700, '#ffffff'); text('CONTRACTOR', 108, 34, 800, '#facc15');
    const side = 290, x = (W - side) / 2, y = 156; if (b.picture) g.drawImage(await load(b.picture), x, y, side, side); g.strokeStyle = '#0f3d2e'; g.lineWidth = 6; g.strokeRect(x, y, side, side);
    text(b.name, 506, 46, 800); text(b.title, 552, 32, 600, '#0f3d2e'); text(b.company, 594, 30, 500, '#334155'); text(b.project, 630, 24, 500, '#64748b');
    const q = await load(await QR.toDataURL(b.url, { errorCorrectionLevel: 'M', margin: 1, width: 270 })); g.drawImage(q, (W - 270) / 2, 646, 270, 270);
    text(`${b.number}  No. ${b.no}`, 944, 26, 700); text([b.until ? `Valid until ${b.until}` : '', b.plate].filter(Boolean).join('   ') || 'Scan to check', 980, 24, 600, '#334155'); return canvas.toDataURL('image/png');
}
export async function saveBadge(picture: string, name: string): Promise<void> { const { jsPDF } = await import('jspdf'), pdf = new jsPDF({ unit: 'mm', format: [54, 85.6] }); pdf.addImage(picture, 'PNG', 0, 0, 54, 85.6); downloadDataUrl(pdf.output('datauristring'), `Badge ${name.replace(/[^\p{L}\p{N} ._-]/gu, '')}.pdf`); }
