import { useMemo, useState } from 'react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import MultiSelectField from '../../components/MultiSelectField';
import { Button, TextArea } from '../../admin/kit';
import { Panel } from '../astPlanning/common';
import type { Project, Reference } from './types';

// Bucket list entry: the original idea only, without technical specifications or a business case.

export default function IdeaForm({ refData, project, onDone, onCancel }: { refData: Reference; project?: Project; onDone: (id: string) => void; onCancel: () => void }) {
    const [f, setF] = useState({
        name: project?.name ?? '', nodeId: project?.nodeId ?? '', assetGroup: project?.assetGroup ?? '', assetCategory: project?.assetCategory ?? '',
        projectType: project?.projectType ?? '', impact: project?.impact ?? '', benefitTypes: project?.benefitTypes ?? [] as string[],
        description: project?.description ?? '', benefits: project?.benefits ?? '', estimate: project ? String(project.estimate) : '',
        desiredYear: String(project?.desiredYear ?? refData.thisYear + 1), replacesAsset: project?.replacesAsset ?? '', notes: project?.notes ?? '',
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
    const typeGroups = useMemo(() => refData.types.filter((t) => !t.category), [refData]);
    const cats = refData.categories.filter((c) => c.groupCode === f.assetGroup);
    const chosenType = refData.types.find((t) => t.code === f.projectType);
    const chosenImpact = refData.impacts.find((t) => t.code === f.impact);
    const problems = [
        f.name.trim().length < 5 && 'project name (5+ characters)',
        !f.nodeId && 'cost center',
        !f.assetGroup && 'asset type',
        !f.projectType && 'project type',
        !f.impact && 'impact',
        f.description.trim().length < 30 && 'description (30+ characters)',
        f.benefits.trim().length < 20 && 'potential benefits (20+ characters)',
        (f.estimate === '' || !(Number(f.estimate) >= 0)) && 'rough cost estimate',
        !(Number(f.desiredYear) >= refData.thisYear) && `desired year (${refData.thisYear} or later)`,
        f.replacesAsset && !/^AST-\d{6}$/.test(f.replacesAsset.trim()) && 'asset tag in the form AST-000123',
    ].filter(Boolean) as string[];
    const save = async () => {
        setError('');
        if (problems.length) return setError(`Still needed: ${problems.join(', ')}.`);
        setBusy(true);
        try {
            const r = await callBackend<{ id: string }>('/api/org/ast/projects/save-idea', { id: project?.id ?? '', idea: { ...f, name: f.name.trim(), description: f.description.trim(), benefits: f.benefits.trim(), notes: f.notes.trim(), replacesAsset: f.replacesAsset.trim().toUpperCase(), estimate: Number(f.estimate), desiredYear: Number(f.desiredYear) } });
            onDone(r.id);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        {!refData.metadataLoaded && <Alert tone='info'>The MEMS default project lists are in use until MEMS admin loads them under Asset Management metadata.</Alert>}
        <Panel title={project ? `Edit ${project.id}` : 'Log a project idea'} note='The original idea only. Technical specifications and the business case come in technical review.'>
            <Field id='prj-name' label='Project name' maxLength={120} value={f.name} onChange={(e) => set('name', e.target.value)} />
            <SelectField id='prj-cc' label='Cost center' value={f.nodeId} onChange={(e) => set('nodeId', e.target.value)} hint={refData.costCenters.length ? undefined : 'No cost centers in your scope.'}>
                <option value=''>Choose…</option>
                {refData.costCenters.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
            </SelectField>
            <SelectField id='prj-group' label='Asset type' value={f.assetGroup} onChange={(e) => setF((x) => ({ ...x, assetGroup: e.target.value, assetCategory: '' }))} hint={refData.groups.length ? 'Broad asset group from the asset catalog.' : 'Load the asset catalog first.'}>
                <option value=''>Choose…</option>
                {refData.groups.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
            </SelectField>
            {cats.length > 0 && <SelectField id='prj-cat' label='Asset category (optional)' value={f.assetCategory} onChange={(e) => set('assetCategory', e.target.value)}>
                <option value=''>Any in this group</option>
                {cats.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </SelectField>}
            <SelectField id='prj-type' label='Project type (capex classification)' value={f.projectType} onChange={(e) => set('projectType', e.target.value)} hint={chosenType?.description}>
                <option value=''>Choose…</option>
                {typeGroups.map((g) => <optgroup key={g.code} label={g.label}>{refData.types.filter((t) => t.category === g.code).map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</optgroup>)}
            </SelectField>
            <SelectField id='prj-impact' label='Impact' value={f.impact} onChange={(e) => set('impact', e.target.value)} hint={chosenImpact?.description}>
                <option value=''>Choose…</option>
                {refData.impacts.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </SelectField>
        </Panel>
        <Panel title='The idea'>
            <TextArea id='prj-desc' label='Description' rows={5} maxLength={3000} value={f.description} onChange={(e) => set('description', e.target.value)} hint='What you want to do and why: the problem or opportunity in plain words.' />
            <TextArea id='prj-ben' label='Potential benefits' rows={4} maxLength={2000} value={f.benefits} onChange={(e) => set('benefits', e.target.value)} hint='What improves and roughly by how much, if known.' />
            <MultiSelectField label='Benefit types (optional)' options={refData.benefits.map((b) => ({ value: b.code, label: b.label, disabled: false }))} value={f.benefitTypes} onChange={(v) => set('benefitTypes', v)} />
        </Panel>
        <Panel title='Basic information'>
            <Field id='prj-est' label={`Rough cost estimate (${refData.currency})`} type='number' inputMode='decimal' min={0} value={f.estimate} onChange={(e) => set('estimate', e.target.value)} hint='Order of magnitude only; it is refined in technical review.' />
            <Field id='prj-year' label='Year you would like it done' type='number' inputMode='numeric' min={refData.thisYear} value={f.desiredYear} onChange={(e) => set('desiredYear', e.target.value)} />
            <Field id='prj-asset' label='Asset it replaces (optional)' placeholder='AST-000123' value={f.replacesAsset} onChange={(e) => set('replacesAsset', e.target.value)} />
            <TextArea id='prj-notes' label='Other information (optional)' rows={3} maxLength={1000} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
