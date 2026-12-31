import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Loader2, Mail, Phone, Search } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { FEATURE_ICON_MAP } from '../lib/icons';
import { navigate, useHashRoute } from '../lib/route';
import { useSite } from '../lib/site';
import type { Advert, AdvertRow } from '../shared/siteContent';
import { AdvertIcon, AdvertPage, PointPage } from './AdvertView';

// The public website in three steps: #site, #site/{module} and #site/{module}/{subject}. Every word comes from the database.

const kept: { query: string; /** The way through the pages, and how far each one was read. */ way: string[]; read: Map<string, number>; rows: AdvertRow[] | null; adverts: Map<string, { advert: Advert; description: string; features: string[] }> } = { query: '', way: [], read: new Map(), rows: null, adverts: new Map() };
function useAsk<T>(known: T | null, ask: () => Promise<T>, key: string) {
    const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key, data: known, error: '' });
    useEffect(() => { if (known) { setState({ key, data: known, error: '' }); return; } let on = true; setState({ key, data: null, error: '' }); void ask().then((data) => { if (on) setState({ key, data, error: '' }); }).catch((e) => { if (on) setState({ key, data: null, error: e instanceof Error ? e.message : 'This page could not be loaded.' }); }); return () => { on = false; }; }, [key]);
    return state.key === key ? state : { key, data: known, error: '' };
}
export default function SitePage() {
    const { config } = useSite(), route = useHashRoute(), [, code = '', point = ''] = route.split('/'), top = useRef<HTMLDivElement>(null), since = useRef(0), began = useRef(false), [, named] = useState(0);
    // A double tap opens one step, not two.
    const to = (path: string) => { if (Date.now() - since.current > 350) navigate(path); };
    // One step back returns to the same place on the page before. A new page begins at the top.
    useLayoutEffect(() => {
        if (began.current) since.current = Date.now(); began.current = true; const way = kept.way, back = way.length > 1 && way[way.length - 2] === route;
        if (back) way.pop(); else if (way[way.length - 1] !== route) way.push(route); const place = back ? kept.read.get(route) ?? 0 : 0; top.current?.scrollTo({ top: place }); const later = window.requestAnimationFrame(() => top.current?.scrollTo({ top: place })); return () => window.cancelAnimationFrame(later);
    }, [route]);
    const up = (path: string) => { const way = kept.way; if (way.length > 1 && way[way.length - 2] === path) window.history.back(); else navigate(path); };
    const advert = kept.adverts.get(code)?.advert, name = advert?.name ?? kept.rows?.find((r) => r.code === code)?.name ?? 'Module', title = advert?.points.find((x) => x.id === point)?.title ?? '', crumb = 'min-h-11 shrink-0 text-sm font-medium';
    return <div ref={top} onScroll={(e) => { if (e.target === e.currentTarget && kept.way[kept.way.length - 1] === route) kept.read.set(route, e.currentTarget.scrollTop); }} className='h-dvh overflow-y-auto bg-page text-ink'>
        <header className='sticky top-0 z-20 border-b border-line bg-page/95 backdrop-blur'><div className='mx-auto w-full max-w-5xl px-4'><div className='flex items-center gap-2 py-2'>
            {code && <button type='button' aria-label='One step back' onClick={() => { if (kept.way.length > 1) window.history.back(); else navigate(point ? `site/${code}` : 'site'); }} className='-ml-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink'><ArrowLeft aria-hidden className='h-5 w-5' /></button>}<span className='flex min-w-0 items-center gap-2'>{config.logoUrl && <img src={config.logoUrl} alt='' className='h-8 w-auto' />}<span className='truncate text-sm font-bold tracking-wide text-ink'>{config.brandName}</span></span>
            <span className='flex-1' /><button type='button' onClick={() => navigate('')} className='min-h-11 rounded-xl px-3 text-sm font-semibold text-soft'>{config.loginButtonLabel}</button><button type='button' onClick={() => navigate('register')} className='min-h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-onbrand'>Register</button>
        </div>{code && <nav aria-label='Where you are' className='-mx-4 flex items-center gap-1 overflow-x-auto px-4'><button type='button' onClick={() => up('site')} className={`${crumb} text-brand`}>All modules</button><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' />{point && title ? <><button type='button' onClick={() => up(`site/${code}`)} className={`${crumb} text-brand`}>{name}</button><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' /><span aria-current='page' className={`${crumb} flex items-center font-semibold text-ink`}>{title}</span></> : <span aria-current='page' className={`${crumb} flex items-center font-semibold text-ink`}>{name}</span>}</nav>}</div></header>
        <main className='mx-auto w-full max-w-5xl px-4 pb-16 pt-6 sm:pt-10'>{code ? <Module key={code} code={code} point={point} onReady={() => named((n) => n + 1)} onOpen={(p) => to(p ? `site/${code}/${p}` : `site/${code}`)} /> : <Home onOpen={(c) => to(`site/${c}`)} />}
            <footer className='mt-14 space-y-5 border-t border-line pt-6'>
                <div className='rounded-3xl p-5 sm:flex sm:items-center sm:gap-4' style={{ background: 'color-mix(in oklab, rgb(var(--c-brand)) 14%, rgb(var(--c-panel)))' }}><p className='flex-1 text-lg font-bold text-ink'>{config.tagline || config.platformName}</p><button type='button' onClick={() => navigate('register')} className='mt-3 min-h-12 w-full rounded-xl bg-brand px-5 font-semibold text-onbrand sm:mt-0 sm:w-auto'>{config.registerButtonLabel}</button></div>
                <div className='flex flex-wrap gap-x-5 gap-y-1 text-sm text-soft'>{config.supportEmail && <a href={`mailto:${config.supportEmail}`} className='flex min-h-11 items-center gap-2'><Mail aria-hidden className='h-4 w-4 text-brand' />{config.supportEmail}</a>}{config.supportPhone && <a href={`tel:${config.supportPhone}`} className='flex min-h-11 items-center gap-2'><Phone aria-hidden className='h-4 w-4 text-brand' />{config.supportPhone}</a>}<a href={config.companyWebsiteUrl} target='_blank' rel='noopener noreferrer' className='flex min-h-11 items-center underline'>{config.companyWebsiteLabel}</a></div>
                {config.footerText && <p className='text-xs text-muted'>© {new Date().getFullYear()} {config.footerText}</p>}
            </footer></main>
    </div>;
}
const Wait = () => <p role='status' className='flex items-center gap-2 py-10 text-sm text-muted'><Loader2 aria-hidden className='h-4 w-4 animate-spin' />Loading…</p>;

