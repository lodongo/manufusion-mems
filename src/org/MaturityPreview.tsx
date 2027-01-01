import { useEffect, useRef } from 'react';
import { ListChecks, Lock, TriangleAlert } from 'lucide-react';
import { Spinner, useLoad } from '../admin/kit';
import { Screen } from '../components/screen';
import { Alert } from '../components/ui';
import { scoreInk } from '../shared/score';
import { Levels } from './MaturityAssessment';
import Examples from './MaturityExamples';
import { Facts, Section, Tested, post, type Row } from './maturityUi';

// A stage that is locked: everybody can read what it will ask. Nothing can be chosen, and the server refuses it as well.

export default function PreviewPage({ title, stage, why, themes, theme, run, code, onBack }: { run: string; /** The stage. */ code: string; title: string; stage: string; why: string; themes: Row[]; /** Opens here. */ theme: string; onBack: () => void }) {
    const here = useRef<HTMLDivElement>(null), { data, error, loading } = useLoad(() => post<{ criteria: Row[]; kpis?: Record<string, string> }>('assessment', { id: run, read: code }), [run, code]), criteria = data?.criteria ?? [];
    useEffect(() => { here.current?.scrollIntoView({ block: 'start' }); }, [theme, data]);
    return <Screen title={stage} subtitle={title} onBack={onBack} toolbar={<p className='flex items-start gap-2 rounded-xl bg-line/50 px-3 py-2 text-xs text-ink'><Lock aria-hidden className='mt-0.5 h-3.5 w-3.5 shrink-0' /><span><strong>Read only.</strong> {why}</span></p>}>
        {error && <Alert tone='error'>{error}</Alert>}{loading && <Spinner />}{!loading && !error && !criteria.length && <p className='py-10 text-center text-sm text-muted'>There are no criteria in this stage for this type of work.</p>}
        {themes.map((t) => { const l = criteria.filter((c) => c.themeCode === t.code); return l.length > 0 && <div key={t.code} ref={t.code === theme ? here : undefined} className='scroll-mt-2 space-y-2'><h2 className='px-1 pt-1 text-sm font-bold text-ink'>{t.name} <span className='font-normal text-muted'>· {l.length}</span></h2>
            {l.map((c) => <details key={c.code} open={t.code === theme && l.length === 1} className='group rounded-2xl border border-line bg-panel'><summary className='flex min-h-14 cursor-pointer list-none items-center gap-2 p-3 text-sm font-semibold text-ink'>{c.critical && <TriangleAlert aria-label='Critical' className='h-4 w-4 shrink-0' style={{ color: scoreInk(0) }} />}<span className='min-w-0 flex-1'>{c.title}</span><span aria-hidden className='text-muted transition-transform group-open:rotate-90'>›</span></summary>
                <div className='space-y-3 border-t border-line p-3'><p className='text-sm text-soft'>{c.question}</p><Levels levels={c.levels} choice={{ score: null, plan: null }} start={null} disabled onTap={() => undefined} />
                    <Tested c={c} names={data?.kpis} open />
                    {(c.checklist ?? []).length > 0 && <Section title='Checklist'><ul className='space-y-1.5 text-sm text-ink'>{c.checklist.map((x: Row) => <li key={x.code} className='flex items-start gap-2'><ListChecks aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-muted' /><span>{x.text} <span className='text-xs text-muted'>Level {x.level}</span></span></li>)}</ul></Section>}
                    <Facts items={[['How to assess', c.guide?.notes || c.guidance], ['Examples of evidence', c.evidenceExamples]]} /><Examples code={c.code} /></div></details>)}</div>; })}
    </Screen>;
}
