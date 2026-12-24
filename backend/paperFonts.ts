import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { StandardFonts, type PDFDocument, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';

// The font library steps through letter shapes with one generator that expects this helper to exist.
interface Step { prev: number; next: number | string; done: boolean; stop(): void }
const g = globalThis as unknown as { regeneratorRuntime?: unknown };
g.regeneratorRuntime ??= {
    mark: (fn: unknown) => fn,
    wrap: (fn: (c: Step) => unknown) => {
        const c: Step = { prev: 0, next: 0, done: false, stop() { this.done = true; } };
        return { next: () => { const value = c.done ? undefined : fn(c); return { value: c.done ? undefined : value, done: c.done }; }, [Symbol.iterator]() { return this; } };
    },
};

// Text in every alphabet for signed copies. Western text uses the fonts every PDF reader has; a word with any other
// letter uses the matching Noto font, of which only the letters used are put in the file.

export type Style = 'normal' | 'bold' | 'mono';
type Face = 'NotoSans_400Regular' | 'NotoSans_700Bold' | 'NotoSansArabic_400Regular' | 'NotoSansHebrew_400Regular' | 'NotoSansEthiopic_400Regular' | 'NotoSansDevanagari_400Regular' | 'NotoSansTamil_400Regular' | 'NotoSansThai_400Regular' | 'NotoSansSC_400Regular' | 'NotoSansKR_400Regular';
const RANGES: Array<[number, number, Face]> = [
    [0x0100, 0x052f, 'NotoSans_400Regular'], [0x1e00, 0x1fff, 'NotoSans_400Regular'], [0x20a0, 0x20cf, 'NotoSans_400Regular'], [0x0300, 0x036f, 'NotoSans_400Regular'],
    [0x0590, 0x05ff, 'NotoSansHebrew_400Regular'], [0x0600, 0x06ff, 'NotoSansArabic_400Regular'], [0x0750, 0x077f, 'NotoSansArabic_400Regular'], [0x08a0, 0x08ff, 'NotoSansArabic_400Regular'], [0xfb50, 0xfdff, 'NotoSansArabic_400Regular'], [0xfe70, 0xfefe, 'NotoSansArabic_400Regular'],
    [0x0900, 0x097f, 'NotoSansDevanagari_400Regular'], [0x0b80, 0x0bff, 'NotoSansTamil_400Regular'], [0x0e00, 0x0e7f, 'NotoSansThai_400Regular'],
    [0x1200, 0x139f, 'NotoSansEthiopic_400Regular'], [0x2d80, 0x2ddf, 'NotoSansEthiopic_400Regular'],
    [0x1100, 0x11ff, 'NotoSansKR_400Regular'], [0x3130, 0x318f, 'NotoSansKR_400Regular'], [0xac00, 0xd7af, 'NotoSansKR_400Regular'],
    [0x2e80, 0x312f, 'NotoSansSC_400Regular'], [0x3190, 0x9fff, 'NotoSansSC_400Regular'], [0xf900, 0xfaff, 'NotoSansSC_400Regular'], [0xff01, 0xffee, 'NotoSansSC_400Regular'],
];
const WESTERN = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));
const western = (ch: string) => { const c = ch.codePointAt(0)!; return (c >= 32 && c < 127) || (c >= 161 && c <= 255) || WESTERN.has(ch); };
const faceOf = (ch: string): Face | null => { const c = ch.codePointAt(0)!; return RANGES.find(([a, b]) => c >= a && c <= b)?.[2] ?? null; };

/** Text ready to draw: known letters stay, spaces and dashes are made plain, anything unknown is a question mark. */
export const printable = (v: unknown) => Array.from(String(v ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u00a0\u2007\u202f\u3000]/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')).map((ch) => {
    if (ch === '\n' || western(ch) || faceOf(ch)) return ch;
    if (ch === '\u2192') return '->';
    if (ch === '\u2212' || ch === '\u2011') return '-';
    return ch.codePointAt(0)! < 32 ? ' ' : '?';
}).join('');

