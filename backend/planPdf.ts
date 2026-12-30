import QRCode from 'qrcode';
import { PDFDocument, PDFName, PDFString, degrees, rgb, type PDFPage, type RGB } from 'pdf-lib';
import { Pen, printable, type Style } from './paperFonts';
import type { Stamp } from './paperPdf';

// Draws the whole plan of a project as one book on A4: cover, contents, summary, people and approvals, Gantt charts, phases,
// scopes, milestones with their activities, purchases, risks and the history. It only draws what it is given.

export interface PlanRow { name: string; start: string; end: string; pct: number; /** Nesting under its phase. */ depth: 0 | 1 | 2; phase: number; /** Reached or not, with its day. */ point?: boolean }
export interface PlanBook {
    number: string; name: string; kind: string; place: string; currency: string; status: string; state: 'final' | 'pending' | 'void'; mark: string; version: string; today: string;
    start: string; end: string; days: number; manager: string; sponsor: string; summary: string;
    tiles: Array<[string, string, string]>;
    phases: Array<{ name: string; start: string; end: string; days: number; owner: string; answer: string; money: number; pct: number; planned: number; years: Array<[string, number]>; note: string; marks: Array<{ name: string; scope: string; date: string; money: number; pct: number; state: string }> }>;
    scopes: Array<{ code: string; name: string; kind: string; phases: string; owner: string; money: number; first: number; state: string; off: boolean; signed: string; lines: string[][]; note: string }>;
    marks: Array<{ name: string; phase: number; scope: string; category: string; start: string; end: string; pct: number; money: number; how: string; state: string; work: string[][] }>;
    people: string[][]; approvals: string[][]; labor: string[][]; buys: string[][]; risks: string[][]; entries: string[][]; origin: string[][]; history: string[][]; moreHistory: number;
    chart: PlanRow[]; overview: PlanRow[]; finalApproval: { name: string; role: string; at: string } | null;
}
const A4 = [595.28, 841.89] as const, WIDE = [841.89, 595.28] as const, M = 40, FLOOR = 58, DAY = 86_400_000;
const hex = (s: string): RGB => { const n = parseInt(s.slice(1), 16); return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const INK = hex('#0f172a'), SOFT = hex('#52637a'), LINE = hex('#d5dde6'), PALE = hex('#f1f5f9'), NAVY = hex('#0f2a43'), ACCENT = hex('#0e7c66'), WHITE = rgb(1, 1, 1), RED = hex('#c01f1f'), BLUE = hex('#2563eb');
export const PHASE_FILL = ['#2563eb', '#c2410c', '#7c3aed', '#0e7490', '#be185d', '#4d7c0f', '#b91c1c', '#0f766e', '#a21caf', '#a16207', '#4338ca', '#475569'].map(hex);
const mix = (c: RGB, k: number): RGB => rgb(c.red + (1 - c.red) * k, c.green + (1 - c.green) * k, c.blue + (1 - c.blue) * k);
/** Red to yellow to green, as on the screens. */
export const heat = (pct: number): RGB => { const s = Math.max(0, Math.min(100, pct)), h = (s <= 50 ? s : 50 + ((s - 50) / 50) * 90) / 360, f = (n: number) => { const k = (n + h * 12) % 12; return 0.4 - 0.32 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return rgb(f(0), f(8), f(4)); };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], at = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const dateText = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? `${Number(d.slice(8, 10))} ${MONTH[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');
export const cash = (v: number) => Math.round(v).toLocaleString('en-US');
const share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export async function planPdf(b: PlanBook, st: Stamp): Promise<Buffer> {
    const pdf = await PDFDocument.create(), pen = await Pen.create(pdf, JSON.stringify(b) + st.orgName + st.printedBy), when = new Date(st.printedAt);
    pdf.setTitle(printable(`${b.number} ${b.name}, project plan`)); pdf.setAuthor(printable(st.orgName)); pdf.setCreator('MEMS'); pdf.setProducer('MEMS'); pdf.setCreationDate(when); pdf.setModificationDate(when); pdf.setSubject(`Signed copy ${st.printId}`); pdf.setKeywords([`print-id:${st.printId}`, `content-sha256:${st.fingerprint}`, `ed25519:${st.signature}`]);
    const qr = await pdf.embedPng(await QRCode.toBuffer(st.url, { width: 360, margin: 1, errorCorrectionLevel: 'M' })); let logo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
    if (st.logo) try { const raw = Buffer.from(st.logo.slice(st.logo.indexOf(',') + 1), 'base64'); logo = st.logo.startsWith('data:image/png') ? await pdf.embedPng(raw) : await pdf.embedJpg(raw); } catch { logo = null; }

    let page: PDFPage = pdf.addPage([...A4]), W = A4[0] as number, H = A4[1] as number, y = 0, chapter = ''; const stops: Array<{ title: string; page: PDFPage }> = [], plain = new Set<PDFPage>([page]);
    const text = (s: string, x: number, yy: number, size: number, f: Style = 'normal', c: RGB = INK) => pen.draw(page, s, x, yy, size, f, c), widths = new Map<string, number>();
    const width = (s: string, size: number, f: Style = 'normal') => { const k = `${f}${s}`; let v = widths.get(k); if (v === undefined) { v = pen.width(s, 10, f); widths.set(k, v); } return (v * size) / 10; };
    /** Cut to the room there is, with dots. */
    const fit = (s: string, size: number, w: number, f: Style = 'normal') => { const one = s.replace(/\s+/g, ' '); if (width(one, size, f) <= w) return one; let lo = 0, hi = one.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pen.width(`${one.slice(0, m)}…`, size, f) <= w) lo = m; else hi = m - 1; } return `${one.slice(0, lo).trimEnd()}…`; };
    const right = (s: string, x: number, yy: number, size: number, f: Style = 'normal', c: RGB = INK) => text(s, x - width(s, size, f), yy, size, f, c);
    const box = (x: number, yy: number, w: number, h: number, c: RGB, o = 1) => { if (w > 0 && h > 0) page.drawRectangle({ x, y: yy, width: w, height: h, color: c, opacity: o }); };
    const rule = (yy: number, c = LINE, a = M, z = W - M, t = 0.5) => page.drawLine({ start: { x: a, y: yy }, end: { x: z, y: yy }, thickness: t, color: c });
    const add = (wide = false) => { const [w, h] = wide ? WIDE : A4; page = pdf.addPage([w, h]); W = w; H = h; box(0, H - 26, W, 26, NAVY); text(fit(`${b.number}  ${b.name}`, 8.5, W / 2 - M, 'bold'), M, H - 17, 8.5, 'bold', WHITE); right(fit(chapter, 8.5, W / 2 - M - 8), W - M, H - 17, 8.5, 'normal', WHITE); y = H - 48; };
    const room = (need: number, wide = false) => { if (y - need < FLOOR) { add(wide); return true; } return false; };
    const start = (title: string, intro = '', wide = false) => { chapter = title; add(wide); stops.push({ title, page }); y -= 16; text(title, M, y, 19, 'bold', NAVY); y -= 8; box(M, y, 46, 3, ACCENT); y -= 14; if (intro) para(intro, 9.5, SOFT); y -= 4; };
    const para = (s: string, size = 9, c: RGB = INK, x = M, w = W - M * 2, f: Style = 'normal') => { for (const l of pen.wrap(s, size, w, f)) { room(size + 4); y -= size + 3; text(l, x, y, size, f, c); } };
    const head = (s: string, c: RGB = NAVY) => { room(52); y -= 18; text(s, M, y, 12, 'bold', c); y -= 6; rule(y, LINE, M, W - M, 0.8); y -= 4; };
    const bar = (x: number, yy: number, w: number, h: number, pct: number, c: RGB, mark?: number) => { box(x, yy, w, h, LINE); box(x, yy, (w * Math.max(0, Math.min(100, pct))) / 100, h, c); if (mark !== undefined && mark > 0 && mark < 100) box(x + (w * mark) / 100 - 0.75, yy - 2, 1.5, h + 4, BLUE); };
    const none = (s: string) => { y -= 4; para(s, 9, SOFT); };
    /** A table whose head comes back on each page. `heatAt` colours a percent column. */
    const table = (cols: Array<{ h: string; w: number; r?: boolean; heat?: boolean; bold?: boolean }>, rows: string[][], size = 7.8, wide = false) => {
        const all = W - M * 2, sum = cols.reduce((s, c) => s + c.w, 0), ws = cols.map((c) => (c.w / sum) * all), top = () => { box(M, y - 16, all, 16, NAVY); let x = M; cols.forEach((c, i) => { const t = fit(c.h, 7.5, ws[i] - 8, 'bold'); if (c.r) right(t, x + ws[i] - 4, y - 11, 7.5, 'bold', WHITE); else text(t, x + 4, y - 11, 7.5, 'bold', WHITE); x += ws[i]; }); y -= 16; };
        room(46, wide); y -= 4; top();
        rows.forEach((r, n) => { const cells = cols.map((c, i) => pen.wrap(r[i] ?? '', size, ws[i] - 8, c.bold ? 'bold' : 'normal').slice(0, 8)), h = Math.max(1, ...cells.map((c) => c.length)) * (size + 2.2) + 6; if (room(h, wide)) top(); if (n % 2) box(M, y - h, all, h, PALE); let x = M;
            cells.forEach((l, i) => { const c = cols[i]; l.forEach((s, k) => { const yy = y - size - 2.5 - k * (size + 2.2), ink = c.heat && /^[\d.]+%$/.test(s) ? heat(parseFloat(s)) : INK, f: Style = c.bold || c.heat ? 'bold' : 'normal'; if (c.r) right(s, x + ws[i] - 4, yy, size, f, ink); else text(s, x + 4, yy, size, f, ink); }); x += ws[i]; }); y -= h; rule(y, LINE, M, W - M, 0.3); });
        y -= 6;
    };
    const facts = (l: Array<[string, string]>, cols = 2) => { const w = (W - M * 2) / cols; for (let i = 0; i < l.length; i += cols) { const part = l.slice(i, i + cols).map(([k, v]) => ({ k, v: pen.wrap(v || '-', 9, w - 12, 'bold').slice(0, 3) })), h = 14 + Math.max(...part.map((p) => p.v.length)) * 11.5; room(h); part.forEach((p, n) => { const x = M + n * w; text(p.k, x, y - 9, 7.5, 'normal', SOFT); p.v.forEach((s, k) => text(s, x, y - 20 - k * 11.5, 9, 'bold')); }); y -= h + 5; } };

    // ----- Cover -----
    box(0, H - 330, W, 330, NAVY); box(0, H - 336, W, 6, ACCENT);
    if (logo) { const k = Math.min(150 / logo.width, 46 / logo.height); box(M - 6, H - 40 - logo.height * k - 6, logo.width * k + 12, logo.height * k + 12, WHITE); page.drawImage(logo, { x: M, y: H - 40 - logo.height * k, width: logo.width * k, height: logo.height * k }); }
    right(fit(st.orgName, 11, 260, 'bold'), W - M, H - 52, 11, 'bold', WHITE); text('PROJECT PLAN', M, H - 158, 11, 'bold', mix(ACCENT, 0.55)); { let yy = H - 158; for (const l of pen.wrap(b.name, 30, W - M * 2, 'bold').slice(0, 3)) { yy -= 36; text(l, M, yy, 30, 'bold', WHITE); } }
    text(fit([b.number, b.version, b.kind].filter(Boolean).join('   |   '), 10.5, W - M * 2), M, H - 306, 10.5, 'normal', mix(NAVY, 0.8));
    y = H - 366; { const c = b.state === 'final' ? ACCENT : RED, t = b.state === 'final' ? b.status : `${b.status}: ${b.mark}`; const w = Math.min(W - M * 2, width(t, 10, 'bold') + 22); box(M, y - 18, w, 22, mix(c, 0.86)); text(fit(t, 10, w - 20, 'bold'), M + 11, y - 11, 10, 'bold', c); y -= 38; }
    facts([['Project manager', b.manager], ['Sponsor', b.sponsor], ['Start', dateText(b.start)], ['Finish', `${dateText(b.end)}${b.days ? ` (${b.days} days)` : ''}`], ['Department', b.place], ['Currency', b.currency]]);
    y -= 4; if (b.summary) { text('What the project is for', M, y - 10, 7.5, 'normal', SOFT); y -= 13; for (const l of pen.wrap(b.summary, 9.5, W - M * 2 - 130).slice(0, 7)) { y -= 12.5; text(l, M, y, 9.5); } }
    page.drawImage(qr, { x: W - M - 96, y: 74, width: 96, height: 96 }); right('Scan to check this copy', W - M, 64, 7.5, 'normal', SOFT); text(`Printed ${st.printedLocal}`, M, 88, 8, 'normal', SOFT); text(`By ${st.printedBy}`, M, 76, 8, 'normal', SOFT); text(`Print ID ${st.printId}`, M, 64, 8, 'bold', SOFT);

    // ----- Contents, filled in at the end -----
    chapter = 'Contents'; add(); const contents = page;

    // ----- At a glance -----
    start('At a glance');
    { const n = 3, g = 10, w = (W - M * 2 - g * (n - 1)) / n; b.tiles.forEach(([k, v, s], i) => { const c = i % n; if (!c) room(66); const x = M + c * (w + g); box(x, y - 58, w, 58, PALE); box(x, y - 58, 3, 58, ACCENT); text(fit(k, 8, w - 18), x + 11, y - 14, 8, 'normal', SOFT); text(fit(v, 15, w - 18, 'bold'), x + 11, y - 33, 15, 'bold', NAVY); text(fit(s, 7.8, w - 18), x + 11, y - 48, 7.8, 'normal', SOFT); if (c === n - 1 || i === b.tiles.length - 1) y -= 68; }); }
    const total = b.phases.reduce((s, f) => s + f.money, 0);
    if (b.phases.length) { head('Money and progress by phase'); b.phases.forEach((f, i) => { room(36); const c = PHASE_FILL[i % 12]; box(M, y - 12, 9, 9, c); text(fit(f.name, 9.5, 250, 'bold'), M + 15, y - 11, 9.5, 'bold'); right(`${b.currency} ${cash(f.money)} (${share(f.money, total)}%)`, W - M, y - 11, 9); const w = (W - M * 2 - 20) / 2; bar(M, y - 24, w, 6, share(f.money, total), c); bar(M + w + 20, y - 24, w - 54, 6, f.pct, heat(f.planned > 0 ? Math.max(0, 100 - Math.max(0, f.planned - f.pct) * 2.5) : f.pct || 100), f.planned); right(`${f.pct}% done`, W - M, y - 24, 7.5, 'bold'); y -= 36; }); para('Left: share of the money. Right: work done, with what was planned by today in blue.', 7.5, SOFT); }
    { const l = b.scopes.filter((s) => !s.off).sort((a, z) => z.money - a.money), all = l.reduce((s, x) => s + x.money, 0); if (l.length) { head('Money by scope'); l.slice(0, 14).forEach((s) => { room(18); text(fit(`${s.code.split('_').pop()} ${s.name}`, 8.5, 170), M, y - 10, 8.5); bar(M + 180, y - 10, 190, 7, share(s.money, all), ACCENT); right(`${cash(s.money)} (${share(s.money, all)}%)`, W - M, y - 10, 8.5, 'bold'); y -= 17; }); if (l.length > 14) para(`And ${l.length - 14} more scopes, all in Scopes and costs.`, 8, SOFT); } }

    // ----- People and approvals -----
    start('People and approvals', 'Who is part of the project, and who agreed to what.');
    head('Team'); table([{ h: 'Name', w: 130, bold: true }, { h: 'Part in the project', w: 210 }, { h: 'Accepted', w: 90 }], b.people);
    head('Approvals'); if (b.approvals.length) table([{ h: 'What', w: 150, bold: true }, { h: 'Level or role', w: 140 }, { h: 'Name', w: 105 }, { h: 'Decision', w: 60 }, { h: 'Date (UTC)', w: 78 }], b.approvals); else none('No approval is recorded yet.');
    if (b.labor.length) { head('Planned labor'); table([{ h: 'Labor line', w: 150, bold: true }, { h: 'Specialization', w: 130 }, { h: 'People', w: 45, r: true }, { h: 'Hosted', w: 45, r: true }, { h: 'From', w: 70 }, { h: 'To', w: 70 }, { h: 'Contractor', w: 90 }], b.labor); }
    head('From the idea to this plan'); if (b.origin.length) table([{ h: 'Date (UTC)', w: 80 }, { h: 'Step', w: 240, bold: true }, { h: 'Person', w: 120 }], b.origin); else none('The project was not opened from an idea.');

    // ----- Gantt charts -----
    const gantt = (rows: PlanRow[], tall: number) => {
        const known = rows.filter((r) => r.start && r.end); if (!known.length) return none('No dates yet.'); const lo = Math.min(...known.map((r) => at(r.start))), hi = Math.max(...known.map((r) => at(r.end))) + DAY, side = 300, x0 = M + side, span = Math.max(1, (hi - lo) / DAY), k = (W - M - x0) / span, X = (d: string, end = false) => x0 + ((at(d) - lo) / DAY + (end ? 1 : 0)) * k, stepM = k * 30 < 11 ? 6 : k * 30 < 24 ? 3 : 1;
        let left = rows.length; const axis = () => { box(M, y - 18, W - M * 2, 18, NAVY); text('Work', M + 5, y - 12, 7.5, 'bold', WHITE); const m = new Date(lo); m.setUTCDate(1); m.setUTCMonth(m.getUTCMonth() + 1); const low = y - 18 - Math.min(left, Math.floor((y - 18 - FLOOR) / tall)) * tall; while (m.getTime() < hi) { if (m.getUTCMonth() % stepM === 0) { const x = x0 + ((m.getTime() - lo) / DAY) * k; page.drawLine({ start: { x, y: y - 18 }, end: { x, y: low }, thickness: 0.3, color: LINE }); const t = `${MONTH[m.getUTCMonth()]}${m.getUTCMonth() === 0 || stepM > 1 ? ` ${String(m.getUTCFullYear()).slice(2)}` : ''}`; if (x + width(t, 7) < W - M) text(t, x + 2, y - 12, 7, 'bold', WHITE); } m.setUTCMonth(m.getUTCMonth() + 1); } const now = at(b.today); if (now >= lo && now < hi) { const x = x0 + ((now - lo) / DAY) * k; page.drawLine({ start: { x, y: y - 18 }, end: { x, y: low }, thickness: 1, color: RED, dashArray: [3, 2] }); } y -= 18; };
        axis();
        for (const r of rows) {
            if (y - tall < FLOOR) { add(true); axis(); } const c = PHASE_FILL[r.phase % 12], size = r.depth ? 7.3 : 8.4, f: Style = r.depth === 2 ? 'normal' : 'bold'; if (r.depth === 0) box(M, y - tall, side, tall, mix(c, 0.85)); if (r.depth === 0) box(M, y - tall, 3, tall, c);
            text(fit(r.name, size, side - 58 - r.depth * 9, f), M + 7 + r.depth * 9, y - tall / 2 - size / 2 + 1.5, size, f); if (r.start && r.end) { right(`${Math.round((at(r.end) - at(r.start)) / DAY) + 1} d`, x0 - 5, y - tall / 2 - 2, 6.8, 'normal', SOFT); const x = X(r.start), w = Math.max(1.6, X(r.end, true) - x), h = r.depth === 0 ? tall * 0.34 : tall * (r.depth === 1 ? 0.56 : 0.42), yy = y - tall / 2 - h / 2;
                if (r.point) page.drawRectangle({ x: x + w / 2, y: y - tall / 2 - 4, width: 5.6, height: 5.6, color: r.pct >= 100 ? ACCENT : c, rotate: degrees(45) }); else { box(x, yy, w, h, mix(c, r.depth === 0 ? 0.1 : 0.55)); box(x, yy, (w * Math.min(100, r.pct)) / 100, h, r.depth === 0 ? NAVY : c); } } else right('No dates', x0 - 5, y - tall / 2 - 2, 6.8, 'normal', SOFT);
            left--; y -= tall; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.25, color: LINE });
        }
        y -= 14; if (y > FLOOR + 6) { text('Dark part of a bar: done. Diamond: milestone without its own duration. Red line: day of printing.', M, y, 7.2, 'normal', SOFT); }
    };
    start('Gantt chart: phases and groups of milestones', '', true); gantt(b.overview, 17);
    start('Gantt chart: every milestone and activity', '', true); gantt(b.chart, 13);

    // ----- Phases -----
    start('Phases');
    b.phases.forEach((f, i) => { const c = PHASE_FILL[i % 12]; room(150); y -= 6; box(M, y - 24, W - M * 2, 24, c); text(fit(`${i + 1}. ${f.name}`, 12, 330, 'bold'), M + 9, y - 16, 12, 'bold', WHITE); right(`${f.pct}% done`, W - M - 9, y - 16, 10, 'bold', WHITE); y -= 32;
        facts([['Dates', f.start && f.end ? `${dateText(f.start)} to ${dateText(f.end)} (${f.days} days)` : 'No dates yet'], ['Money', `${b.currency} ${cash(f.money)} (${share(f.money, total)}% of the plan)`], ['Responsible', f.owner || 'Nobody yet'], ['Accepted', f.answer], ...(f.years.length ? [['Money by budget year', f.years.map(([k, v]) => `${k}: ${cash(v)}`).join(', ')] as [string, string]] : []), ...(f.note ? [['Notes', f.note] as [string, string]] : [])]);
        if (f.marks.length) table([{ h: 'Milestone or check', w: 190, bold: true }, { h: 'Scope', w: 105 }, { h: 'Date', w: 62 }, { h: `Money (${b.currency})`, w: 70, r: true }, { h: 'Done', w: 38, r: true, heat: true }, { h: 'Status', w: 74 }], f.marks.map((m) => [m.name, m.scope, dateText(m.date), m.money ? cash(m.money) : '', `${m.pct}%`, m.state])); });

    // ----- Scopes -----
    start('Scopes and costs', 'What the project buys and builds, line by line. Costs include their taxes where the plan has them.');
    for (const s of b.scopes) { room(130); y -= 4; box(M, y - 22, W - M * 2, 22, s.off ? mix(SOFT, 0.75) : mix(ACCENT, 0.86)); text(fit(`${s.code}  ${s.name}`, 10.5, 330, 'bold'), M + 8, y - 15, 10.5, 'bold', NAVY); right(s.off ? 'Disabled' : `${b.currency} ${cash(s.money)}`, W - M - 8, y - 15, 10.5, 'bold', NAVY); y -= 28;
        facts([['Kind', s.kind], ['Phases', s.phases], ['Responsible', s.owner || 'Nobody yet'], ['Status', s.state], ['First approved cost', s.first ? `${b.currency} ${cash(s.first)}${Math.abs(s.first - s.money) > 0.5 ? ` (now ${s.money > s.first ? '+' : ''}${share(s.money - s.first, s.first)}%)` : ''}` : 'Not approved yet'], ['Confirmed by', s.signed || 'Not confirmed yet'], ...(s.note ? [['Notes', s.note] as [string, string]] : [])]);
        if (s.lines.length) table([{ h: 'Line', w: 170, bold: true }, { h: 'Kind', w: 50 }, { h: 'Category', w: 120 }, { h: 'Quantity', w: 65, r: true }, { h: `Cost (${b.currency})`, w: 75, r: true }, { h: 'Of scope', w: 45, r: true }], s.lines); }
    if (!b.scopes.length) none('No scope yet.');

    // ----- Milestones with their activities -----
    start('Milestones and activities', 'In the order of the work. Each activity with its days, dates, person, and the way it closes.');
    let last = -1; for (const m of b.marks) {
        if (m.phase !== last) { last = m.phase; const f = b.phases[m.phase]; room(110); y -= 10; box(M, y - 20, W - M * 2, 20, PHASE_FILL[m.phase % 12]); text(fit(f?.name ?? '', 11, W - M * 2 - 20, 'bold'), M + 8, y - 14, 11, 'bold', WHITE); y -= 24; }
        room(m.work.length ? 74 : 36); y -= 15; text(fit(m.name, 10, 330, 'bold'), M, y, 10, 'bold', NAVY); right([m.money ? `${b.currency} ${cash(m.money)}` : '', `${m.pct}%`].filter(Boolean).join('   '), W - M, y, 9, 'bold', heat(m.pct)); y -= 11; text(fit([m.scope, m.category, m.start && m.end ? `${dateText(m.start)} to ${dateText(m.end)}` : '', m.how, m.state].filter(Boolean).join('  |  '), 7.8, W - M * 2), M, y, 7.8, 'normal', SOFT); y -= 2;
        if (m.work.length) table([{ h: 'No.', w: 42 }, { h: 'Activity', w: 160, bold: true }, { h: 'Days', w: 32, r: true }, { h: 'From', w: 64 }, { h: 'To', w: 64 }, { h: 'Overlap', w: 52 }, { h: 'Person', w: 68 }, { h: 'Closes from', w: 88 }, { h: 'Done', w: 38, r: true, heat: true }], m.work, 7.2); else rule(y - 3);
    }
    if (!b.marks.length) none('No milestone yet.');

    // ----- Purchases, risks, entries, history -----
    start('Purchases'); if (b.buys.length) table([{ h: 'Number', w: 85, bold: true }, { h: 'What', w: 150 }, { h: 'Supplier', w: 90 }, { h: `Value (${b.currency})`, w: 70, r: true }, { h: 'Step', w: 90 }, { h: 'Waits for', w: 80 }], b.buys); else none('Nothing is requested yet.');
    start('Risks'); if (b.risks.length) table([{ h: 'No.', w: 60 }, { h: 'Risk', w: 190, bold: true }, { h: 'Chance x effect', w: 60, r: true }, { h: 'Response', w: 150 }, { h: 'Owner', w: 80 }, { h: 'Status', w: 50 }], b.risks); else none('No risk is in the register.');
    if (b.entries.length) { start('Site log and documents'); table([{ h: 'Day', w: 58 }, { h: 'Work or document', w: 230, bold: true }, { h: 'Entered by', w: 90 }, { h: 'Confirmed by', w: 90 }, { h: 'Status', w: 56 }], b.entries); }
    start('History', `Every recorded change of the project and its plan, newest first. Times are UTC.${b.moreHistory ? ` ${b.moreHistory} older ones are kept in MEMS.` : ''}`); if (b.history.length) table([{ h: 'Date and time', w: 80 }, { h: 'What happened', w: 140, bold: true }, { h: 'Person', w: 95 }, { h: 'Note', w: 200 }], b.history, 7.3); else none('No history yet.');

    // ----- Signature -----
    start('Signature'); const c = b.state === 'final' ? ACCENT : RED; box(M, y - 132, W - M * 2, 132, mix(c, 0.93)); box(M, y - 132, 4, 132, c); text(b.state === 'final' ? 'Signed by MEMS' : `Signed by MEMS as a copy only: ${b.mark}`, M + 16, y - 20, 12, 'bold', c);
    { let yy = y - 38; for (const [k, v] of [['Final approval', b.finalApproval ? `${[b.finalApproval.name, b.finalApproval.role].filter(Boolean).join(', ')}, ${b.finalApproval.at.slice(0, 16).replace('T', ' ')} UTC` : 'None'], ['Printed by', st.printedBy], ['Printed on', st.printedLocal], ['Print ID', st.printId]]) { text(k, M + 16, yy, 8.5, 'normal', SOFT); text(fit(v, 9, W - M * 2 - 140, 'bold'), M + 118, yy, 9, 'bold'); yy -= 16; } text('Content SHA-256', M + 16, yy, 8.5, 'normal', SOFT); pen.wrap(st.fingerprint, 7.5, W - M * 2 - 140, 'mono').slice(0, 2).forEach((l, i) => text(l, M + 118, yy - i * 10, 7.5, 'mono')); }

    // ----- Contents and footers -----
    const pages = pdf.getPages(), num = new Map(pages.map((p, i) => [p, i + 1])); page = contents; W = A4[0]; H = A4[1]; y = H - 64; text('Contents', M, y, 19, 'bold', NAVY); y -= 8; box(M, y, 46, 3, ACCENT); y -= 18; const links: ReturnType<typeof pdf.context.register>[] = [];
    stops.forEach((s, i) => { y -= 24; const n = String(num.get(s.page)); text(`${i + 1}`, M, y, 10.5, 'bold', ACCENT); text(s.title, M + 24, y, 10.5); const a = M + 24 + width(s.title, 10.5) + 6, z = W - M - width(n, 10.5, 'bold') - 6; if (z > a) page.drawLine({ start: { x: a, y: y + 1 }, end: { x: z, y: y + 1 }, thickness: 0.6, color: LINE, dashArray: [1, 3] }); right(n, W - M, y, 10.5, 'bold'); links.push(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [M, y - 6, W - M, y + 14], Border: [0, 0, 0], Dest: [s.page.ref, PDFName.of('Fit')], Contents: PDFString.of(printable(s.title).replace(/[^ -~]/g, '')) }))); }); contents.node.set(PDFName.of('Annots'), pdf.context.obj(links));
    pages.forEach((p, i) => { const w = p.getWidth(), h = p.getHeight(); if (b.state !== 'final') { const mark = printable(b.mark.toUpperCase()), big = pen.plain.bold, size = Math.min(60, 560 / Math.max(1, big.widthOfTextAtSize(mark, 1))), len = big.widthOfTextAtSize(mark, size); p.drawText(mark, { x: w / 2 - (len / 2) * 0.64, y: h / 2 - (len / 2) * 0.77, size, font: big, color: RED, opacity: 0.08, rotate: degrees(50) }); }
        if (plain.has(p)) return; p.drawLine({ start: { x: M, y: 44 }, end: { x: w - M, y: 44 }, thickness: 0.5, color: LINE }); pen.draw(p, `${b.number}  |  ${b.version}  |  Print ID ${st.printId}  |  ${st.printedBy}`.slice(0, 120), M, 33, 7.2, 'normal', SOFT); const n = `Page ${i + 1} of ${pages.length}`; pen.draw(p, n, w - M - pen.width(n, 7.2, 'bold'), 33, 7.2, 'bold', SOFT); });
    return Buffer.from(await pdf.save());
}
