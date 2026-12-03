// ---------------------------------------------------------------------------
// Asset labels: signed QR (ISO/IEC 18004) and Code 128 (ISO/IEC 15417) payloads built from the asset tag, its location
// code and the label version, and the printable label artwork (SVG). Pure: no database, no secret (the signature is
// computed by the server and passed in).
//
// QR payload   MEMS1:<org key>:<AST-000101>:<LOC>:<version>:<16-char signature>
// Code 128     <AST-000101>.<LOC>.<version>.<5-char signature>
// The payload is opaque to ordinary phone scanners: nothing about the asset is readable without MEMS, and only the
// in-app scanner (with its own restrictions) accepts it.
// ---------------------------------------------------------------------------

export const LABEL_PREFIX = 'MEMS1';
const TAG = /^AST-\d{6}$/;
/** Location code as printed and encoded: upper-case letters, digits and hyphen, 1–16 characters. */
export const locCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16) || 'NA';
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Base-32 text from bytes (no 0/O/1/I to keep printed codes unambiguous). */
export function base32(bytes: Uint8Array, length: number): string {
    let out = '', acc = 0, bits = 0;
    for (const b of bytes) {
        acc = (acc << 8) | b; bits += 8;
        while (bits >= 5 && out.length < length) { out += B32[(acc >>> (bits - 5)) & 31]; bits -= 5; }
        if (out.length >= length) break;
    }
    return out;
}
export const signedText = (orgKey: string, tag: string, loc: string, version: number) => `${LABEL_PREFIX}|${orgKey}|${tag}|${loc}|${version}`;
export const qrPayload = (orgKey: string, tag: string, loc: string, version: number, sig16: string) => `${LABEL_PREFIX}:${orgKey}:${tag}:${loc}:${version}:${sig16}`;
export const barPayload = (tag: string, loc: string, version: number, sig5: string) => `${tag}.${loc}.${version}.${sig5}`;

export interface Parsed { kind: 'qr' | 'bar'; orgKey: string; tag: string; loc: string; version: number; sig: string }
/** Reads a scanned value. Anything that is not a MEMS asset label returns null. */
export function parseLabel(raw: string): Parsed | null {
    const v = raw.trim();
    if (v.length > 120) return null;
    let m = /^MEMS1:([A-Z2-9]{8}):(AST-\d{6}):([A-Z0-9-]{1,16}):(\d{1,4}):([A-Z2-9]{16})$/.exec(v);
    if (m) return { kind: 'qr', orgKey: m[1], tag: m[2], loc: m[3], version: Number(m[4]), sig: m[5] };
    m = /^(AST-\d{6})\.([A-Z0-9-]{1,16})\.(\d{1,4})\.([A-Z2-9]{5})$/.exec(v);
    if (m) return { kind: 'bar', orgKey: '', tag: m[1], loc: m[2], version: Number(m[3]), sig: m[4] };
    return null;
}
export const isTag = (t: string) => TAG.test(t);

// ----- Code 128 (code set B), ISO/IEC 15417 -----

// Module widths (bar, space, bar, space, bar, space) of symbol values 0–105, then the stop pattern.
export const C128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
    '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
    '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
    '114131', '311141', '411131', '211412', '211214', '211232'];
const STOP = '2331112';
/** Bar and space widths (in modules) of a Code 128 B symbol with its check character; quiet zones not included. */
export function code128(text: string): number[] {
    if (!text.length || text.length > 60) throw new Error('Code 128 text must be 1 to 60 characters.');
    const values = [...text].map((ch) => { const c = ch.charCodeAt(0); if (c < 32 || c > 126) throw new Error('Code 128 B carries printable ASCII only.'); return c - 32; });
    const start = 104;
    let sum = start;
    values.forEach((v, i) => { sum += v * (i + 1); });
    const codes = [start, ...values, sum % 103];
    return [...codes.flatMap((c) => [...C128[c]].map(Number)), ...[...STOP].map(Number)];
}

// ----- Label artwork -----

export type Symbology = 'qr' | 'code128' | 'both';
export interface LabelArt {
    orgName: string; tag: string; name: string; loc: string; locName: string; version: number; issued: string; qr: boolean[][] | null; bar: string | null; symbology: Symbology;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A 70 × 35 mm label (scaled freely): QR on the left, text on the right, Code 128 along the bottom. Units are mm. */
export function labelSvg(a: LabelArt): string {
    const W = 70, H = 35, parts: string[] = [];
    // White background over the whole label (no transparent corners on dark pages or printers), cut guide inside it.
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`, `<rect x="0.15" y="0.15" width="${W - 0.3}" height="${H - 0.3}" rx="2" fill="none" stroke="#000" stroke-width="0.3"/>`);
    const withQr = a.symbology !== 'code128' && a.qr, withBar = a.symbology !== 'qr' && a.bar;
    let textX = 3;
    if (withQr && a.qr) {
        const n = a.qr.length, size = withBar ? 22 : 29, cell = size / (n + 2), x0 = 2, y0 = 2;
        let d = '';
        a.qr.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${(x0 + (x + 1) * cell).toFixed(3)} ${(y0 + (y + 1) * cell).toFixed(3)}h${cell.toFixed(3)}v${cell.toFixed(3)}h-${cell.toFixed(3)}z`; }));
        parts.push(`<path d="${d}" fill="#000" shape-rendering="crispEdges"/>`);
        textX = x0 + size + 2;
    }
    const tw = W - textX - 2;
    const line = (y: number, size: number, text: string, weight = 400, mono = false) => parts.push(`<text x="${textX}" y="${y}" font-family="${mono ? 'monospace' : 'Arial, Helvetica, sans-serif'}" font-size="${size}" font-weight="${weight}" fill="#000">${esc(text)}</text>`);
    const chars = (size: number) => Math.max(8, Math.floor(tw / (size * 0.55)));
    line(5.5, 2.6, cut(a.orgName, chars(2.6)), 700);
    line(10.5, 4.2, a.tag, 700, true);
    line(14.5, 2.6, cut(a.name, chars(2.6)));
    line(18.5, 2.4, cut(`${a.loc} · ${a.locName}`, chars(2.4)));
    line(22, 2.1, `Label v${a.version} · ${a.issued}`);
    if (withBar && a.bar) {
        const widths = code128(a.bar), modules = widths.reduce((s, w) => s + w, 0);
        const left = 3, avail = W - 6, mod = avail / modules, top = 25, h = 7.5;
        let x = left, d = '';
        widths.forEach((w, i) => { if (i % 2 === 0) d += `M${x.toFixed(3)} ${top}h${(w * mod).toFixed(3)}v${h}h-${(w * mod).toFixed(3)}z`; x += w * mod; });
        parts.push(`<path d="${d}" fill="#000" shape-rendering="crispEdges"/>`);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" role="img" aria-label="Asset label ${esc(a.tag)}">${parts.join('')}</svg>`;
}
