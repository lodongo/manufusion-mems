import { useMemo, useState } from 'react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { Panel } from '../astPlanning/common';
import { BenefitsEditor, CostCenterPicker, benefitProblems, blankBenefit, fromDraft, toDraft, type BenefitDraft } from './Pickers';
import { projectCall, usable, type Project, type Reference } from './types';

// Bucket list entry: the original idea and its benefit points. No technical specifications or business case.

export default function IdeaForm({ refData, project, onDone, onCancel, override }: { refData: Reference; project?: Project; onDone: (id: string) => void; onCancel: () => void; override?: boolean }) {
    const L = refData.lists;
    const [f, setF] = useState({
        name: project?.name ?? '', nodeId: project?.nodeId ?? '', assetGroup: project?.assetGroup ?? '', assetCategory: project?.assetCategory ?? '',
        projectType: project?.projectType ?? '', impact: project?.impact ?? '', description: project?.description ?? '', estimate: project ? String(project.estimate) : '',
        desiredYear: String(project?.desiredYear ?? refData.thisYear + 1), replacesAsset: project?.replacesAsset ?? '', notes: project?.notes ?? '',
    });
    const [benefits, setBenefits] = useState<BenefitDraft[]>(project?.benefits?.length ? project.benefits.map(toDraft) : [blankBenefit()]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
    const typeGroups = useMemo(() => L.projectTypes.filter((t) => !t.category), [L]);
    const cats = refData.categories.filter((c) => c.groupCode === f.assetGroup);
    const chosenType = L.projectTypes.find((t) => t.code === f.projectType);
    const chosenImpact = L.projectImpacts.find((t) => t.code === f.impact);
    const problems = [
        f.name.trim().length < 5 && 'project name (5+ characters)', !f.nodeId && 'cost center', !f.assetGroup && 'asset type', !f.projectType && 'project type', !f.impact && 'impact',
        f.description.trim().length < 30 && 'description (30+ characters)', (f.estimate === '' || !(Number(f.estimate) >= 0)) && 'rough cost estimate',
        !(Number(f.desiredYear) >= refData.thisYear) && `desired year (${refData.thisYear} or later)`, f.replacesAsset && !/^AST-\d{6}$/i.test(f.replacesAsset.trim()) && 'asset tag like AST-000123',
        ...benefitProblems(benefits),
    ].filter(Boolean) as string[];
    const save = async () => {
        setError('');
        if (problems.length) return setError(`Still needed: ${problems.join(', ')}.`);
        setBusy(true);
        try {
            const r = await projectCall<{ id: string }>('save-idea', { id: project?.id ?? '', benefits: benefits.map(fromDraft),
                idea: { ...f, name: f.name.trim(), description: f.description.trim(), notes: f.notes.trim(), replacesAsset: f.replacesAsset.trim().toUpperCase(), estimate: Number(f.estimate), desiredYear: Number(f.desiredYear) } });
            onDone(r.id);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        {!refData.metadataLoaded && <Alert tone='info'>Some project lists use the MEMS defaults until MEMS admin loads them under Asset Management metadata.</Alert>}
        <Panel title={project ? `Edit ${project.id}` : 'Log an idea'} note='The original idea only. Technical specifications, costs and the business case come in the appraisal stages.'>
            <Field id='prj-name' label='Project name' maxLength={120} value={f.name} onChange={(e) => set('name', e.target.value)} />
            <CostCenterPicker nodes={refData.nodes} value={f.nodeId} onChange={(id) => set('nodeId', id)} />
            <SelectField id='prj-group' label='Asset type' value={f.assetGroup} onChange={(e) => setF((x) => ({ ...x, assetGroup: e.target.value, assetCategory: '' }))} hint={refData.groups.length ? 'Broad asset group from the asset catalog.' : 'Load the asset catalog first.'}>
                <option value=''>Choose…</option>{refData.groups.map((g) => <option key={g.code} value={g.code}>{g.code} · {g.name}</option>)}
            </SelectField>
            {cats.length > 0 && <SelectField id='prj-cat' label='Asset category (optional)' value={f.assetCategory} onChange={(e) => set('assetCategory', e.target.value)}>
                <option value=''>Any in this group</option>{cats.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </SelectField>}
            <SelectField id='prj-type' label='Project type (capex classification)' value={f.projectType} onChange={(e) => set('projectType', e.target.value)} hint={chosenType?.description}>
                <option value=''>Choose…</option>
                {typeGroups.map((g) => <optgroup key={g.code} label={`${g.code} · ${g.label}`}>{usable(L.projectTypes).filter((t) => t.category === g.code).map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}</optgroup>)}
            </SelectField>
            <SelectField id='prj-impact' label='Impact' value={f.impact} onChange={(e) => set('impact', e.target.value)} hint={chosenImpact?.description}>
                <option value=''>Choose…</option>{usable(L.projectImpacts).map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}
            </SelectField>
            <TextArea id='prj-desc' label='Description' rows={5} maxLength={3000} value={f.description} onChange={(e) => set('description', e.target.value)} hint='What you want to do and why: the problem or opportunity in plain words.' />
        </Panel>
        <Panel title='Benefit points' note='One point per benefit. Each is verified independently later, with evidence and the measured value.'>
            <BenefitsEditor refData={refData} value={benefits} onChange={setBenefits} />
        </Panel>
        <Panel title='Basic information'>
            <Field id='prj-est' label={`Rough cost estimate (${refData.currency})`} type='number' inputMode='decimal' min={0} value={f.estimate} onChange={(e) => set('estimate', e.target.value)} hint='Order of magnitude only; it is refined in technical review.' />
            <Field id='prj-year' label='Year you would like it done' type='number' inputMode='numeric' min={refData.thisYear} value={f.desiredYear} onChange={(e) => set('desiredYear', e.target.value)} />
            <Field id='prj-asset' label='Asset it replaces (optional)' placeholder='AST-000123' value={f.replacesAsset} onChange={(e) => set('replacesAsset', e.target.value)} />
            <TextArea id='prj-notes' label='Other information (optional)' rows={3} maxLength={1000} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={override} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
