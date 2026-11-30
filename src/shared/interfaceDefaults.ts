/** Presentation-only defaults, shared by the server and client. */
export type InterfacePreferences={tableDensity:'standard'|'compact';initialRows:30|60|120;tableTools:'auto'|'compact'};
export const INTERFACE_DEFAULTS:Readonly<InterfacePreferences>=Object.freeze({tableDensity:'standard',initialRows:60,tableTools:'auto'});
export function normalizeInterfacePreferences(value:unknown,fallback:Readonly<InterfacePreferences>=INTERFACE_DEFAULTS):InterfacePreferences{
    const p=value&&typeof value==='object'&&!Array.isArray(value)?value as Partial<InterfacePreferences>:{};
    return {
        tableDensity:p.tableDensity==='standard'||p.tableDensity==='compact'?p.tableDensity:fallback.tableDensity,
        initialRows:p.initialRows===30||p.initialRows===60||p.initialRows===120?p.initialRows:fallback.initialRows,
        tableTools:p.tableTools==='auto'||p.tableTools==='compact'?p.tableTools:fallback.tableTools
    };
}
