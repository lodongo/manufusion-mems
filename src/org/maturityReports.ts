import { percentOf } from '../shared/maturity';
import { downloadBlob } from '../lib/xlsx';
import { metricOf, metricText } from '../shared/maturityAssess';
import { summaryOn, trendOf, type Cell } from '../shared/maturityInsight';
import { day, post, type Dashboard, type Row } from './maturityUi';

// Reports of Organization Maturity as PDF. Built on the phone from what this person may see; photos come from the server.

const safe = (v: unknown) => String(v ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/→/g, 'to').replace(/[^\u0009\u000A -ÿ]/g, '?');
const five = (n: unknown) => (typeof n === 'number' ? `${n.toFixed(2)} (${Math.round(percentOf(n))}%)` : 'None');
type RGB = [number, number, number];
const GREEN: RGB = [34, 139, 74], RED: RGB = [200, 52, 44], AMBER: RGB = [196, 128, 10], BLUE: RGB = [32, 104, 208], INK: RGB = [24, 34, 48], SOFT: RGB = [96, 108, 124];
const colorOf = (score: number | null, target: number | null, before: number | null): RGB => (score === null ? SOFT : target !== null && score < target - 0.005 ? RED : before !== null && score < before - 0.005 ? AMBER : GREEN);

async function sheet(title: string, sub: string) {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]), doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true }), W = 210, M = 14; let y = 18;
    doc.setFillColor(...INK); doc.rect(0, 0, W, 30, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(doc.splitTextToSize(safe(title), W - 2 * M)[0], M, 14); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(safe(sub), M, 22); y = 38; doc.setTextColor(...INK);
    const room = (n: number) => { if (y + n > 282) { doc.addPage(); y = 16; } };
    return {
        doc, room, get y() { return y; }, set y(v: number) { y = v; },
        head(text: string) { room(16); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(safe(text), M, y); y += 6; doc.setFont('helvetica', 'normal'); doc.setFontSize(9); },
        text(text: string, color: RGB = INK) { doc.setFontSize(9); doc.setTextColor(...color); for (const l of doc.splitTextToSize(safe(text), W - 2 * M) as string[]) { room(5); doc.text(l, M, y); y += 4.4; } },
        /** One bar on the scale of 5, with the target as a line. */
        bar(label: string, score: number | null, target: number | null, before: number | null, note = '') { room(9); doc.setFontSize(9); doc.setTextColor(...INK); doc.text((doc.splitTextToSize(safe(label), 72) as string[])[0], M, y + 3.4); doc.setFillColor(228, 232, 238); doc.roundedRect(90, y, 70, 4.4, 1, 1, 'F'); if (score !== null) { doc.setFillColor(...colorOf(score, target, before)); doc.roundedRect(90, y, Math.max(1, score * 14), 4.4, 1, 1, 'F'); } if (target !== null) { doc.setDrawColor(...BLUE); doc.setLineWidth(0.8); doc.line(90 + target * 14, y - 1, 90 + target * 14, y + 5.4); } doc.text(safe(five(score)), 164, y + 3.4); if (note) { doc.setTextColor(...SOFT); doc.setFontSize(7); doc.text(safe(note), 188, y + 3.4); } y += 8; },
        table(head: string[], body: unknown[][]) { autoTable(doc, { startY: y, head: [head.map(safe)], body: body.map((r) => r.map(safe)), styles: { fontSize: 8, cellPadding: 1.6, overflow: 'linebreak' }, headStyles: { fillColor: INK, textColor: 255 }, margin: { left: M, right: M } }); y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7; },
        save(name: string) { const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...SOFT); doc.text(`MEMS, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, M, 291); doc.text(`${i} of ${n}`, W - M, 291, { align: 'right' }); } downloadBlob(doc.output('blob'), `${safe(name).replace(/[^\w.-]+/g, '-').toLowerCase()}.pdf`); },
    };
}

/** One assessment: scores, reasons, proof with photos, and what is planned. */
export async function assessmentPdf(d: { run: Row; program: Row; results: Row[]; names: Record<string, string>; score: Row; selfScore: Row }) {
    const { run, program } = d, r = await sheet(`${run.programName}, ${run.sectionName}`, `${run.siteName}, due ${day(run.scheduledDate)}, ${String(run.status).replace('_', ' ')}`), level = (x?: Row) => (['assessed', 'na'].includes(x?.status) ? x! : x?.copied ? {} : x?.self ?? {}) as Row, target = Number(run.target) || null, before = typeof run.startScore === 'number' ? run.startScore : null, final = d.score.completed ? d.score : d.selfScore, by = new Map(d.results.map((x) => [x.criterionCode, x]));
    r.head('Result'); r.bar('Overall', final.score, target, before); r.text(`Start ${five(before)}. Target ${five(target)}. ${final.completed} of ${final.total} criteria answered (${Math.round((final.completed / Math.max(1, final.total)) * 100)}%).`, SOFT); r.y += 3;
    r.head('Themes'); for (const t of (final.themes as Row[]).filter((x) => x.total)) r.bar(t.name, t.score, target, null, `${t.completed}/${t.total}`); r.y += 3;
    const photos = new Map<string, Row>(), ids = d.results.flatMap((x) => (x.attachments ?? []).map((a: Row) => a.id)).slice(0, 60); for (let i = 0; i < ids.length; i += 20) for (const p of (await post<{ photos: Row[] }>('photos', { ids: ids.slice(i, i + 20) }).catch(() => ({ photos: [] }))).photos) photos.set(p.id, p);
    r.head('Criteria'); for (const c of program.criteria as Row[]) {
        const x = by.get(c.code), l = level(x), was = run.starts?.[c.code] ?? null; r.room(18); r.doc.setFont('helvetica', 'bold'); r.text(c.title); r.doc.setFont('helvetica', 'normal');
        r.text(l.status === 'projected' ? `Projection of level ${l.score}, without valid proof. It does not count.` : l.status === 'na' ? `Does not apply: ${l.naReason ?? ''}` : l.score ? `Level ${l.score}${was ? ` (last time ${was})` : ''}. ${c.levels[l.score - 1]?.description ?? ''}` : 'Not answered', l.status === 'projected' ? AMBER : l.score && was ? (l.score > was ? GREEN : l.score < was ? RED : INK) : INK);
        if (x && x.status && !x.copied && x.self?.score && x.self.score !== x.score) r.text(`Program owner: level ${x.self.score}. Assessor's reason: ${x.reason ?? ''}`, SOFT); else if (l.reason) r.text(`Reason: ${l.reason}`, SOFT);
        const m = metricOf(x?.metric?.key); if (m) r.text(`Measured by MEMS: ${m.name}, ${metricText(m, x!.metric.value)}${x!.metric.level ? `, level ${x!.metric.level}` : ''}`, BLUE);
        if (x?.plan?.level) r.text(`Planned: level ${x.plan.level}`, AMBER); for (const n of x?.notes ?? []) r.text(`Note, ${d.names[n.by] ?? ''}: ${n.text}`, SOFT); for (const [k, v] of Object.entries((x?.marks ?? {}) as Record<string, Row>)) r.text(`Proof ${(x!.attachments ?? []).find((a: Row) => `f:${a.id}` === k)?.name ?? k.slice(2)}: ${v.verdict === 'valid' ? 'valid' : 'to be removed'}. ${v.comment}`, v.verdict === 'valid' ? GREEN : RED);
        const mine = (x?.attachments ?? []).map((a: Row) => photos.get(a.id)).filter(Boolean).slice(0, 4) as Row[]; if (mine.length) { r.room(38); mine.forEach((p, i) => { try { const q = r.doc.getImageProperties(`data:${p.mime};base64,${p.content}`), k = Math.min(42 / q.width, 32 / q.height); r.doc.addImage(`data:${p.mime};base64,${p.content}`, p.mime === 'image/png' ? 'PNG' : 'JPEG', 14 + i * 46, r.y, q.width * k, q.height * k); } catch { /* A damaged photo is left out. */ } }); r.y += 35; } r.y += 3;
    }
    r.save(`maturity ${run.programName} ${run.sectionName} ${run.scheduledDate}`);
}

/** A level of the organization: where it stands, how it moved, what is strongest and weakest, and what is being done. */
export async function managementPdf(data: Dashboard, place: string, programs: string, cells: Cell[], units: Array<{ name: string; cells: Cell[] }>, start: string) {
    const r = await sheet(`Maturity of ${place}`, `${programs}, ${day(data.today)}`), t = data.today, now = summaryOn(cells, t, start), points = trendOf(cells, 'quarter', t, start, 8), before = points.at(-2)?.score ?? null, name = (c: string) => data.programs.find((p) => p.code === c)?.name ?? c, codes = [...new Set(cells.map((c) => c.code))];
    r.head('Now'); r.bar('Overall', now.score, now.target, before); r.text(`${now.assessed} of ${now.total} areas assessed (${Math.round((now.assessed / Math.max(1, now.total)) * 100)}%). ${now.onTarget} reached their target. Next target ${five(now.next)}, goal ${five(now.goal)}.`, SOFT); r.y += 3;
    if (points.length) { r.head('Trend by quarter'); r.table(['Quarter', 'Score', 'Target', 'Assessed', 'Closed'], points.map((p) => [p.label, five(p.score), five(p.target), `${p.assessed} of ${p.total}`, p.done])); }
    r.head('Programs'); for (const c of codes) { const l = cells.filter((x) => x.code === c), s = summaryOn(l, t, start), w = trendOf(l, 'quarter', t, start, 3).at(-2)?.score ?? null; r.bar(name(c), s.score, s.target, w, `${s.assessed}/${s.total}`); } r.y += 3;
    if (units.length > 1) { r.head('Places'); for (const u of units) { const s = summaryOn(u.cells, t, start); r.bar(u.name, s.score, s.target, null, `${s.assessed}/${s.total}`); } r.y += 3; }
    const ranked = cells.filter((c) => c.history.length).map((c) => ({ c, s: c.history.at(-1)! })).sort((a, b) => a.s.score - b.s.score), line = ({ c, s }: (typeof ranked)[number]) => [name(c.code), c.name, c.siteName, five(s.score), five(s.target), day(s.day)];
    if (ranked.length) { r.head('Weakest areas'); r.table(['Program', 'Cost center', 'Site', 'Score', 'Target', 'Closed'], ranked.slice(0, 8).map(line)); r.head('Strongest areas'); r.table(['Program', 'Cost center', 'Site', 'Score', 'Target', 'Closed'], [...ranked].reverse().slice(0, 8).map(line)); }
    const keys = new Set(cells.map((c) => c.sectionId + c.code)), acts = data.actions.filter((a) => keys.has(a.sectionId + a.programCode)), open = acts.filter((a) => a.status !== 'closed').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    r.head('Improvement actions'); r.text(`${acts.length - open.length} of ${acts.length} closed. ${open.filter((a) => a.dueDate < t).length} overdue.`, SOFT); r.y += 2; if (open.length) r.table(['Action', 'Person', 'Cost center', 'Due'], open.slice(0, 25).map((a) => [a.title, data.names[a.owner] ?? '', a.sectionName, day(a.dueDate) + (a.dueDate < t ? ', overdue' : '')]));
    r.save(`maturity ${place} ${t}`);
}

/** Codes for the wall, two on each page, with the name in large letters. */
export async function codesPdf(list: Array<{ id: string; name: string; code: string; siteName: string }>, link: (id: string) => string) {
    const [{ jsPDF }, { default: QR }] = await Promise.all([import('jspdf'), import('qrcode')]), doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    for (const [i, x] of list.entries()) {
        if (i && i % 2 === 0) doc.addPage(); const top = i % 2 ? 148.5 : 0; if (i % 2) { doc.setDrawColor(200); doc.setLineDashPattern([2, 2], 0); doc.line(8, 148.5, 202, 148.5); doc.setLineDashPattern([], 0); }
        doc.addImage(await QR.toDataURL(link(x.id), { errorCorrectionLevel: 'Q', margin: 1, width: 800 }), 'PNG', 14, top + 34, 82, 82); doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(24); const lines = (doc.splitTextToSize(safe(x.name), 90) as string[]).slice(0, 3); doc.text(lines, 106, top + 48);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(12); doc.setTextColor(...SOFT); doc.text(safe([x.code, x.siteName].filter(Boolean).join(', ')), 106, top + 50 + lines.length * 10, { maxWidth: 90 }); doc.setFontSize(13); doc.setTextColor(...INK); doc.text(doc.splitTextToSize('Point the camera of your phone at the code to open the assessments of this area.', 90) as string[], 106, top + 66 + lines.length * 10);
    }
    downloadBlob(doc.output('blob'), 'QR codes of cost centers.pdf');
}
