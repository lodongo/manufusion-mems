import QRCode from 'qrcode';
import { PDFDocument, degrees, rgb, type PDFPage } from 'pdf-lib';
import { Pen, printable, type Style } from './paperFonts';

// Lays out one signed copy on A4. It only draws what it is given: the caller reads the record, checks access and signs.

export interface PaperSection { heading: string; facts?: Array<[string, string]>; text?: string; table?: { head: string[]; body: string[][]; widths?: number[]; right?: number[] } }
export interface PaperApproval { level: string; role: string; name: string; at: string }
export interface Paper {
    kindLabel: string;
    number: string;
    title: string;
    party: string;
    statusLabel: string;
    /** 'final' has its final approval and is in force; every other state is marked across each page. */
    state: 'final' | 'pending' | 'void';
    mark: string;
    approvals: PaperApproval[];
    finalApproval: { name: string; role: string; at: string } | null;
    sections: PaperSection[];
}
export interface Stamp { orgName: string; logo: string; printId: string; printedBy: string; printedAt: string; printedLocal: string; fingerprint: string; signature: string; url: string }

const W = 595.28, H = 841.89, M = 40, TOP = H - M, FLOOR = 62;
const INK = rgb(0.06, 0.09, 0.16), SOFT = rgb(0.32, 0.39, 0.48), LINE = rgb(0.8, 0.84, 0.88), GREEN = rgb(0.02, 0.45, 0.35), RED = rgb(0.75, 0.12, 0.12), HEAD = rgb(0.94, 0.96, 0.98);
export async function paperPdf(p: Paper, st: Stamp): Promise<Buffer> {
    const pdf = await PDFDocument.create();
    const pen = await Pen.create(pdf, JSON.stringify(p) + st.orgName + st.printedBy), font: Style = 'normal', bold: Style = 'bold', mono: Style = 'mono';
    const at = new Date(st.printedAt);
    pdf.setTitle(printable(`${p.kindLabel} ${p.number}`)); pdf.setAuthor(printable(st.orgName)); pdf.setCreator('MEMS'); pdf.setProducer('MEMS'); pdf.setCreationDate(at); pdf.setModificationDate(at);
    pdf.setSubject(`Signed copy ${st.printId}`); pdf.setKeywords([`print-id:${st.printId}`, `content-sha256:${st.fingerprint}`, `ed25519:${st.signature}`]);
    const qr = await pdf.embedPng(await QRCode.toBuffer(st.url, { width: 360, margin: 1, errorCorrectionLevel: 'M' }));
    let logo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
    if (st.logo) try { const raw = Buffer.from(st.logo.slice(st.logo.indexOf(',') + 1), 'base64'); logo = st.logo.startsWith('data:image/png') ? await pdf.embedPng(raw) : await pdf.embedJpg(raw); } catch { logo = null; }

    let page: PDFPage = pdf.addPage([W, H]), y = TOP;
    const text = (s: string, x: number, yy: number, size: number, f: Style = font, color = INK) => pen.draw(page, s, x, yy, size, f, color);
    const next = () => { page = pdf.addPage([W, H]); y = TOP; };
    const room = (need: number) => { if (y - need < FLOOR) next(); };
    const para = (s: string, x: number, width: number, size: number, f: Style = font, color = INK) => { for (const l of pen.wrap(s, size, width, f)) { room(size + 4); y -= size + 3; text(l, x, y, size, f, color); } };

    // ----- Heading: who issued it, what it is, and the code to check it -----
    const QR = 84, left = W - M * 2 - QR - 16;
    page.drawImage(qr, { x: W - M - QR, y: TOP - QR, width: QR, height: QR });
    text('Scan to check this copy', W - M - QR, TOP - QR - 9, 7, font, SOFT);
    let x0 = M;
    if (logo) { const k = Math.min(110 / logo.width, 34 / logo.height); page.drawImage(logo, { x: M, y: TOP - logo.height * k, width: logo.width * k, height: logo.height * k }); x0 = M + logo.width * k + 10; }
    y = TOP + 2;
    para(st.orgName, x0, left - (x0 - M), 11, bold, SOFT);
    y = Math.min(y, logo ? TOP - 36 : y) - 6;
    para(`${p.kindLabel} ${p.number}`, M, left, 17, bold);
    if (p.title) para(p.title, M, left, 10, font, SOFT);
    if (p.party) para(p.party, M, left, 10, bold);
    y -= 4; para(`Status: ${p.statusLabel}`, M, left, 10, bold, p.state === 'final' ? GREEN : RED);
    y = Math.min(y, TOP - QR - 16) - 8;

    const heading = (s: string) => { room(38); y -= 16; text(s, M, y, 11, bold); y -= 5; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: LINE }); y -= 3; };
    const facts = (rows: Array<[string, string]>) => { for (const [k, v] of rows) { const a = pen.wrap(k, 9, 128), b = pen.wrap(v || '-', 9, W - M * 2 - 140), h = Math.max(a.length, b.length) * 12 + 2; room(Math.min(h, 200)); const y0 = y; a.forEach((l, i) => text(l, M, y0 - 11 - i * 12, 9, font, SOFT)); b.forEach((l) => { room(13); y -= 12; text(l, M + 140, y + 1, 9); }); y = Math.min(y, y0 - a.length * 12) - 2; } };
    const table = (t: NonNullable<PaperSection['table']>) => {
        const total = W - M * 2, cols = t.head.length;
        // Column widths follow the content, within limits, unless given.
        const want = t.widths ?? t.head.map((h, c) => Math.min(170, Math.max(pen.width(h, 8) + 12, ...t.body.slice(0, 60).map((r) => Math.min(170, pen.width(r[c] ?? '', 8) + 10)))));
        const sum = want.reduce((a, b) => a + b, 0), wide = want.map((w) => (w / sum) * total);
        const row = (cells: string[], f: Style, isHead: boolean) => {
            const lines = cells.slice(0, cols).map((c, i) => pen.wrap(c ?? '', 8, wide[i] - 8, f).slice(0, 40));
            const h = Math.max(1, ...lines.map((l) => l.length)) * 10 + 6;
            if (y - h < FLOOR) { next(); if (!isHead) row(t.head, bold, true); }
            if (isHead) page.drawRectangle({ x: M, y: y - h, width: total, height: h, color: HEAD });
            let x = M;
            lines.forEach((l, i) => { l.forEach((s, k) => text(s, t.right?.includes(i) ? x + wide[i] - 4 - pen.width(s, 8, f) : x + 4, y - 11 - k * 10, 8, f, isHead ? SOFT : INK)); x += wide[i]; });
            y -= h; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: LINE });
        };
        y -= 3; row(t.head, bold, true); for (const r of t.body) row(r, font, false); y -= 4;
    };
    for (const s of p.sections) {
        if (!s.facts?.length && !s.text && !s.table?.body.length) continue;
        heading(s.heading);
        if (s.facts?.length) facts(s.facts);
        if (s.text) { para(s.text, M, W - M * 2, 9); y -= 4; }
        if (s.table?.body.length) table(s.table);
    }

    // ----- Signature: the final approval, who printed it and the print's own identity -----
    heading('Approval');
    if (p.approvals.length) table({ head: ['Level', 'Job role', 'Approved by', 'Date and time (UTC)'], body: p.approvals.map((a) => [a.level, a.role, a.name || 'Waiting', a.at ? a.at.slice(0, 16).replace('T', ' ') : '-']), widths: [70, 180, 150, 110] });
    const box = 94; room(box + 12); y -= 8;
    page.drawRectangle({ x: M, y: y - box, width: W - M * 2, height: box, borderColor: p.state === 'final' ? GREEN : RED, borderWidth: 1 });
    let by = y - 15;
    const put = (k: string, v: string, f: Style = font) => { text(k, M + 10, by, 8, font, SOFT); pen.wrap(v, 8.5, W - M * 2 - 130, f).slice(0, 2).forEach((l) => { text(l, M + 112, by, 8.5, f); by -= 11; }); by -= 2; };
    text(p.state === 'final' ? 'Signed by MEMS' : `Signed by MEMS as a copy only: ${p.mark}`, M + 10, by, 10, bold, p.state === 'final' ? GREEN : RED); by -= 15;
    put('Final approval', p.finalApproval ? `${p.finalApproval.name}${p.finalApproval.role ? `, ${p.finalApproval.role}` : ''}, ${p.finalApproval.at.slice(0, 16).replace('T', ' ')} UTC` : 'None');
    put('Printed by', st.printedBy);
    put('Printed on', st.printedLocal);
    put('Print ID', st.printId, bold);
    put('Content SHA-256', st.fingerprint, mono);

    const pages = pdf.getPages();
    pages.forEach((pg, i) => {
        if (p.state !== 'final') { const mark = printable(p.mark.toUpperCase()), big = pen.plain.bold, size = Math.min(58, 620 / Math.max(1, big.widthOfTextAtSize(mark, 1))); const len = big.widthOfTextAtSize(mark, size); pg.drawText(mark, { x: W / 2 - (len / 2) * 0.64, y: H / 2 - (len / 2) * 0.77, size, font: big, color: RED, opacity: 0.13, rotate: degrees(50) }); }
        pg.drawLine({ start: { x: M, y: 50 }, end: { x: W - M, y: 50 }, thickness: 0.5, color: LINE });
        pen.draw(pg, `${p.number}  ·  Print ID ${st.printId}  ·  ${st.printedBy}`.slice(0, 110), M, 38, 7.5, font, SOFT);
        pen.draw(pg, `Printed ${st.printedLocal}. Only a copy that passes the QR check is genuine.`, M, 28, 7.5, font, SOFT);
        const n = `Page ${i + 1} of ${pages.length}`; pen.draw(pg, n, W - M - pen.width(n, 7.5), 38, 7.5, font, SOFT);
    });
    return Buffer.from(await pdf.save());
}
