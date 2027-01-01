import { ExternalLink } from 'lucide-react';
import { Spinner, useLoad } from '../admin/kit';
import { Alert } from '../components/ui';
import { Section, post } from './maturityUi';

// The standards behind a criterion. Only a super admin in test mode gets them; the server decides and records each look.

type Ref = { name: string; publisher: string; url: string; clause: string; note: string };
const KEPT = new Map<string, Promise<Record<string, Ref[]>>>();
const load = (program: string) => { const had = KEPT.get(program); if (had) return had; const p = post<{ references: Record<string, Ref[]> }>('references', { programCode: program }).then((r) => r.references); KEPT.set(program, p); p.catch(() => KEPT.delete(program)); return p; };
export default function References({ program, code }: { program: string; code: string }) {
    const { data, error } = useLoad(() => load(program), [program]), list = data?.[code] ?? [];
    return <Section title={`Standards behind it${data ? ` (${list.length})` : ''}`} note='Test mode only. Nobody else sees them, and this look is recorded.'>{error ? <Alert tone='error'>{error}</Alert> : !data ? <Spinner /> : list.length ? <ul className='divide-y divide-line'>{list.map((r, i) => <li key={i} className='py-2.5 text-sm'><span className='block break-words font-semibold text-ink'>{r.name}{r.clause && <span className='font-normal text-soft'>, clause {r.clause}</span>}</span>{r.note && <span className='block break-words text-soft'>{r.note}</span>}<span className='flex flex-wrap items-center gap-x-3 text-xs text-muted'>{r.publisher}{/^https:/.test(r.url) && <a href={r.url} target='_blank' rel='noreferrer noopener' className='inline-flex min-h-11 items-center gap-1 font-medium text-brand'><ExternalLink aria-hidden className='h-3.5 w-3.5' />Publisher</a>}</span></li>)}</ul> : <p className='text-sm text-muted'>No standard is named for this criterion.</p>}</Section>;
}
