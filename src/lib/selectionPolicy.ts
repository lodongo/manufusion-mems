/** Pure selection policies shared by native and React select adapters. */
export type SelectionOption = { value: string; label: string; group?: string; disabled: boolean };
export function filterSelectionOptions(options: readonly SelectionOption[], query: string): SelectionOption[] {
    const q=query.trim().toLowerCase();
    return options.filter(o=>!q||(o.label+' '+o.value+' '+(o.group??'')).toLowerCase().includes(q));
}
export function confirmableOption(options: readonly SelectionOption[], value: string|null): SelectionOption|undefined {
    return value===null?undefined:options.find(o=>o.value===value&&!o.disabled);
}
export function canEnhanceSingleSelect(state: {connected:boolean;disabled:boolean;multiple:boolean;size:number;native:boolean}):boolean {
    return state.connected&&!state.disabled&&!state.multiple&&state.size<=1&&!state.native;
}

/** Add/remove only eligible shown values; retain unrelated choices and their order. */
export function changeShownSelection(selected:readonly string[],shown:readonly SelectionOption[],checked:boolean):string[]{
    const eligible=new Set(shown.filter(o=>!o.disabled).map(o=>o.value));
    return checked?[...new Set([...selected,...eligible])]:selected.filter(v=>!eligible.has(v));
}
export function validateMultiSelection(selected:readonly string[],initial:readonly string[],options:readonly SelectionOption[]):string[]{
    const original=new Set(initial);
    const valid=new Set(options.filter(o=>!o.disabled).map(o=>o.value));
    // Unavailable existing values may remain or be explicitly removed, never newly added.
    return [...new Set(selected)].filter(v=>original.has(v)||valid.has(v));
}