function Home({ onOpen }: { onOpen: (code: string) => void }) {
    const { config } = useSite(), [query, setQuery] = useState(kept.query), { data, error } = useAsk(kept.rows, async () => { const r = await publicPost<{ modules: AdvertRow[] }>('/api/site/modules', {}); kept.rows = r.modules; return r.modules; }, 'modules');
    const q = query.trim().toLowerCase(), rows = (data ?? []).filter((m) => !q || q.split(/\s+/).every((w) => `${m.name} ${m.line} ${m.problem}`.toLowerCase().includes(w))), first = data?.find((m) => m.full), worries = (data ?? []).filter((m) => m.problem).slice(0, 8);
    return <div className='space-y-12'>
        <section className='space-y-5'><p className='text-sm font-semibold text-brand'>{config.platformName}</p><h1 className='max-w-3xl text-4xl font-bold leading-[1.1] text-ink sm:text-5xl'>{config.heroTitle}</h1><p className='max-w-2xl text-base leading-relaxed text-soft sm:text-lg'>{config.heroDescription}</p></section>
        {error && <p role='alert' className='rounded-xl border border-line bg-panel p-4 text-sm text-danger'>{error}</p>}{!data && !error && <Wait />}
        {worries.length > 0 && <section className='space-y-4'><h2 className='text-xl font-bold text-ink'>Does one of these sound like you?</h2><ul className='grid gap-3 sm:grid-cols-2'>{worries.map((m) => <li key={m.code}><button type='button' onClick={() => onOpen(m.code)} className='flex h-full w-full items-center gap-3 rounded-2xl border border-line bg-panel p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span className='min-w-0 flex-1'><span className='block text-base font-medium leading-snug text-ink'>“{m.problem}”</span><span className='mt-1.5 block text-sm font-semibold text-brand'>{m.name}</span></span><ArrowRight aria-hidden className='h-5 w-5 shrink-0 text-brand' /></button></li>)}</ul></section>}
        {first && !q && <button type='button' onClick={() => onOpen(first.code)} className='flex w-full items-center gap-4 rounded-3xl p-5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' style={{ background: 'color-mix(in oklab, rgb(var(--c-brand)) 16%, rgb(var(--c-panel)))' }}><AdvertIcon name={first.icon} big /><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-brand'>In depth: {first.name}</span><span className='mt-1 block text-lg font-bold leading-snug text-ink'>{first.line}</span></span><ChevronRight aria-hidden className='h-6 w-6 shrink-0 text-brand' /></button>}
        {data && <section className='space-y-4'><h2 className='text-xl font-bold text-ink'>You know what you need?</h2><label className='flex min-h-12 items-center gap-3 rounded-2xl border border-line bg-panel px-4'><Search aria-hidden className='h-5 w-5 text-muted' /><span className='sr-only'>Search the modules</span><input type='search' value={query} onChange={(e) => { setQuery(e.target.value); kept.query = e.target.value; }} placeholder='Stock, payroll, safety…' className='min-h-12 w-full bg-transparent text-base text-ink outline-none placeholder:text-muted' /></label>
            {rows.length ? <ul className='divide-y divide-line overflow-hidden rounded-3xl border border-line bg-panel'>{rows.map((m) => <li key={m.code}><button type='button' onClick={() => onOpen(m.code)} className='flex min-h-16 w-full items-center gap-4 p-4 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand'><AdvertIcon name={m.icon} /><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-brand'>{m.name}</span><span className='mt-0.5 block leading-snug text-ink'>{m.line}</span></span><ChevronRight aria-hidden className='h-5 w-5 shrink-0 text-muted' /></button></li>)}</ul> : <p className='text-sm text-muted'>Nothing found. Try another word, or write to us.</p>}</section>}
        {config.features.length > 0 && <section className='space-y-4'><h2 className='text-xl font-bold text-ink'>In every module</h2><ul className='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'>{config.features.map((f, i) => { const Icon = FEATURE_ICON_MAP[f.icon] ?? FEATURE_ICON_MAP.boxes; return <li key={f.title + i} className='flex gap-3 rounded-2xl border border-line bg-panel p-4'><Icon aria-hidden className='h-5 w-5 shrink-0 text-brand' /><span><strong className='block text-sm text-ink'>{f.title}</strong><span className='mt-0.5 block text-sm text-soft'>{f.text}</span></span></li>; })}</ul></section>}
    </div>;
}
function Module({ code, point, onReady, onOpen }: { code: string; point: string; onReady: () => void; onOpen: (point: string) => void }) {
    const { data, error } = useAsk(kept.adverts.get(code) ?? null, async () => { const r = await publicPost<{ advert: Advert; description: string; features: string[] }>('/api/site/module', { code }); kept.adverts.set(code, r); return r; }, code); useEffect(() => { if (data) onReady(); }, [data]);
    if (error) return <p role='alert' className='rounded-xl border border-line bg-panel p-4 text-sm text-danger'>{error}</p>; if (!data) return <Wait />; const p = data.advert.points.find((x) => x.id === point);
    return p ? <PointPage advert={data.advert} point={p} onOpen={onOpen} /> : <AdvertPage advert={data.advert} description={data.description} features={data.features} onOpen={onOpen} />;
}
