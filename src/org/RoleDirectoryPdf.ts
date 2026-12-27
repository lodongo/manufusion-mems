import { className, levelName, SECTIONS, TIES, type Tie } from '../shared/roleProfile';
import type { DirectoryRow } from './RoleDirectoryTypes';

/** Creates the complete directory in the user's browser; role information is never sent to an external service. */
export async function downloadRoleDirectoryPdf(rows: DirectoryRow[], organization: string, scope: string): Promise<void> {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const w = 210, margin = 19, right = w - margin, width = right - margin;
    const ink: [number, number, number] = [26, 52, 43], muted: [number, number, number] = [91, 111, 100], accent: [number, number, number] = [190, 34, 42], pale: [number, number, number] = [239, 246, 241];
    // jsPDF's built-in font is Latin-1; normalize punctuation so it does not display as broken glyphs.
    const text = (s: string) => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2022/g, '-').replace(/[^\x20-\xFF\n]/g, ' ');
    const wrap = (s: string, n = width) => doc.splitTextToSize(text(s), n) as string[];
    let y = 0, current = '';
    const page = (continued = false) => {
        doc.addPage(); doc.setFillColor(...ink); doc.rect(0, 0, w, 14, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255, 255, 255); doc.text('MANUFUSION  /  ROLES & RESPONSIBILITIES', margin, 9);
        if (continued && current) { doc.setFont('helvetica', 'normal'); doc.setTextColor(...muted); doc.text(text(`${current} - continued`).slice(0, 100), margin, 21); y = 28; } else y = 23;
    };
    const space = (amount: number) => { if (y + amount > 275) page(true); };
    const heading = (s: string) => { space(13); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...accent); doc.text(text(s).toUpperCase(), margin, y); y += 6; };
    const paragraph = (s: string, indent = 0) => {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9.3); doc.setTextColor(...ink);
        for (const line of wrap(s, width - indent)) { space(5); doc.text(line, margin + indent, y); y += 4.7; }
        y += 2;
    };
    const bullet = (s: string) => {
        const lines = wrap(s, width - 8); space(Math.min(lines.length * 4.7 + 2, 12));
        doc.setFillColor(...accent); doc.circle(margin + 1.1, y - 1.15, 0.65, 'F');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9.3); doc.setTextColor(...ink);
        for (const line of lines) { space(5); doc.text(line, margin + 5, y); y += 4.7; } y += 1.5;
    };
    // Cover: spacious, simple and easy to read on a phone or in print.
    doc.setFillColor(...ink); doc.rect(0, 0, w, 118, 'F'); doc.setFillColor(...accent); doc.rect(margin, 28, 19, 1.6, 'F');
    doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255); doc.setFontSize(12); doc.text('MANUFUSION', margin, 23);
    doc.setFontSize(27); doc.text('Roles &', margin, 57); doc.text('Responsibilities', margin, 70);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(224, 237, 228);
    doc.text(wrap(organization, width).slice(0, 2), margin, 87);
    doc.setFillColor(...pale); doc.roundedRect(margin, 137, width, 43, 4, 4, 'F');
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...ink); doc.setFontSize(11); doc.text(text(scope), margin + 8, 149);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...muted); doc.text(`${rows.length.toLocaleString()} roles  |  ${new Date().toLocaleDateString()}`, margin + 8, 158);
    doc.text('Organization directory', margin + 8, 168);
    doc.setFontSize(9); doc.text('Includes role objectives, reporting relationships and available responsibilities.', margin, 196, { maxWidth: width });
    doc.text('Organization-specific changes are reflected where provided.', margin, 204, { maxWidth: width });
    for (let i = 0; i < rows.length; i++) {
        const r = rows[i]; current = `${r.code} ${r.name}`; page();
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...accent); doc.text(text(r.code), margin, y); y += 7;
        doc.setFontSize(17); doc.setTextColor(...ink);
        for (const line of wrap(r.name)) { space(8); doc.text(line, margin, y); y += 7; }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...muted);
        for (const line of wrap([r.catName, r.subName, levelName(r.level), className(r.cls)].filter(Boolean).join('  |  '))) { space(5); doc.text(line, margin, y); y += 4.5; } y += 4;
        heading('Role purpose'); paragraph(r.profile?.objective || r.description || 'Not provided.');
        if (r.jobRoles.length) { heading('Linked job roles'); paragraph(r.jobRoles.join(', ')); }
        if (r.profile) {
            for (const k of Object.keys(TIES) as Tie[]) if (r.profile[k].length) { heading(TIES[k]); paragraph(r.profile[k].map((x) => x.name).join(', ')); }
            let any = false;
            for (const [key, label] of Object.entries(SECTIONS)) {
                const items = r.profile.parts[key] ?? []; if (!items.length) continue; any = true; heading(label); for (const item of items) bullet([item.code, item.title, item.detail].filter(Boolean).join(' - ')); y += 1;
            }
            if (r.skillNames) { heading('Core skills'); for (const line of r.skillNames.split('\n')) bullet(line); y += 1; }
            if (!any) { heading('Responsibilities'); paragraph('No responsibilities have been provided.'); }
        } else { heading('Responsibilities'); paragraph('A responsibility profile has not been provided for this role yet.'); }
        if (i % 10 === 9) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
        doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...muted);
        doc.setDrawColor(215, 225, 218); doc.line(margin, 284, right, 284);
        doc.text(text(organization).slice(0, 65), margin, 289); doc.text(`${i} / ${pages}`, right, 289, { align: 'right' });
    }
    doc.save('MEMS_Roles_Responsibilities.pdf');
}
