import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import { Pen, printable } from './paperFonts';
import type { Lot, ScopeItem, SpecRow } from '../src/shared/projectIdeas';

// The scope of work, technical specification and request for proposal of one lot, as the document suppliers read.
// It never holds a budget, an estimate or a name inside the organization.

const W = 595.28, H = 841.89, M = 44, FLOOR = 54, INK = rgb(0.06, 0.09, 0.16), SOFT = rgb(0.32, 0.39, 0.48), LINE = rgb(0.8, 0.84, 0.88), GREEN = rgb(0.02, 0.45, 0.35);
export async function lotPdf(x: { orgName: string; reference: string; project: string; lot: Lot; covers: ScopeItem[]; assets: Array<{ name: string; quantity: number; spec: SpecRow[]; notes: string }>; form: string; date: string; /** What each accepted milestone pays. */ payment?: Array<{ name: string; pct: number }> }): Promise<Buffer> {
    const { lot: l } = x, pdf = await PDFDocument.create(), pen = await Pen.create(pdf, JSON.stringify(x));
    pdf.setTitle(printable(`${x.reference} ${l.name}`)); pdf.setAuthor(printable(x.orgName)); pdf.setCreator('MEMS'); pdf.setProducer('MEMS');
    let page: PDFPage = pdf.addPage([W, H]), y = H - M;
    const room = (n: number) => { if (y - n < FLOOR) { page = pdf.addPage([W, H]); y = H - M; } };
    const para = (s: string, size = 10, style: 'normal' | 'bold' = 'normal', color = INK, left = M, width = W - 2 * M) => { for (const t of pen.wrap(s, size, width, style)) { room(size + 4); y -= size + 4; pen.draw(page, t, left, y, size, style, color); } };
    const head = (s: string) => { room(44); y -= 14; para(s, 12, 'bold', GREEN); y -= 3; };
    const block = (title: string, s: string) => { if (s.trim()) { head(title); para(s); } };
    const table = (rows: SpecRow[]) => { for (const r of rows) {
        const a = pen.wrap(r.name, 9.5, 210), b = pen.wrap(`${r.value}${r.unit ? ` ${r.unit}` : ''}`, 9.5, W - 2 * M - 226, 'bold'), n = Math.max(a.length, b.length);
        room(n * 13 + 6); const top = y;
        a.forEach((t, i) => pen.draw(page, t, M, top - 12 - i * 13, 9.5, 'normal', SOFT)); b.forEach((t, i) => pen.draw(page, t, M + 226, top - 12 - i * 13, 9.5, 'bold', INK));
        y = top - n * 13 - 5; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
    } };
    para(x.orgName, 10, 'normal', SOFT); para(l.name, 17, 'bold'); para(`${x.reference}. ${x.project}`, 10, 'normal', SOFT); para(`Scope of work, technical specification${l.rfp.full ? ' and request for proposal' : ''}. ${x.date}`, 10, 'normal', SOFT);
    head('What this covers'); para(x.covers.map((c) => c.label).join(', ')); if (l.turnkey) para('One supplier takes the whole work, from supply to handover (turnkey).');
    block('Scope of work', l.scope); block('Not included', l.exclusions);
    for (const a of x.assets) { head(`Equipment: ${a.name}, ${a.quantity}`); table(a.spec); if (a.notes.trim()) para(a.notes); }
    if (l.spec.length) { head('Technical specification'); table(l.spec); }
    if (l.lines.length) { head('Line items'); l.lines.forEach((x, i) => {
        para(`${i + 1}. ${String(x.requirement ?? '')}: ${String(x.quantity ?? '')} ${String(x.unit ?? '')}`, 10, 'bold');
        if (x.entryName) para(String(x.entryName), 9.5, 'normal', SOFT);
        table(((x.attributeView as Array<{ name: string; value: string; unit: string }> | undefined) ?? []).map((a) => ({ name: a.name, value: a.value, unit: a.unit })));
    }); }
    block('Standards and codes', l.standards); block('Tests and acceptance', l.tests); block('Delivery and logistics', l.delivery); block('Documents to hand over', l.documents); block('Training', l.training); block('Warranty and support', l.warranty);
    head('Time and contract'); para(`Complete by ${l.completion}. Contract form: ${x.form}.`);
    if (x.payment?.length) { head('Payment by milestone'); para('An invoice is paid for the milestones the project has accepted. Percentages are of the price of this item.'); table(x.payment.map((m) => ({ name: m.name, value: String(m.pct), unit: '%' }))); }
    if (l.rfp.full) { block('What a supplier must prove', l.rfp.qualification); block('What the proposal must contain', l.rfp.submit); block('Commercial terms', l.rfp.terms); head('How proposals are scored'); table(l.rfp.criteria.map((c) => ({ name: c.label, value: String(c.weight), unit: '%' }))); }
    pdf.getPages().forEach((p, i, all) => pen.draw(p, `${x.reference}, page ${i + 1} of ${all.length}`, M, 30, 8, 'normal', SOFT));
    return Buffer.from(await pdf.save());
}
