import { useEffect, useState } from 'react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import { Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import { AttrInput, type Attr } from './PurchaseRequirements';

// One line's asset class or service from the catalogue, with every attribute that entry asks for.

export interface EntryValue { itemCode: string; familyCode: string; attributes: Record<string, unknown>; /** What is still missing, for the line's own check. */ missing: string[] }
interface Tree { families: Array<{ code: string; name: string }>; items: Array<{ code: string; name: string; familyCode: string }> }
const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export default function CatalogueEntry({ kind, categoryCode, subcategoryCode, value, onChange, allowFamily = false }: { kind: 'asset' | 'service' | 'material'; categoryCode: string; subcategoryCode: string; value: EntryValue; onChange: (v: EntryValue, name?: string) => void; allowFamily?: boolean }) {
    const word = kind === 'asset' ? 'Asset class' : kind === 'material' ? 'Material' : 'Service';
    const [tree, setTree] = useState<Tree | null>(null), [spec, setSpec] = useState<{ code: string; attributes: Attr[] } | null>(null), [find, setFind] = useState(''), [problem, setProblem] = useState('');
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
    const missingOf = (attrs: Record<string, unknown>) => (spec?.attributes ?? []).filter((a) => a.required && blank(attrs[a.code])).map((a) => a.name);
    const need = !tree?.items.length ? [] : !value.itemCode ? (allowFamily ? [] : [word.toLowerCase()]) : spec ? missingOf(value.attributes) : value.missing;
    useEffect(() => { if (tree && need.join('|') !== value.missing.join('|')) onChange({ ...value, missing: need }); });
    if (!categoryCode || !subcategoryCode) return null;
    if (problem) return <Alert tone='error'>{problem}</Alert>;
    if (!tree) return <Spinner />;
    if (!tree.items.length) return <p className='text-sm text-soft'>The catalogue has no {word.toLowerCase()} here. Describe it in the technical specification.</p>;
    const q = find.trim().toLowerCase(), list = tree.items.filter((i) => (i.code === value.itemCode || !value.familyCode || !allowFamily || i.familyCode === value.familyCode) && (i.code === value.itemCode || !q || `${i.code} ${i.name}`.toLowerCase().includes(q))).slice(0, 200);
    const set = (code: string, v: unknown) => { const next = { ...value.attributes }; if (blank(v)) delete next[code]; else next[code] = v; onChange({ ...value, attributes: next, missing: missingOf(next) }); };
    const required = spec?.attributes.filter((a) => a.required) ?? [], optional = spec?.attributes.filter((a) => !a.required) ?? [];
    return (
        <div className='space-y-3 rounded-xl border border-line p-3'>
            {allowFamily && !!tree.families?.length && <SelectField label='Family' value={value.familyCode} onChange={(e) => onChange({ itemCode: '', familyCode: e.target.value, attributes: {}, missing: [] })}><option value=''>Choose when known</option>{tree.families.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}</SelectField>}
            {tree.items.length > 12 && <Field label={`Find the ${word.toLowerCase()}`} value={find} onChange={(e) => setFind(e.target.value)} />}
            <SelectField label={`${word}${allowFamily ? ' (optional for an estimate)' : ' *'}`} value={value.itemCode} onChange={(e) => { const hit = tree.items.find((i) => i.code === e.target.value); setSpec(null); onChange({ itemCode: e.target.value, familyCode: hit?.familyCode || (allowFamily ? value.familyCode : ''), attributes: {}, missing: [] }, hit?.name); }}>
                <option value=''>Choose</option>{list.map((i) => <option key={i.code} value={i.code}>{i.name}</option>)}
            </SelectField>
            {value.itemCode && !spec && <Spinner />}
            {required.map((a) => <AttrInput key={a.code} a={a} value={value.attributes[a.code]} onChange={(v) => set(a.code, v)} />)}
            {optional.length > 0 && <details><summary className='min-h-11 cursor-pointer py-2 text-sm text-brand'>More attributes ({optional.length})</summary><div className='space-y-3'>{optional.map((a) => <AttrInput key={a.code} a={a} value={value.attributes[a.code]} onChange={(v) => set(a.code, v)} />)}</div></details>}
        </div>
    );
}
