import { useState } from 'react';
import { ArrowRightLeft, BadgeCheck, CircleAlert, ScanLine, Tag } from 'lucide-react';
import { Badge } from '../../admin/kit';
import { fmtDate, money } from '../astPlanning/common';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { PhotoButton } from './Scanner';
import type { CareView } from '../assetCare/types';

// The asset's identity on its dashboard: photos (register and scan evidence), its signed label, the last physical
// verification and any open transfer. Labels and scans are managed in Asset Verification & Audit.

type Photo = NonNullable<CareView['photos']>[number];

export default function AssetIdentity({ v }: { v: CareView }) {
    const [photos, setPhotos] = useState<Photo[]>(v.photos ?? []);
    const [open, setOpen] = useState<Photo | null>(null);
    const primary = photos.find((p) => p.primary) ?? photos[0];
    const label = v.label ?? { version: 0, issuedAt: '', issuedByName: '', state: 'none' as const, reason: '' };
    const val = v.validation;
    const add = async (data: string) => {
        await callBackend('/api/org/ast/photos/add', { tag: v.asset.tag, data });
        setPhotos((await callBackend<{ photos: Photo[] }>('/api/org/ast/photos/list', { tag: v.asset.tag })).photos);
    };
    return <section aria-label='Photos, label and verification' className='grid gap-3 rounded-xl border border-line bg-panel p-3 md:grid-cols-[minmax(0,14rem)_1fr]'>
        <div className='space-y-2'>
            {primary ? <button type='button' onClick={() => setOpen(primary)} className='block w-full'><img src={primary.url} alt={`${v.asset.tag} ${v.asset.name}`} className='aspect-[4/3] w-full rounded-lg border border-line object-cover' /></button>
                : <div className='flex aspect-[4/3] w-full items-center justify-center rounded-lg border border-dashed border-line text-xs text-muted'>No photo yet</div>}
            {photos.length > 1 && <div className='flex gap-1 overflow-x-auto pb-1'>{photos.map((p) => <button key={p.id} type='button' onClick={() => setOpen(p)} aria-label={`Photo ${fmtDate(p.at)} ${p.kind}`} className='shrink-0'>
                <img src={p.url} alt='' className={`h-12 w-12 rounded border object-cover ${p.primary ? 'border-brand' : 'border-line'}`} /></button>)}</div>}
            {v.canPhoto && <PhotoButton onPhoto={add} label={primary ? 'Add a photo' : 'Take the asset photo'} />}
        </div>
        <div className='space-y-2 text-xs'>
            {val && <div className={`flex items-start gap-2 ${val.override ? 'rounded-lg p-1 ring-2 ring-blue-500' : ''}`}>{val.status === 'validated' ? <BadgeCheck aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <CircleAlert aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-amber-700' />}<div className='min-w-0'>
                <p className='font-semibold text-ink'>{val.status === 'validated' ? 'Validated' : val.status === 'pending' ? 'Approved, not active: awaiting label validation' : 'Not validated'}</p>
                <p className='text-soft'>{val.status === 'validated' ? `${fmtDate(val.at)} by ${val.byName}${val.method === 'scan' ? ` · label v${val.labelVersion} installed and scanned back` : ' · without scan-back (override)'}` : 'Issue the label, install it on the asset and scan it back once.'}</p>
            </div></div>}
            {v.provision && <div className='flex items-start gap-2 rounded-lg border border-danger/40 p-1'><CircleAlert aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-danger' /><div className='min-w-0'>
                <p className='font-semibold text-danger'>Provided for: not seen at {v.provision.ref}</p>
                <p className='text-soft'>{v.provision.code} · {fmtDate(v.provision.date)}{v.provision.amount !== null ? ` · ${money(v.provision.amount, v.currency)}` : ''} · released when the asset is seen at a posted count.</p>
            </div></div>}
            <div className='flex items-start gap-2'><Tag aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-muted' /><div className='min-w-0'>
                <p className='font-semibold text-ink'>Label {label.state === 'none' ? <Badge tone='muted'>None</Badge> : label.state === 'replace' ? <Badge tone='warn'>Replace v{label.version}</Badge> : label.state === 'install' ? <Badge tone='warn'>v{label.version} · install & scan back</Badge> : <Badge tone='brand'>v{label.version}</Badge>}</p>
                <p className='text-soft'>{label.state === 'none' ? 'No signed label yet.' : `Issued ${fmtDate(label.issuedAt)} by ${label.issuedByName}.`}{label.installedAt ? ` Installed ${fmtDate(label.installedAt)} by ${label.installedByName}.` : ''}{label.state === 'replace' || label.state === 'install' ? ` ${label.reason}` : ''}</p>
                <button type='button' onClick={() => navigate('organization_home/asset_verification')} className='min-h-9 font-semibold text-brand'>Labels and counts</button>
            </div></div>
            <div className='flex items-start gap-2'><ScanLine aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-muted' /><div className='min-w-0'>
                <p className='font-semibold text-ink'>Last verified</p>
                {v.verification ? <button type='button' onClick={() => navigate(`organization_home/asset_verification/${v.verification!.doc || v.verification!.campaign}`)} className='min-h-9 text-left text-brand underline'>{fmtDate(v.verification.at)} by {v.verification.byName} · {v.verification.doc || v.verification.campaign} · {v.verification.status.replace(/_/g, ' ')}</button>
                    : <p className='text-soft'>Not verified by scanning yet.</p>}
            </div></div>
            {(v.transfers ?? []).length > 0 && <div className='flex items-start gap-2'><ArrowRightLeft aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-amber-700' /><div className='min-w-0'>
                <p className='font-semibold text-ink'>Open transfer</p>
                {v.transfers!.map((t) => <button key={t.code} type='button' onClick={() => navigate(`organization_home/asset_transfers/${t.code}`)} className='block min-h-9 text-left text-brand underline'>{t.code} · {t.kind} to {t.to} · {t.status.replace(/_/g, ' ')}</button>)}
            </div></div>}
        </div>
        {open && <div role='dialog' aria-modal='true' aria-label='Photo' className='fixed inset-0 z-50 flex flex-col bg-black/90 p-3' onClick={() => setOpen(null)}>
            <p className='shrink-0 text-xs text-white'>{v.asset.tag} · {open.kind === 'master' ? 'Register photo' : `Evidence ${open.ref}`} · {fmtDate(open.at)} · {open.byName}</p>
            <img src={open.url} alt={`${v.asset.tag} photo`} className='min-h-0 flex-1 object-contain' />
            <button type='button' className='min-h-11 shrink-0 text-sm font-semibold text-white'>Close</button>
        </div>}
    </section>;
}
