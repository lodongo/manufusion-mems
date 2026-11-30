/** Stable multi-column sort with one key extraction per row and active column. */
export type Comparable=string|number;
export type SortKey<T>={read:(row:T)=>Comparable;direction:1|-1;expensive?:boolean};
export function sortByCachedKeys<T>(rows:readonly T[],keys:readonly SortKey<T>[]):T[]{
    if(!keys.length)return [...rows];
    const decorated=rows.map(row=>({row,values:keys.map(key=>key.read(row))}));
    decorated.sort((a,b)=>{
        for(let i=0;i<keys.length;i++){
            const x=a.values[i],y=b.values[i],dir=keys[i].direction;
            if(x<y)return -dir;
            if(x>y)return dir;
        }
        return 0; // modern JavaScript stable sort retains the original relative order
    });
    return decorated.map(entry=>entry.row);
}

/** Avoid decoration/allocation overhead for inexpensive values; cache only when a
 * column is explicitly marked costly (e.g. parsing dates or evaluating a formula). */
export function sortTableRows<T>(rows:readonly T[],keys:readonly SortKey<T>[]):T[]{
    if(!keys.length)return [...rows];
    if(rows.length>=1000&&keys.some(k=>k.expensive))return sortByCachedKeys(rows,keys);
    return [...rows].sort((a,b)=>{
        for(const key of keys){
            const x=key.read(a),y=key.read(b);
            if(x<y)return -key.direction;
            if(x>y)return key.direction;
        }
        return 0;
    });
}

export const LARGE_TABLE_PAGE_THRESHOLD=2000;
/** Keep client data/filtered totals untouched. Bound only the visible ungrouped row DOM. */
export function tableRenderWindow(count:number,grouped:boolean,batch:number,limit:number,requestedPage:number){
    const size=Math.max(1,Math.floor(batch));
    const paged=!grouped&&count>=LARGE_TABLE_PAGE_THRESHOLD;
    const pages=paged?Math.max(1,Math.ceil(count/size)):1;
    const page=paged?Math.max(0,Math.min(pages-1,Math.floor(requestedPage))):0;
    const start=paged?page*size:0;
    const end=Math.min(count,paged?start+size:limit);
    return {paged,pages,page,start,end};
}
