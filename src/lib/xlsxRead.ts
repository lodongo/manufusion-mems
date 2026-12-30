// Reads the text of the first sheet of an .xlsx file in the browser. Values only: formulas, links and macros are never run.

const MAX = 20_000_000;
async function inflate(raw: Uint8Array): Promise<Uint8Array> {
    const out = new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).body!.getReader(), parts: Uint8Array[] = []; let size = 0;
    for (;;) { const { done, value } = await out.read(); if (done) break; size += value.length; if (size > MAX) { void out.cancel(); throw new Error('This file is too large.'); } parts.push(value); }
    const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all;
}
async function entries(buf: ArrayBuffer, wanted: (name: string) => boolean): Promise<Map<string, string>> {
    const v = new DataView(buf), out = new Map<string, string>(), bad = () => new Error('This is not a valid Excel file. Save it as .xlsx.'); let end = buf.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--; if (end < 0) throw bad();
    let at = v.getUint32(end + 16, true); const count = v.getUint16(end + 10, true);
    for (let i = 0; i < count; i++) {
        if (at + 46 > buf.byteLength || v.getUint32(at, true) !== 0x02014b50) throw bad();
        const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nameLen = v.getUint16(at + 28, true), skip = v.getUint16(at + 30, true) + v.getUint16(at + 32, true), from = v.getUint32(at + 42, true), name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
        if (wanted(name)) { const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), raw = new Uint8Array(buf, start, size); if (method !== 0 && method !== 8) throw bad(); out.set(name, new TextDecoder().decode(method === 8 ? await inflate(raw) : raw)); }
        at += 46 + nameLen + skip;
    }
    return out;
}
const column = (ref: string) => { let n = 0; for (const c of ref.replace(/[^A-Z]/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
export async function readXlsx(file: Blob, maxRows = 1000, maxCols = 40): Promise<string[][]> {
    if (file.size > 5_000_000) throw new Error('This file is too large. The limit is 5 MB.');
    const files = await entries(await file.arrayBuffer(), (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n)), first = [...files.keys()].filter((n) => n.includes('/worksheets/')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0]; if (!first) throw new Error('This file has no sheet.');
    const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml'), text = (e: Element) => Array.from(e.getElementsByTagName('t')).map((t) => t.textContent ?? '').join(''), shared = files.has('xl/sharedStrings.xml') ? Array.from(parse(files.get('xl/sharedStrings.xml')!).getElementsByTagName('si')).map(text) : [];
    return Array.from(parse(files.get(first)!).getElementsByTagName('row')).slice(0, maxRows).map((r) => { const row: string[] = []; Array.from(r.getElementsByTagName('c')).forEach((c, i) => { const at = c.getAttribute('r') ? column(c.getAttribute('r')!) : i, t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? ''; if (at < 0 || at >= maxCols) return; row[at] = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? text(c) : t === 'b' ? (v === '1' ? 'Yes' : 'No') : v; }); return Array.from(row, (x) => (x ?? '').trim()); });
}
