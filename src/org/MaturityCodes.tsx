import { useEffect, useState } from 'react';
import { FileDown } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import Sheet from '../components/Sheet';
import { messageOf } from '../components/screen';
import { Alert } from '../components/ui';
import { codesPdf } from './maturityReports';
import { post } from './maturityUi';

// Codes for the wall. The camera of any phone opens the programs of that cost center; signing in and rights stay as they are.

export type WallCode = { id: string; name: string; code: string; siteName: string };
export const codeLink = (id: string) => `${window.location.origin}/#organization_home/maturity/assessments/${encodeURIComponent(`s~${id}`)}`;
export default function CodesSheet({ siteId, ids, onClose }: { siteId: string; /** None means all of the site. */ ids: string[]; onClose: () => void }) {
    const { data, error } = useLoad(() => post<{ list: WallCode[] }>('codes', { siteId, sectionIds: ids }), []), [picture, setPicture] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), one = data?.list.length === 1 ? data.list[0] : null;
    useEffect(() => { if (one) void import('qrcode').then(({ default: QR }) => QR.toDataURL(codeLink(one.id), { errorCorrectionLevel: 'Q', margin: 2, width: 560 })).then(setPicture).catch((e) => setProblem(messageOf(e))); }, [one]);
    return <Sheet title={one ? `QR code of ${one.name}` : 'QR codes'} onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!data} onClick={() => { setBusy(true); void codesPdf(data!.list, codeLink).catch((e) => setProblem(messageOf(e))).finally(() => setBusy(false)); }}><FileDown aria-hidden className='h-4 w-4' />{one ? 'PDF to print' : `PDF with ${data?.list.length ?? ''} codes`}</Button>}>
        {(error || problem) && <Alert tone='error'>{error || problem}</Alert>}{!data && !error && <Spinner />}
        {one && picture && <img src={picture} alt={`QR code of ${one.name}`} className='mx-auto w-full max-w-64 rounded-2xl bg-white' />}
        {data && !one && <ul className='divide-y divide-line text-sm text-ink'>{data.list.map((x) => <li key={x.id} className='py-2'>{x.name}{x.code && <span className='text-muted'> · {x.code}</span>}</li>)}</ul>}
        <p className='text-sm text-muted'>Put it on the wall of the area. The camera of a phone opens the programs of this cost center. People sign in as always and see only what their role allows.</p>
    </Sheet>;
}
