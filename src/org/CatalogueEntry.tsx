import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListChecks } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SearchField, SelectField } from '../components/ui';
import { Button, Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { AttrInput, type Attr } from './PurchaseRequirements';

// One line's asset class, material or service from the catalogue, with the attributes that entry asks for.

export interface EntryValue { itemCode: string; familyCode: string; attributes: Record<string, unknown>; /** The attributes that matter at this stage. Without it, every mandatory one does. */ relevant?: string[]; /** What is still missing, for the line's own check. */ missing: string[] }
interface Tree { families: Array<{ code: string; name: string }>; items: Array<{ code: string; name: string; familyCode: string }> }
const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** Every attribute of the entry, mandatory ones first, to choose those that matter now. */
function AttributePicker({ name, attributes, chosen, onClose, onSave }: { name: string; attributes: Attr[]; chosen: string[]; onClose: () => void; onSave: (codes: string[]) => void }) {
    const [on, setOn] = useState(chosen), [q, setQ] = useState(''), find = q.trim().toLowerCase(), groups = ([['Mandatory in the catalogue', attributes.filter((a) => a.required)], ['Optional', attributes.filter((a) => !a.required)]] as const).filter(([, l]) => l.length);
    return createPortal(<Sheet title='Which attributes matter now?' onClose={onClose} footer={<Button className='w-full' onClick={() => onSave(attributes.map((a) => a.code).filter((c) => on.includes(c)))}>{on.length ? `Use ${on.length} ${on.length === 1 ? 'attribute' : 'attributes'}` : 'Continue without attributes'}</Button>}>
        <p className='text-sm text-soft'>{name}</p>
        {attributes.length > 10 && <SearchField label='Search attributes' value={q} onChange={(e) => setQ(e.target.value)} />}
        {groups.map(([title, all]) => { const l = all.filter((a) => `${a.name} ${a.description ?? ''}`.toLowerCase().includes(find)), full = all.every((a) => on.includes(a.code)); return l.length > 0 && <section key={title}><div className='flex items-center justify-between gap-2'><h3 className='text-sm font-semibold text-ink'>{title} ({all.length})</h3><button type='button' className='min-h-11 px-2 text-xs font-semibold text-brand' onClick={() => setOn(full ? on.filter((c) => !all.some((a) => a.code === c)) : [...new Set([...on, ...all.map((a) => a.code)])])}>{full ? 'Clear' : 'Select all'}</button></div>
            <ul className='divide-y divide-line'>{l.map((a) => <li key={a.code}><label className='flex min-h-12 items-center gap-3 py-2 text-sm text-ink'><input type='checkbox' className='h-5 w-5 shrink-0' checked={on.includes(a.code)} onChange={(e) => setOn(e.target.checked ? [...on, a.code] : on.filter((c) => c !== a.code))} /><span className='min-w-0'><span className='block break-words'>{a.name}{a.unit ? ` (${a.unit})` : ''}</span>{a.description && <span className='line-clamp-2 block text-xs text-soft'>{a.description}</span>}</span></label></li>)}</ul></section>; })}
        {!attributes.length && <p className='text-sm text-soft'>The catalogue has no attributes for this entry.</p>}
    </Sheet>, document.body);
}

export default function CatalogueEntry({ kind, categoryCode, subcategoryCode, value, onChange, allowFamily = false, pick = false, optional: entryOptional = false }: { kind: 'asset' | 'service' | 'material'; categoryCode: string; subcategoryCode: string; value: EntryValue; onChange: (v: EntryValue, name?: string) => void; allowFamily?: boolean; /** The person chooses which attributes matter before filling them in. */ pick?: boolean; optional?: boolean }) {
    const word = kind === 'asset' ? 'Asset class' : kind === 'material' ? 'Material' : 'Service';
    const [tree, setTree] = useState<Tree | null>(null), [spec, setSpec] = useState<{ code: string; attributes: Attr[] } | null>(null), [find, setFind] = useState(''), [problem, setProblem] = useState(''), [picking, setPicking] = useState(false);
    useEffect(() => {
        setTree(null); setProblem('');
        if (!categoryCode || !subcategoryCode) return;
        let alive = true;
        callBackend<Tree>('/api/org/procurement/req/tree', { kind, categoryCode, subcategoryCode }).then((r) => alive && setTree(r)).catch((e) => alive && setProblem(messageOf(e)));
        return () => { alive = false; };
    }, [kind, categoryCode, subcategoryCode]);
    useEffect(() => {
        setSpec(null);
        if (!value.itemCode) return;
        let alive = true;
        callBackend<{ code: string; attributes: Attr[] }>('/api/org/procurement/req/spec', { kind, itemCode: value.itemCode }).then((r) => alive && setSpec(r)).catch((e) => alive && setProblem(messageOf(e)));
        return () => { alive = false; };
    }, [kind, value.itemCode]);
    const asked = (v: EntryValue) => (spec?.attributes ?? []).filter((a) => (v.relevant ? v.relevant.includes(a.code) : !pick && a.required));
    const missingOf = (v: EntryValue) => [...(pick && !v.relevant ? ['the attributes that matter now'] : []), ...asked(v).filter((a) => blank(v.attributes[a.code])).map((a) => a.name)];
    const need = !tree?.items.length ? [] : !value.itemCode ? (entryOptional ? [] : [word.toLowerCase()]) : spec ? missingOf(value) : value.missing;
    useEffect(() => { if (tree && need.join('|') !== value.missing.join('|')) onChange({ ...value, missing: need }); });
    if (!categoryCode || !subcategoryCode) return null;
    if (problem) return <Alert tone='error'>{problem}</Alert>;
    if (!tree) return <Spinner />;
    if (!tree.items.length) return <p className='text-sm text-soft'>The catalogue has no {word.toLowerCase()} here. Describe it in the technical specification.</p>;
    const q = find.trim().toLowerCase(), list = tree.items.filter((i) => (i.code === value.itemCode || !value.familyCode || !allowFamily || i.familyCode === value.familyCode) && (i.code === value.itemCode || !q || `${i.code} ${i.name}`.toLowerCase().includes(q))).slice(0, 200);
    const put = (v: EntryValue) => onChange({ ...v, missing: missingOf(v) });
    const set = (code: string, v: unknown) => { const next = { ...value.attributes }; if (blank(v)) delete next[code]; else next[code] = v; put({ ...value, attributes: next }); };
    const shown = asked(value), others = pick || value.relevant ? [] : spec?.attributes.filter((a) => !a.required) ?? [];
    const choose = (codes: string[]) => { setPicking(false); put({ ...value, relevant: codes, attributes: Object.fromEntries(Object.entries(value.attributes).filter(([c]) => codes.includes(c))) }); };
    return (
        <div className='space-y-3 rounded-xl border border-line p-3'>
            {allowFamily && !!tree.families?.length && <SelectField label='Family' value={value.familyCode} onChange={(e) => onChange({ itemCode: '', familyCode: e.target.value, attributes: {}, missing: [] })}><option value=''>All families</option>{tree.families.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}</SelectField>}
            {tree.items.length > 12 && <Field label={`Find the ${word.toLowerCase()}`} value={find} onChange={(e) => setFind(e.target.value)} />}
            <SelectField label={`${word}${entryOptional ? '' : ' *'}`} value={value.itemCode} onChange={(e) => { const hit = tree.items.find((i) => i.code === e.target.value); setSpec(null); setPicking(pick && !!hit); onChange({ itemCode: e.target.value, familyCode: hit?.familyCode || (allowFamily ? value.familyCode : ''), attributes: {}, missing: [] }, hit?.name); }}>
                <option value=''>Choose</option>{list.map((i) => <option key={i.code} value={i.code}>{i.name}</option>)}
            </SelectField>
            {value.itemCode && !spec && <Spinner />}
            {pick && spec && <Button variant='secondary' className='w-full' onClick={() => setPicking(true)}><ListChecks aria-hidden className='h-4 w-4' /> {value.relevant ? `Attributes chosen: ${value.relevant.length}` : 'Choose the attributes'}</Button>}
            {pick && spec && picking && <AttributePicker name={tree.items.find((i) => i.code === value.itemCode)?.name ?? ''} attributes={spec.attributes} chosen={value.relevant ?? spec.attributes.filter((a) => !blank(value.attributes[a.code])).map((a) => a.code)} onClose={() => setPicking(false)} onSave={choose} />}
            {shown.map((a) => <AttrInput key={a.code} a={{ ...a, required: true }} value={value.attributes[a.code]} onChange={(v) => set(a.code, v)} />)}
            {others.length > 0 && <details><summary className='min-h-11 cursor-pointer py-2 text-sm text-brand'>More attributes ({others.length})</summary><div className='space-y-3'>{others.map((a) => <AttrInput key={a.code} a={a} value={value.attributes[a.code]} onChange={(v) => set(a.code, v)} />)}</div></details>}
        </div>
    );
}