const files = new Map<Face, Promise<Uint8Array>>();
const fileOf = (f: Face) => { if (!files.has(f)) files.set(f, readFile(new URL(`./fonts/${f}.ttf`, import.meta.url)).then((b) => new Uint8Array(b))); return files.get(f)!; };
/** The reduced font indexes letters in steps of two bytes, so every letter is padded to a whole step; otherwise later letters go missing. */
function padGlyphs(font: PDFFont) {
    const sub = (font as unknown as { embedder?: { subset?: { _addGlyph?: (gid: number) => number; glyf: Uint8Array[]; offset: number } } }).embedder?.subset;
    if (!sub?._addGlyph) return;
    const add = sub._addGlyph;
    sub._addGlyph = function (this: typeof sub, gid: number) {
        const at = add.call(this, gid), last = this.glyf[this.glyf.length - 1], gap = (4 - (last.length % 4)) % 4;
        if (gap) { this.glyf[this.glyf.length - 1] = new (last.constructor as new (bytes: number[]) => Uint8Array)([...last, ...new Array<number>(gap).fill(0)]); this.offset += gap; }
        return at;
    };
}
interface Run { font: PDFFont; text: string; rtl: boolean }

export class Pen {
    private constructor(private base: Record<Style, PDFFont>, private extra: Map<Face, PDFFont>) {}
    /** Prepares the fonts that `all` texts need, and no others. */
    static async create(pdf: PDFDocument, all: string): Promise<Pen> {
        const [normal, bold, mono] = await Promise.all([StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.Courier].map((f) => pdf.embedFont(f)));
        const faces = new Set<Face>();
        for (const ch of new Set(printable(all))) { const f = western(ch) || ch === '\n' ? null : faceOf(ch); if (f) faces.add(f); }
        if (faces.has('NotoSans_400Regular')) faces.add('NotoSans_700Bold');
        if (faces.size) pdf.registerFontkit(fontkit);
        const extra = new Map<Face, PDFFont>();
        for (const f of faces) { const font = await pdf.embedFont(await fileOf(f), { subset: true }); padGlyphs(font); extra.set(f, font); }
        return new Pen({ normal, bold, mono }, extra);
    }
    private runs(text: string, style: Style): Run[] {
        const out: Run[] = [];
        for (const part of printable(text).replace(/\n/g, ' ').split(/( +)/)) {
            if (!part) continue;
            // Within a word each foreign letter picks its font; a Latin word keeps one look by using Noto throughout.
            const latin = Array.from(part).some((ch) => !western(ch) && faceOf(ch) === 'NotoSans_400Regular');
            const hebrew = Array.from(part).some((ch) => faceOf(ch) === 'NotoSansHebrew_400Regular');
            for (const ch of Array.from(part)) {
                const f = faceOf(ch), face = /["']/.test(ch) && hebrew ? 'NotoSansHebrew_400Regular' : western(ch) ? (latin ? 'NotoSans_400Regular' : null) : f;
                const font = !face ? this.base[style] : this.extra.get(face === 'NotoSans_400Regular' && style === 'bold' ? 'NotoSans_700Bold' : face) ?? this.base[style];
                const prev = out[out.length - 1];
                // A space stays with the words before it only in right-to-left text, so that phrase is laid out as one piece.
                // Elsewhere words are shaped one at a time; some scripts would otherwise join letters across the space.
                if (prev && (prev.font === font && (font === this.base[style] || !/ $/.test(prev.text) || prev.rtl) || (ch === ' ' && prev.rtl))) prev.text += ch;
                else out.push({ font, text: ch, rtl: face === 'NotoSansArabic_400Regular' || face === 'NotoSansHebrew_400Regular' });
            }
        }
        return out;
    }
    width(text: string, size: number, style: Style = 'normal'): number { return this.runs(text, style).reduce((s, r) => s + r.font.widthOfTextAtSize(r.text, size), 0); }
    draw(page: PDFPage, text: string, x: number, y: number, size: number, style: Style, color: RGB) {
        for (const r of this.runs(text, style)) { page.drawText(r.text, { x, y, size, font: r.font, color }); x += r.font.widthOfTextAtSize(r.text, size); }
    }
    /** Breaks text into lines that fit; languages written without spaces break between letters. */
    wrap(text: string, size: number, width: number, style: Style = 'normal'): string[] {
        const out: string[] = [];
        for (const para of printable(text).split('\n')) {
            let line = '';
            for (const word of para.split(/ +/)) {
                let w = word;
                if (this.width(line ? `${line} ${w}` : w, size, style) <= width) { line = line ? `${line} ${w}` : w; continue; }
                if (line) { out.push(line); line = ''; }
                while (this.width(w, size, style) > width && Array.from(w).length > 1) {
                    const letters = Array.from(w); let n = letters.length - 1;
                    while (n > 1 && this.width(letters.slice(0, n).join(''), size, style) > width) n--;
                    out.push(letters.slice(0, n).join('')); w = letters.slice(n).join('');
                }
                line = w;
            }
            out.push(line);
        }
        return out;
    }
    get plain() { return this.base; }
}
