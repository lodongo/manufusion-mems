import { Children, Fragment, isValidElement, useId, useMemo, useState, type ChangeEvent, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import SelectionSheet, { type SelectionOption } from './SelectionSheet';
import { confirmableOption } from '../lib/selectionPolicy';

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
    label: string;
    id?: string;
    hint?: string;
    error?: string;
    children: ReactNode;
    hideLabel?: boolean;
};

function textOf(value: ReactNode): string {
    if (value === null || value === undefined || typeof value === 'boolean') return '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(textOf).join('');
    if (isValidElement(value)) return textOf((value.props as { children?: ReactNode }).children);
    return '';
}

function extractOptions(children: ReactNode, group = '', groupDisabled = false): SelectionOption[] {
    const values: SelectionOption[] = [];
    Children.forEach(children, (child) => {
        if (!isValidElement(child)) return;
        const p = child.props as { children?: ReactNode; value?: string | number; label?: string; disabled?: boolean };
        if (child.type === 'option') values.push({
            value: p.value === undefined ? textOf(p.children) : String(p.value),
            label: p.label ?? textOf(p.children), disabled: groupDisabled || !!p.disabled, group,
        });
        else if (child.type === Fragment) values.push(...extractOptions(p.children, group, groupDisabled));
        else if (child.type === 'optgroup') values.push(...extractOptions(p.children, p.label ?? group, groupDisabled || !!p.disabled));
    });
    return values;
}

/** Shared staged single-select. Multiple and list-style selects retain native semantics. */
export default function SearchableSelect({ label, id: providedId, hint, error, children, value, defaultValue, name, onChange, disabled, required, hideLabel, className = '', multiple, size, form, ...rest }: Props) {
    const generatedId = useId();
    const id = providedId || generatedId;
    const options = useMemo(() => extractOptions(children), [children]);
    const [open, setOpen] = useState(false);
    const [internal, setInternal] = useState(defaultValue === undefined ? '' : String(defaultValue));
    const selectedValue = value === undefined ? internal : String(value);
    const current = options.find(o=>o.value===selectedValue);
    const describedBy = [rest['aria-describedby'], error||hint?id+'-note':undefined].filter(Boolean).join(' ') || undefined;
    const choose = (v: string) => {
        if (disabled || !confirmableOption(options,v)) return;
        if (value === undefined) setInternal(v);
        // Preserve the established SelectField change-event contract.
        onChange?.({ target: { value:v,name,id }, currentTarget: { value:v,name,id } } as unknown as ChangeEvent<HTMLSelectElement>);
        setOpen(false);
    };
    return <div className={`block min-w-0 ${className}`}>
        <label htmlFor={id} className={hideLabel?'sr-only':'mb-1 block text-sm text-soft'}>{label}{required&&!label.trim().endsWith('*')?' *':''}</label>
        {multiple || (size??0)>1 ? <select {...rest} data-native-select id={id} form={form} name={name} multiple={multiple} size={size} value={value} defaultValue={defaultValue} disabled={disabled} required={required} onChange={onChange} aria-describedby={describedBy} aria-invalid={error?true:rest['aria-invalid']} className='min-h-12 w-full rounded-xl border border-line bg-panel px-3 text-base text-ink focus:border-brand disabled:opacity-50'>{children}</select> : <>
            <input type='hidden' name={name} form={form} disabled={disabled} value={selectedValue}/>
            <button type='button' id={id} disabled={disabled} aria-required={required} aria-invalid={error?true:rest['aria-invalid']} aria-label={rest['aria-label']} aria-describedby={describedBy} aria-haspopup='dialog' aria-expanded={open}
                onClick={()=>setOpen(true)} className={`flex min-h-12 w-full items-center gap-2 rounded-xl border bg-panel px-3 text-left text-base text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${error?'border-red-500/70':'border-line focus:border-brand'}`}>
                <span className={`min-w-0 flex-1 truncate ${!selectedValue?'text-muted':''}`}>{current?.label || (selectedValue?'Selection unavailable — choose again':options.find(o=>!o.value)?.label||'Choose...')}</span>
                <ChevronDown aria-hidden className='h-5 w-5 shrink-0 text-muted'/>
            </button>
            {open&&!disabled&&<SelectionSheet key={selectedValue} title={label} options={options} selected={selectedValue} onConfirm={choose} onCancel={()=>setOpen(false)}/>}
        </>}
        {(error||hint)&&<span id={id+'-note'} role={error?'alert':undefined} className={`mt-1 block text-xs ${error?'text-red-500':'text-muted'}`}>{error||hint}</span>}
    </div>;
}
