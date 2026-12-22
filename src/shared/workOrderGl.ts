export type WorkOrderAccount={code:string;name:string;category:string;subcategory:string;group:string};

// Local charts may retain older labels for the same heading. Only consolidate
// display paths. Account codes, descriptions and posting permissions stay intact.
export function workOrderGlHierarchy(accounts:WorkOrderAccount[]){
    const labels=new Map<string,string>();
    function heading(parent:string[],raw:string){
        const clean=raw.trim().replace(/\s+/g,' ')||'Other';
        const name=/^Operating Expenses(?:\s*\(OPEX\))?$/i.test(clean)?'Operating Expenses (OPEX)':
            /^Cost of Sales(?:\s*\(COGS\))?\s*&\s*Direct Costs$/i.test(clean)?'Cost of Sales (COGS) & Direct Costs':clean;
        const key=JSON.stringify([...parent,name.toLowerCase()]);
        if(!labels.has(key))labels.set(key,name);
        return labels.get(key)!;
    }
    return accounts.map(account=>{
        const category=heading([],account.category);
        const subcategory=heading([category],account.subcategory);
        const group=heading([category,subcategory],account.group);
        return {...account,category,subcategory,group};
    });
}
