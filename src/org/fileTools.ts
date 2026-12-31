import { callBackend } from '../lib/backend';
import { downloadDataUrl } from '../lib/xlsx';

// Reading a document chosen on the phone or computer, and opening one that is stored on the server.
// Only PDF, JPEG and PNG are accepted; the server checks the type and the file header again.

const OK_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const BY_EXT: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const MAX_BYTES = 450 * 1024;
const MAX_CHARS = 600_000;

export interface Upload {
    name: string;
    type: string;
    data: string;
    /** Fingerprint of the original file, and when the camera took it. They help to recognize a picture that was used before. */
    origin?: string;
    takenAt?: string;
}

function dataUrl(blob: Blob, fileName: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`${fileName}: could not be read.`));
        reader.readAsDataURL(blob);
    });
}

// Phone photos are often several MB, so an image above the limit is scaled down here instead of being refused.
async function shrinkImage(file: File): Promise<string> {
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error(`${file.name}: the image could not be opened.`));
            el.src = url;
        });
        let scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        for (let attempt = 0; attempt < 6; attempt++) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
            const g = canvas.getContext('2d');
            if (!g) break;
            g.fillStyle = '#ffffff';
            g.fillRect(0, 0, canvas.width, canvas.height);
            g.drawImage(img, 0, 0, canvas.width, canvas.height);
            const out = canvas.toDataURL('image/jpeg', attempt < 3 ? 0.8 - attempt * 0.15 : 0.5);
            if (out.length <= MAX_CHARS) return out;
            scale *= 0.75;
        }
        throw new Error(`${file.name}: the image is too large even after reducing it. Take a closer photo of the document.`);
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function readUpload(file: File): Promise<Upload> {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const type = OK_TYPES.includes(file.type) ? file.type : BY_EXT[ext] ?? '';
    if (!type) throw new Error(`${file.name}: only PDF, JPEG or PNG files are accepted.`);
    if (file.size <= MAX_BYTES) {
        const raw = await dataUrl(file, file.name);
        return { name: file.name, type, data: `data:${type};base64,${raw.slice(raw.indexOf(',') + 1)}` };
    }
    if (type === 'application/pdf') throw new Error(`${file.name}: this PDF is ${Math.round(file.size / 1024)} KB and the limit is 450 KB. Compress it, or take a photo of the document instead.`);
    return { name: `${file.name.replace(/\.[^.]+$/, '')}.jpg`, type: 'image/jpeg', data: await shrinkImage(file) };
}

/** The date in a JPEG that the camera wrote, as local time of the phone. */
function cameraDate(bytes: Uint8Array): string {
    if (bytes[0] !== 255 || bytes[1] !== 216) return ''; const text = new TextDecoder('latin1').decode(bytes.subarray(0, 65_536)), at = text.indexOf('Exif'); if (at < 0) return '';
    const all = [...text.slice(at).matchAll(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/g)].map((m) => new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`)).filter((d) => !Number.isNaN(d.getTime())); return all.length ? new Date(Math.min(...all.map((d) => d.getTime()))).toISOString() : '';
}
/** A file as proof: with its fingerprint and the day it was taken. Without a camera date, the date of the file counts. */
export async function readProof(file: File): Promise<Upload> {
    const up = await readUpload(file); try { const buffer = await file.arrayBuffer(), hash = await crypto.subtle.digest('SHA-256', buffer); return { ...up, origin: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join(''), takenAt: cameraDate(new Uint8Array(buffer)) || (file.lastModified ? new Date(file.lastModified).toISOString() : '') }; } catch { return up; }
}

/** Fetch a stored document from the server (the access is checked and audited there) and save it. */
export async function openStored(path: string, body: Record<string, unknown>) {
    const f = await callBackend<{ name: string; type: string; data: string }>(path, body);
    downloadDataUrl(f.data, f.name);
}

/** A face for a badge: the middle of a photo as a square, large for the badge and small for lists. */
export async function facePhoto(file: File): Promise<{ small: string; big: string }> {
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => { const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new Error('This photo could not be opened. Choose a JPEG or PNG.')); el.src = url; });
        const side = Math.min(img.naturalWidth, img.naturalHeight), left = (img.naturalWidth - side) / 2, top = (img.naturalHeight - side) / 4;
        const square = (size: number, quality: number) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const g = canvas.getContext('2d'); if (!g) throw new Error('This browser could not prepare the photo.'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, size, size); g.drawImage(img, left, top, side, side, 0, 0, size, size); return canvas.toDataURL('image/jpeg', quality); };
        return { small: square(96, 0.6), big: square(480, 0.8) };
    } finally {
        URL.revokeObjectURL(url);
    }
}
