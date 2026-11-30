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
