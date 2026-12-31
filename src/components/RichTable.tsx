import { sortTableRows, tableRenderWindow, type SortKey } from '../lib/tablePerformance';
import { useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useModalLifecycle } from './useModalLifecycle';
import { useCompactWorkspace } from './useWorkspaceLayout';
import { useInterfacePreferences, COMPACT_WORKSPACE_WIDTH } from '../lib/interfacePreferences';
import { ArrowDown, ArrowUp, ArrowUpDown, BookmarkPlus, ChevronDown, ChevronRight, ChevronUp, Columns3, Download, Eye, EyeOff, Filter, Layers, Menu, Pin, PinOff, Plus, RotateCcw, Search, Sigma, Trash2, X } from 'lucide-react';
import { FUNCTIONS, FormulaError, QUICK, evaluate, parseFormula, toNumber } from '../lib/tableFormula';
import { MAX_GROUP_LEVELS, aggregate, allPaths, buildGroups, detectValueColumns, flatten, fmtNumber, type Agg, type FlatItem } from '../lib/tableGroups';
import { buildXlsx, downloadBlob, type Cell } from '../lib/xlsx';
import { firebaseAuth } from '../firebase';
import { callBackend } from '../lib/backend';
import { flush, track } from '../lib/audit';
import { cycleTableSort, normalizeTableSorts, normalizeColumnWidths, normalizePinnedColumns, orderPinnedColumns, activePinnedOffsets, MAX_PIN_COLUMNS, MAX_TABLE_SORTS, MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH, MAX_PIN_WIDTH, type TableSort } from '../shared/tableLayout';

// Rich data table used everywhere MEMS shows records:
// global search, criteria filters, sortable columns, show/hide/reorder columns, group by up to four levels with sum,
// average and count of value columns (detected automatically), formula columns, Excel download, saved templates,
// lazy rendering and an always-visible action bar.
// A screen can pass menuTop to fold its own choices (warehouse, refresh, status ...) into the same single menu button as the
// table tools, so the page needs no header or toolbar of its own and the table gets the whole screen.
// The table body scrolls inside its own frame so the page itself never scrolls.

export interface Column<T> {
    key: string;
    label: string;
    type?: 'text' | 'number' | 'date';
    /** Value used for search, filters, sorting and Excel. */
    value: (row: T) => string | number | null | undefined;
    /** Optional custom cell rendering. */
    render?: (row: T) => ReactNode;
    /** Hidden until the user adds it from the column manager. */
    hidden?: boolean;
    /** A number that means nothing when added up (a score, a level): left out of the totals chosen by default. */
    noTotal?: boolean;
    className?: string;
}

type Op = 'contains' | 'not_contains' | 'eq' | 'neq' | 'starts' | 'ends' | 'lt' | 'lte' | 'gt' | 'gte' | 'between' | 'in' | 'empty' | 'not_empty';

interface Criterion {
    col: string;
    op: Op;
    value: string;
    value2?: string;
}

interface Formula {
    key: string;
    label: string;
    expr: string;
}

interface View {
    order: string[];
    hidden: string[];
    sort: TableSort | null;
    sorts?: TableSort[];
    widths?: Record<string, number>;
    pinned?: string | null;
    pins?: string[];
    criteria: Criterion[];
    /** Group-by columns, outermost first (up to four). */
    groupBy?: string[];
    /** Columns to sum and average; null means detected automatically. */
    valueCols?: string[] | null;
    formulas?: Formula[];
}
const MAX_FORMULAS = 6;

interface Template extends View {
    name: string;
}

interface CloudTemplate {
    id: string;
    tableId: string;
    name: string;
    title: string;
    route: string;
    tabKey?: string;
    view: View;
    updatedAt?: string;
}

const OPS: Array<{ op: Op; label: string; needs: 0 | 1 | 2 }> = [
    { op: 'contains', label: 'Contains', needs: 1 },
    { op: 'not_contains', label: 'Does not contain', needs: 1 },
    { op: 'eq', label: 'Equals', needs: 1 },
    { op: 'neq', label: 'Not equal to', needs: 1 },
    { op: 'starts', label: 'Starts with', needs: 1 },
    { op: 'ends', label: 'Ends with', needs: 1 },
    { op: 'lt', label: 'Less than', needs: 1 },
    { op: 'lte', label: 'Less than or equal', needs: 1 },
    { op: 'gt', label: 'Greater than', needs: 1 },
    { op: 'gte', label: 'Greater than or equal', needs: 1 },
    { op: 'between', label: 'Between', needs: 2 },
    { op: 'in', label: 'In list (comma separated)', needs: 1 },
    { op: 'empty', label: 'Is empty', needs: 0 },
    { op: 'not_empty', label: 'Is not empty', needs: 0 },
];

const store = {
    get<T>(key: string, fallback: T): T {
        try {
            const raw = localStorage.getItem(key);
            return raw ? (JSON.parse(raw) as T) : fallback;
        } catch {
            return fallback;
        }
    },
    set(key: string, value: unknown) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            /* storage unavailable: templates simply are not kept */
        }
    },
};

function toComparable(v: string | number | null | undefined, type: Column<unknown>['type']): number | string {
    if (v === null || v === undefined) return '';
    if (type === 'number') return typeof v === 'number' ? v : Number(String(v).replace(/,/g, '')) || 0;
    if (type === 'date') {
        const t = Date.parse(String(v));
        return Number.isNaN(t) ? String(v) : t;
    }
    return String(v).toLowerCase();
}

function matches(raw: string | number | null | undefined, c: Criterion, type: Column<unknown>['type']): boolean {
    const text = raw === null || raw === undefined ? '' : String(raw);
    const lower = text.toLowerCase();
    const q = c.value.trim().toLowerCase();
    const num = (s: string) => (type === 'date' ? Date.parse(s) : Number(s.replace(/,/g, '')));
    const left = type === 'date' ? Date.parse(text) : typeof raw === 'number' ? raw : Number(text.replace(/,/g, ''));
    switch (c.op) {
        case 'contains':
            return lower.includes(q);
        case 'not_contains':
            return !lower.includes(q);
        case 'eq':
            return lower === q;
        case 'neq':
            return lower !== q;
        case 'starts':
            return lower.startsWith(q);
        case 'ends':
            return lower.endsWith(q);
        case 'lt':
        case 'lte':
        case 'gt':
        case 'gte': {
            const right = num(c.value);
            if (Number.isNaN(left) || Number.isNaN(right)) {
                if (c.op === 'lt') return lower < q;
                if (c.op === 'lte') return lower <= q;
                if (c.op === 'gt') return lower > q;
                return lower >= q;
            }
            if (c.op === 'lt') return left < right;
            if (c.op === 'lte') return left <= right;
            if (c.op === 'gt') return left > right;
            return left >= right;
        }
        case 'between': {
            const a = num(c.value);
            const b = num(c.value2 ?? '');
            if (Number.isNaN(left) || Number.isNaN(a) || Number.isNaN(b)) return false;
            return left >= Math.min(a, b) && left <= Math.max(a, b);
        }
        case 'in':
            return q
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .includes(lower);
        case 'empty':
            return text.trim() === '';
        case 'not_empty':
            return text.trim() !== '';
        default:
            return true;
    }
}

export default function RichTable<T>({
    id,
    title,
    tabKey,
    columns,
    rows,
    rowKey,
    onRowClick,
    actions,
    empty = 'Nothing to show.',
    fileName,
    height = 'h-[calc(100dvh-12rem)]',
    rowClassName,
    allowExport = true,
    menuTop,
    menuTitle = 'Menu',
    menuOpen,
    onMenuOpenChange,
    hideMenuButton = false,
    selection,
    mobileRecordFields,
}: {
    /** Unique id used to remember templates for this table. */
    id: string;
    title?: string;
    /** Visible tab within the page, persisted with personal table views. */
    tabKey?: string;
    columns: Array<Column<T>>;
    rows: T[];
    rowKey: (row: T) => string;
    onRowClick?: (row: T) => void;
    /** Extra buttons shown in the action bar (e.g. Add). */
    actions?: ReactNode;
    empty?: string;
    fileName?: string;
    height?: string;
    rowClassName?: (row: T) => string;
    /** Set false when data export is restricted pending a server-audited export handler. */
    allowExport?: boolean;
    /** Screen choices shown at the top of the one menu (above the table tools). Receives a function that closes the menu. */
    menuTop?: (close: () => void) => ReactNode;
    /** Name of the one menu when menuTop is used. */
    menuTitle?: string;
    /** Let the screen open and close the one menu from its own button (use with hideMenuButton). */
    menuOpen?: boolean;
    onMenuOpenChange?: (open: boolean) => void;
    /** The screen shows the menu button itself, so the search box takes the whole width. */
    hideMenuButton?: boolean;
    /** Opt-in record summary on narrow screens. Uses existing visible columns, renderers and filtered rows. */
    mobileRecordFields?: readonly string[];
    /** Explicitly opt in. Caller owns eligibility, selected keys and all business actions. */
    selection?: { keys: readonly string[]; onChange: (keys:string[])=>void; canSelect:(row:T)=>boolean; disabled?:boolean };
}) {
    // Keep device templates isolated by the authenticated account. Older browser-only
    // templates are available to import explicitly rather than silently assigning
    // another person's saved filters to the current user on a shared device.
    const ownerUid = firebaseAuth.currentUser?.uid || 'public';
    const interfacePrefs=useInterfacePreferences(ownerUid);
    const PAGE=interfacePrefs.initialRows;
    const dense=interfacePrefs.tableDensity==='compact';
    const storeKey = `mems.table.${ownerUid}.${id}`;
    const legacyKey = `mems.table.${id}`;
    const route = window.location.hash.replace(/^#\/?/, '');
    // One menu button for everything (screen choices and table tools), on phones and on larger screens.
    const unified = !!menuTop;
    const canSync = !!firebaseAuth.currentUser && /^organization_(home|admin)\/[A-Za-z0-9_/-]{1,145}$/.test(route);
    const defaults = useMemo<View>(() => ({ order: columns.map((c) => c.key), hidden: columns.filter((c) => c.hidden).map((c) => c.key), sort: null, criteria: [], groupBy: [], valueCols: null, formulas: [], widths: {}, pinned: null }), [columns]);
    const [view, setView] = useState<View>(() => {
        const saved = store.get<View | null>(`${storeKey}.current`, null);
        return saved ? { ...defaults, ...saved } : defaults;
    });
    const [templates, setTemplates] = useState<Template[]>(() => store.get<Template[]>(`${storeKey}.templates`, []));
    const [legacyTemplates] = useState<Template[]>(() => store.get<Template[]>(`${legacyKey}.templates`, []));
    const [cloudTemplates, setCloudTemplates] = useState<CloudTemplate[]>([]);
    const [syncBusy, setSyncBusy] = useState('');
    const [templateInfo, setTemplateInfo] = useState('');
    const [templateName, setTemplateName] = useState('');
    const [templateError, setTemplateError] = useState('');
    const [search, setSearch] = useState('');
    const [panel, setPanel] = useState<'' | 'filters' | 'columns' | 'templates' | 'group' | 'formulas' | 'sort'>('');
    const [toolsOpenLocal, setToolsOpenLocal] = useState(false);
    const mobileToolsOpen = menuOpen ?? toolsOpenLocal;
    const setMobileToolsOpen = (open: boolean) => {
        if (menuOpen === undefined) setToolsOpenLocal(open);
        onMenuOpenChange?.(open);
    };
    const [mobileSnapshot, setMobileSnapshot] = useState<View | null>(null);
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
    const [limit, setLimit] = useState<number>(PAGE);
    const [pageIndex,setPageIndex]=useState(0);
    const scroller = useRef<HTMLDivElement>(null);
    const frame = useRef<HTMLDivElement>(null);
    const toolsPanel = useRef<HTMLElement>(null);
    const toolsClose = useRef<HTMLButtonElement>(null);
    const narrow = useCompactWorkspace(frame,COMPACT_WORKSPACE_WIDTH);
    const compact = narrow||interfacePrefs.tableTools==='compact';
    const [preferTable,setPreferTable]=useState(false);
    const recordMode=!!mobileRecordFields?.length&&narrow&&!preferTable&&!(view.groupBy??[]).length&&!selection;
    const [resizePreview,setResizePreview]=useState<{key:string;width:number}|null>(null);
    const resizeStart=useRef<{key:string;x:number;width:number;latest:number}|null>(null);

    // Formula columns: parsed once, evaluated per row against the base columns (never against other formulas).
    const baseByKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
    const formulaState = useMemo(() => {
        const resolve = (name: string) => {
            const n = name.trim().toLowerCase();
            return columns.find((c) => c.label.trim().toLowerCase() === n)?.key ?? (baseByKey.has(name.trim()) ? name.trim() : undefined);
        };
        return (view.formulas ?? []).slice(0, MAX_FORMULAS).map((f) => {
            try {
                return { f, parsed: parseFormula(f.expr, resolve), error: '' };
            } catch (e) {
                return { f, parsed: null, error: e instanceof FormulaError ? e.message : 'The formula is not valid.' };
            }
        });
    }, [view.formulas, columns, baseByKey]);
    const formulaColumns = useMemo<Array<Column<T>>>(
        () =>
            formulaState.map(({ f, parsed }) => ({
                key: f.key,
                label: f.label,
                type: 'number' as const,
                value: (r: T) => (parsed ? evaluate(parsed.node, (k) => toNumber(baseByKey.get(k)?.value(r))) : null),
                render: (r: T) => {
                    const v = parsed ? evaluate(parsed.node, (k) => toNumber(baseByKey.get(k)?.value(r))) : null;
                    return <span className='tabular-nums'>{fmtNumber(v)}</span>;
                },
            })),
        [formulaState, baseByKey],
    );
    const allColumns = useMemo(() => [...columns, ...formulaColumns], [columns, formulaColumns]);

    // Keep the view consistent with the current column set (new columns appear, removed ones drop out).
    const byKey = useMemo(() => new Map(allColumns.map((c) => [c.key, c])), [allColumns]);
    const order = useMemo(() => {
        const known = view.order.filter((k) => byKey.has(k));
        return [...known, ...allColumns.map((c) => c.key).filter((k) => !known.includes(k))];
    }, [view.order, byKey, allColumns]);
    const sorts = useMemo(()=>normalizeTableSorts(view.sorts,view.sort).filter(s=>byKey.has(s.col)),[view.sorts,view.sort,byKey]);
    const widths = useMemo(()=>normalizeColumnWidths(view.widths),[view.widths]);
    const available = useMemo(()=>order.filter(k=>!view.hidden.includes(k)),[order,view.hidden]);
    const pins=useMemo(()=>normalizePinnedColumns(view.pins,view.pinned),[view.pins,view.pinned]);
    const eligiblePins=useMemo(()=>pins.filter(k=>available.includes(k)).slice(0,Math.max(0,available.length-1)),[pins,available]);
    const visible = useMemo(()=>orderPinnedColumns(available,eligiblePins).map(k=>byKey.get(k) as Column<T>),[available,eligiblePins,byKey]);
    const [measured,setMeasured]=useState<{width:number;columns:Record<string,number>;leading:number}>({width:0,columns:{},leading:0});
    const pinSignature=JSON.stringify(eligiblePins);
    useEffect(()=>{
        const el=scroller.current;if(!el)return;
        const measure=()=>{
            const columns:Record<string,number>=Object.create(null);
            el.querySelectorAll<HTMLElement>('thead th[data-table-column]').forEach(th=>{const key=th.dataset.tableColumn;if(key)columns[key]=th.getBoundingClientRect().width;});
            const leading=el.querySelector('thead th[data-table-selection]')?.getBoundingClientRect().width??0;
            const next={width:el.clientWidth,columns,leading};
            setMeasured(old=>old.width===next.width&&old.leading===next.leading&&JSON.stringify(old.columns)===JSON.stringify(next.columns)?old:next);
        };
        measure();
        if(typeof ResizeObserver==='undefined'){window.addEventListener('resize',measure);return()=>window.removeEventListener('resize',measure);}
        const observer=new ResizeObserver(measure);observer.observe(el);
        el.querySelectorAll('thead th[data-table-column],thead th[data-table-selection]').forEach(th=>observer.observe(th));
        return()=>observer.disconnect();
    },[pinSignature,visible,rows.length,search,view.criteria,view.groupBy,!!selection,recordMode]);
    const offsets=activePinnedOffsets(eligiblePins,measured.columns,measured.width,narrow,selection?(measured.leading||measured.width):0);
    const freezeSelection=!!selection&&Object.keys(offsets).length>0;
    const selectionPinClass=freezeSelection?' sticky left-0 z-[6] mems-frozen-row-cell border-r border-line':'';
    const isPinned=(key:string)=>Object.prototype.hasOwnProperty.call(offsets,key);
    const updatePins=(next:string[])=>setView(v=>({...v,pins:next,pinned:next[0]??null}));
    const columnStyle = (key: string): CSSProperties => {
        const requested=resizePreview?.key===key?resizePreview.width:widths[key];
        const fixed = eligiblePins.includes(key) ? Math.min(requested ?? 160,MAX_PIN_WIDTH) : requested;
        return { ...(fixed ? {width:fixed,minWidth:fixed,maxWidth:fixed} : {}), ...(isPinned(key)?{position:'sticky',left:offsets[key]}: {}) };
    };
    const pinClass = (key: string, kind: 'head'|'row'|'total'|'group') => !isPinned(key)?'':kind==='head'||kind==='total'?' !z-20 bg-panel border-r border-line':kind==='group'?' z-[5] mems-frozen-row-cell border-r border-line':' z-[5] mems-frozen-row-cell border-r border-line';
    const setSorts = (next: TableSort[])=>setView(v=>({...v,sorts:next,sort:next[0]??null}));
    const setWidth = (key:string,width:number|null)=>setView(v=>{
        const next={...normalizeColumnWidths(v.widths)};
        if(width===null) delete next[key]; else if(Number.isFinite(width)) next[key]=Math.max(MIN_COLUMN_WIDTH,Math.min(MAX_COLUMN_WIDTH,Math.round(width)));
        return {...v,widths:next};
    });
    const boundWidth=(key:string,n:number)=>Math.max(MIN_COLUMN_WIDTH,Math.min(eligiblePins.includes(key)?MAX_PIN_WIDTH:MAX_COLUMN_WIDTH,Math.round(n)));
    const beginResize=(event:ReactPointerEvent<HTMLButtonElement>,key:string)=>{
        if(event.button!==0)return;
        event.preventDefault();event.stopPropagation();
        const width=event.currentTarget.closest('th')?.getBoundingClientRect().width??widths[key]??160;
        resizeStart.current={key,x:event.clientX,width,latest:boundWidth(key,width)};
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const moveResize=(event:ReactPointerEvent<HTMLButtonElement>)=>{
        const drag=resizeStart.current;if(!drag)return;
        drag.latest=boundWidth(drag.key,drag.width+event.clientX-drag.x);
        setResizePreview({key:drag.key,width:drag.latest});
    };
    const endResize=(commit:boolean)=>{
        const drag=resizeStart.current;resizeStart.current=null;setResizePreview(null);
        if(commit&&drag)setWidth(drag.key,drag.latest);
    };


    useEffect(() => store.set(`${storeKey}.current`, view), [storeKey, view]);
    useEffect(() => {
        if (!canSync) return;
        let alive = true;
        void callBackend<{ items: CloudTemplate[] }>('/api/org/my-tables/list')
            .then((r) => {
                if (alive) setCloudTemplates(r.items.filter((entry) => entry.tableId === id));
            })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [id, canSync]);

    useEffect(() => {
        if (!canSync || !cloudTemplates.length) return;
        let pending = '';
        try { pending = sessionStorage.getItem('mems.table.open.' + id) || ''; }
        catch { /* Session storage may be unavailable. */ }
        if (!pending) return;
        const selected = cloudTemplates.find((entry) => entry.id === pending);
        if (!selected) return;
        setView({ ...defaults, ...selected.view });
        setPanel('');
        try { sessionStorage.removeItem('mems.table.open.' + id); } catch { /* Nothing else required. */ }
    }, [cloudTemplates, canSync, id, defaults]);
    useEffect(() => {
        setLimit(PAGE);
        setPageIndex(0);
        scroller.current?.scrollTo({ top: 0 });
    }, [search, view.criteria, view.sort, view.sorts, view.groupBy, rows, PAGE]);
    useEffect(() => setExpanded(new Set()), [view.groupBy]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        let out = rows.filter((r) => {
            if (q && !visible.some((c) => String(c.value(r) ?? '').toLowerCase().includes(q))) return false;
            for (const cr of view.criteria) {
                const col = byKey.get(cr.col);
                if (!col) continue;
                if (!matches(col.value(r), cr, col.type)) return false;
            }
            return true;
        });
        if(sorts.length){
            const keys=sorts.flatMap((sort):SortKey<T>[]=>{
                const col=byKey.get(sort.col);
                return col?[{read:r=>toComparable(col.value(r),col.type),direction:sort.dir==='asc'?1:-1,expensive:col.type==='date'||(view.formulas??[]).some(f=>f.key===col.key)}]:[];
            });
            out=sortTableRows(out,keys);
        }
        return out;
    }, [rows, search, view.criteria, view.formulas, sorts, byKey, visible]);

    // Value columns (summed and averaged) and groups.
    const getValue = (key: string, r: T) => byKey.get(key)?.value(r);
    const detected = useMemo(() => detectValueColumns(allColumns.filter((c) => !('noTotal' in c && c.noTotal)), rows as unknown[], (k, r) => byKey.get(k)?.value(r as T)), [allColumns, rows, byKey]);
    const valueKeys = useMemo(() => (view.valueCols ?? detected).filter((k) => byKey.has(k)), [view.valueCols, detected, byKey]);
    const groupBy = useMemo(() => (view.groupBy ?? []).filter((k) => byKey.has(k)).slice(0, MAX_GROUP_LEVELS), [view.groupBy, byKey]);
    const groups = useMemo(() => (groupBy.length ? buildGroups(filtered, groupBy, valueKeys, getValue) : []), [filtered, groupBy, valueKeys, byKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const items = useMemo<FlatItem<T>[]>(() => (groupBy.length ? flatten(groups, expanded) : filtered.map((row) => ({ kind: 'row' as const, row, level: 0 }))), [groupBy, groups, expanded, filtered]);
    const totals = useMemo(() => aggregate(filtered, valueKeys, getValue), [filtered, valueKeys, byKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const visibleValues = visible.filter((c) => valueKeys.includes(c.key));
    const summaryColumns=(mobileRecordFields??[]).flatMap(k=>{const c=visible.find(col=>col.key===k);return c?[c]:[];});
    const recordColumns=summaryColumns.length?summaryColumns:visible.slice(0,4);
    // Large ungrouped lists use bounded pages. Grouped views retain their existing expansion semantics.
    const renderWindow=tableRenderWindow(items.length,groupBy.length>0,PAGE,limit,pageIndex);
    const shownItems=items.slice(renderWindow.start,renderWindow.end);
    const goPage=(index:number)=>{setPageIndex(index);scroller.current?.scrollTo({top:0});};
    const requestedSelection = new Set(selection?.keys??[]);
    const selectedKeys = new Set(selection ? rows.filter(r=>selection.canSelect(r)&&requestedSelection.has(rowKey(r))).map(rowKey) : []);
    const shownKeys=selection?shownItems.flatMap(it=>it.kind==='row'&&selection.canSelect(it.row)?[rowKey(it.row)]:[]):[];
    const shownSelected=shownKeys.filter(k=>selectedKeys.has(k)).length;
    const changeSelection=(keys:string[],checked:boolean)=>{if(!selection||selection.disabled)return;const next=new Set(selectedKeys);for(const k of keys){if(checked)next.add(k);else next.delete(k);}selection.onChange([...next]);};

    const onScroll = () => {
        const el = scroller.current;
        if (!renderWindow.paged && el && el.scrollTop + el.clientHeight > el.scrollHeight - 300 && limit < items.length) setLimit((l) => l + PAGE);
    };
    const toggleGroup = (path: string) =>
        setExpanded((cur) => {
            const next = new Set(cur);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
        });

    const toggleSort = (key: string, append=false) => setSorts(cycleTableSort(sorts,key,append));

    const move = (key: string, delta: number) =>
        setView((v) => {
            const next = [...order];
            const i = next.indexOf(key);
            const j = i + delta;
            if (i < 0 || j < 0 || j >= next.length) return v;
            [next[i], next[j]] = [next[j], next[i]];
            return { ...v, order: next };
        });

    const toggleHidden = (key: string) =>
        setView((v) => {
            const isHidden = v.hidden.includes(key);
            if (!isHidden && order.length - v.hidden.length <= 1) return v;
            return { ...v, hidden: isHidden ? v.hidden.filter((k) => k !== key) : [...v.hidden, key], pins: normalizePinnedColumns(v.pins,v.pinned).filter(p=>isHidden||p!==key), pinned: normalizePinnedColumns(v.pins,v.pinned).filter(p=>isHidden||p!==key)[0]??null };
        });

    const exportExcel = () => {
        if (!allowExport || !filtered.length) return;
        const header = visible.map((c) => c.label);
        const cellOf = (c: Column<T>, r: T): Cell => c.value(r) ?? '';
        const aggRow = (label: string, values: Record<string, Agg>): Cell[] => visible.map((c, i) => (valueKeys.includes(c.key) ? values[c.key]?.sum ?? '' : i === 0 ? label : ''));
        const data: Cell[][] = groupBy.length
            ? flatten(groups, new Set(), true).map((it) =>
                  it.kind === 'group'
                      ? aggRow(`${'  '.repeat(it.node.level)}${byKey.get(it.node.col)?.label ?? it.node.col}: ${it.node.value} (${it.node.totals.rows})`, it.node.totals.values)
                      : visible.map((c) => cellOf(c, it.row)),
              )
            : filtered.map((r) => visible.map((c) => cellOf(c, r)));
        if (visibleValues.length) data.push(aggRow(`Total (${totals.rows} ${totals.rows === 1 ? 'row' : 'rows'})`, totals.values));
        const stamp = new Date().toISOString().slice(0, 10);
        downloadBlob(buildXlsx(title || 'Data', header, data), `${(fileName || title || id).replace(/[^A-Za-z0-9_-]+/g, '_')}_${stamp}.xlsx`);
        // Every data export leaves an audit record (table, row count, filters applied), sent immediately.
        track('export', 'table.export', id, title || fileName || id, `rows=${filtered.length} columns=${visible.length} filters=${view.criteria.length}${search ? ' search' : ''}`);
        void flush();
    };

    const saveCloud = async (template: Template) => {
        if (!canSync) return;
        setSyncBusy(template.name);
        setTemplateError('');
        try {
            const response = await callBackend<{ item: CloudTemplate }>('/api/org/my-tables/save', {
                tableId: id,
                title: title || fileName || id,
                route,
                tabKey: tabKey || '',
                name: template.name,
                view: {
                    order: template.order,
                    hidden: template.hidden,
                    sort: normalizeTableSorts(template.sorts,template.sort)[0] ?? null,
                    sorts: normalizeTableSorts(template.sorts,template.sort),
                    widths: {...normalizeColumnWidths(template.widths)},
                    pinned: normalizePinnedColumns(template.pins,template.pinned)[0]??null,
                    pins: normalizePinnedColumns(template.pins,template.pinned),
                    criteria: template.criteria,
                    groupBy: template.groupBy ?? [],
                    valueCols: template.valueCols ?? null,
                    formulas: template.formulas ?? [],
                },
            });
            setCloudTemplates((previous) => [
                ...previous.filter((t) => t.name.toLowerCase() !== template.name.toLowerCase()),
                response.item,
            ]);
            setTemplateInfo('Saved in My Tables. Your view is available after signing in on another device.');
        } catch (error) {
            setTemplateError('Saved on this device only. Could not sync to My Tables: ' +
                (error instanceof Error ? error.message : 'Please retry.'));
        } finally {
            setSyncBusy('');
        }
    };

    // Save the current table configuration for this account and sync it to My Tables.
    const saveTemplate = () => {
        const name = templateName.trim();
        if (!name) return setTemplateError('Enter a template name.');
        if (name.length > 40) return setTemplateError('Use up to 40 characters.');
        const template = { ...view, order, name };
        const next = [...templates.filter((t) => t.name !== name), template];
        setTemplates(next);
        store.set(`${storeKey}.templates`, next);
        setTemplateName('');
        setTemplateError('');
        setTemplateInfo(canSync ? 'Saved on this device; syncing to My Tables…' : 'Saved on this device.');
        if (canSync) void saveCloud(template);
    };

    const deleteTemplate = (name: string, cloudId?: string) => {
        const next = templates.filter((t) => t.name !== name);
        setTemplates(next);
        store.set(`${storeKey}.templates`, next);
        if (cloudId && canSync) {
            void callBackend('/api/org/my-tables/delete', { id: cloudId })
                .then(() => setCloudTemplates((saved) => saved.filter((entry) => entry.id !== cloudId)))
                .catch((error: unknown) => setTemplateError(error instanceof Error ? error.message : 'Could not remove saved view from My Tables.'));
        }
    };

    const onlineTemplates: Array<Template & { cloudId?: string; online: boolean }> = cloudTemplates.map((t) => ({
        ...t.view,
        name: t.name,
        cloudId: t.id,
        online: true,
    }));
    const allTemplates = [
        ...onlineTemplates,
        ...templates.filter((t) => !onlineTemplates.some((saved) => saved.name.toLowerCase() === t.name.toLowerCase()))
            .map((t) => ({ ...t, online: false, cloudId: undefined as string | undefined })),
    ];
    const olderTemplates = legacyTemplates.filter((t) =>
        !!t && typeof t.name === 'string' && !allTemplates.some((saved) => saved.name === t.name));



    const closeMobile = (restore: boolean) => {
        if (restore && mobileSnapshot) setView(mobileSnapshot);
        setMobileToolsOpen(false);
        setPanel('');
        setMobileSnapshot(null);
    };
    const overlayZ=useModalLifecycle(mobileToolsOpen,toolsPanel,()=>closeMobile(true),toolsClose);
    useEffect(()=>{
        if(compact&&!unified&&!mobileToolsOpen)setPanel('');
    },[compact,unified,mobileToolsOpen]);
    const mobileActions = [
    { key:'filters', label:'Filters', Icon:Filter },
    { key:'sort', label:'Sort', Icon:ArrowUpDown },
    { key:'group', label:'Group by', Icon:Layers },
    { key:'formulas', label:'Formula columns', Icon:Sigma },
    { key:'columns', label:'Columns', Icon:Columns3 },
    { key:'templates', label:'Saved templates', Icon:BookmarkPlus }
] as const;
    const activeAction = mobileActions.find(action => action.key === panel);
    const panelContent = <>
                {panel === 'sort' && <div className='space-y-2 rounded-xl border border-line bg-page p-2'>
                    <div className='flex items-center justify-between gap-2'><p className='text-xs text-soft'>Sort in priority order (up to {MAX_TABLE_SORTS}).</p><button type='button' className='min-h-11 text-xs text-brand' onClick={()=>setSorts([])}>Clear sort</button></div>
                    {sorts.map((sort,i)=><div key={sort.col} className='flex items-center gap-1 border-b border-line pb-1'>
                        <span className='min-w-0 flex-1 text-sm'>{i+1}. {byKey.get(sort.col)?.label}</span>
                        <button type='button' className='min-h-11 rounded-lg px-2 text-xs text-brand' onClick={()=>setSorts(sorts.map(s=>s.col===sort.col?{...s,dir:s.dir==='asc'?'desc':'asc'}:s))}>{sort.dir==='asc'?'Ascending':'Descending'}</button>
                        <button type='button' aria-label={'Move sort up '+sort.col} disabled={!i} className='h-11 w-9 disabled:opacity-30' onClick={()=>{const next=[...sorts];[next[i-1],next[i]]=[next[i],next[i-1]];setSorts(next);}}><ChevronUp className='mx-auto h-4 w-4'/></button>
                        <button type='button' aria-label={'Remove sort '+sort.col} className='h-11 w-9' onClick={()=>setSorts(sorts.filter(s=>s.col!==sort.col))}><X className='mx-auto h-4 w-4'/></button>
                    </div>)}
                    {sorts.length<MAX_TABLE_SORTS&&<label className='block text-xs text-soft'>Add sort column<select aria-label='Add sort column' value='' onChange={e=>{if(e.target.value)setSorts([...sorts,{col:e.target.value,dir:'asc'}]);}} className='mt-1 h-11 w-full rounded-lg border border-line bg-panel px-2 text-sm text-ink'><option value=''>Choose column…</option>{order.filter(k=>!sorts.some(s=>s.col===k)).map(k=><option key={k} value={k}>{byKey.get(k)?.label}</option>)}</select></label>}
                </div>}
                {panel === 'filters' && (
                    <FiltersPanel
                        columns={order.map((k) => byKey.get(k) as Column<T>)}
                        criteria={view.criteria}
                        onChange={(criteria) => setView((v) => ({ ...v, criteria }))}
                    />
                )}
                {panel === 'group' && (
                    <GroupPanel
                        columns={order.map((k) => byKey.get(k) as Column<T>)}
                        groupBy={groupBy}
                        valueKeys={valueKeys}
                        auto={!view.valueCols}
                        onGroupBy={(g) => setView((v) => ({ ...v, groupBy: g.slice(0, MAX_GROUP_LEVELS) }))}
                        onValues={(vals) => setView((v) => ({ ...v, valueCols: vals }))}
                        onExpandAll={() => setExpanded(new Set(allPaths(groups)))}
                        onCollapseAll={() => setExpanded(new Set())}
                    />
                )}
                {panel === 'formulas' && (
                    <FormulaPanel
                        columns={columns}
                        formulas={formulaState}
                        onChange={(formulas) =>
                            setView((v) => {
                                const removed = (v.formulas ?? []).filter((f) => !formulas.some((x) => x.key === f.key)).map((f) => f.key);
                                return {
                                    ...v,
                                    formulas,
                                    hidden: v.hidden.filter((k) => !removed.includes(k)),
                                    groupBy: (v.groupBy ?? []).filter((k) => !removed.includes(k)),
                                    criteria: v.criteria.filter((c) => !removed.includes(c.col)),
                                    sorts: normalizeTableSorts(v.sorts,v.sort).filter(s=>!removed.includes(s.col)),
                                    sort: normalizeTableSorts(v.sorts,v.sort).filter(s=>!removed.includes(s.col))[0]??null,
                                    pins: normalizePinnedColumns(v.pins,v.pinned).filter(p=>!removed.includes(p)),
                                    pinned: normalizePinnedColumns(v.pins,v.pinned).filter(p=>!removed.includes(p))[0]??null,
                                };
                            })
                        }
                    />
                )}
                {panel === 'columns' && (
                    <div className='max-h-64 overflow-y-auto overscroll-contain rounded-xl border border-slate-800 bg-slate-950 p-2'>
                        <div className='mb-1 flex items-center justify-between px-1'>
                            <p className='text-xs text-slate-400'>Show, hide, move, resize or freeze up to three columns. On narrow screens fewer stay frozen to leave space for data.</p>
                            <button type='button' onClick={() => setView((v) => ({ ...defaults, formulas: v.formulas, groupBy: v.groupBy, valueCols: v.valueCols }))} className='flex min-h-11 items-center gap-1 text-xs text-emerald-300'>
                                <RotateCcw className='h-3 w-3' />
                                Reset
                            </button>
                        </div>
                        <ul className='divide-y divide-slate-800'>
                            {order.map((k, i) => {
                                const c = byKey.get(k) as Column<T>;
                                const hidden = view.hidden.includes(k);
                                return (
                                    <li key={k} className='py-1.5'><div className='flex items-center gap-2'>
                                        <button type='button' aria-label={hidden ? `Add ${c.label}` : `Remove ${c.label}`} onClick={() => toggleHidden(k)} className='flex h-11 w-11 items-center justify-center rounded-lg text-slate-300'>
                                            {hidden ? <EyeOff className='h-4 w-4 text-slate-600' /> : <Eye className='h-4 w-4 text-emerald-400' />}
                                        </button>
                                        <span className={`min-w-0 flex-1 truncate text-sm ${hidden ? 'text-slate-500' : 'text-white'}`}>{c.label}</span>
                                        <button type='button' aria-label={`Move ${c.label} up`} disabled={i === 0} onClick={() => move(k, -1)} className='flex h-11 w-11 items-center justify-center rounded-lg text-slate-300 disabled:opacity-30'>
                                            <ChevronUp className='h-4 w-4' />
                                        </button>
                                        <button type='button' aria-label={`Move ${c.label} down`} disabled={i === order.length - 1} onClick={() => move(k, 1)} className='flex h-11 w-11 items-center justify-center rounded-lg text-slate-300 disabled:opacity-30'>
                                            <ChevronDown className='h-4 w-4' />
                                        </button>
                                    </div>
                                    <div className='flex flex-wrap items-center gap-2 pl-2 text-xs'>
                                        <label className='flex items-center gap-2 text-soft'>Width (px)<input type='number' aria-label={'Width of '+c.label} min={MIN_COLUMN_WIDTH} max={MAX_COLUMN_WIDTH} step={8} key={k+'-'+(widths[k]??'auto')} defaultValue={widths[k]??''} placeholder='Auto' onBlur={e=>{const n=e.target.value;setWidth(k,n===''?null:Number(n));}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}} className='h-11 w-24 rounded-lg border border-line bg-panel px-2 text-ink'/></label>
                                        <button type='button' className='min-h-11 px-2 text-brand' onClick={()=>setWidth(k,null)}>Auto</button>
                                        <button type='button' aria-pressed={pins.includes(k)} disabled={hidden||(!pins.includes(k)&&pins.length>=Math.min(MAX_PIN_COLUMNS,available.length-1))} onClick={()=>updatePins(pins.includes(k)?pins.filter(p=>p!==k):[...pins,k])} className='flex min-h-11 items-center gap-1 rounded-lg px-2 text-brand disabled:opacity-40'>{pins.includes(k)?<PinOff className='h-4 w-4'/>:<Pin className='h-4 w-4'/>}{pins.includes(k)?'Unfreeze '+(pins.indexOf(k)+1)+(isPinned(k)?'':' (saved)'):'Freeze'}</button>
                                    </div></li>
                                );
                            })}
                        </ul>
                    </div>
                )}
                {panel === 'templates' && (
                    <div className='rounded-xl border border-slate-800 bg-slate-950 p-2'>
                        <div className='mb-2 flex gap-2'>
                            <input
                                aria-label='Template name'
                                maxLength={40}
                                value={templateName}
                                placeholder='Name this table view'
                                onChange={(e) => {
                                    setTemplateName(e.target.value);
                                    setTemplateError('');
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') saveTemplate();
                                }}
                                className='h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-base text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none'
                            />
                            <button type='button' onClick={saveTemplate} disabled={!templateName.trim()} className='flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-onbrand disabled:opacity-50'>
                                <BookmarkPlus className='h-4 w-4' />
                                Save
                            </button>
                        </div>
                        <p className='mb-2 text-xs text-slate-400'>{canSync ? 'Save your columns, filters, sorting, groups and formulas to My Tables and this device.' : 'This table template is saved on this device.'}</p>
                        {templateInfo && <p role='status' className='mb-2 text-xs text-emerald-300'>{templateInfo}</p>}
                        {templateError && (
                            <p role='alert' className='mb-2 text-xs text-red-300'>
                                {templateError}
                            </p>
                        )}
                        {allTemplates.length === 0 ? (
                            <p className='py-2 text-center text-xs text-slate-500'>No templates saved yet.</p>
                        ) : (
                            <ul className='max-h-48 divide-y divide-slate-800 overflow-y-auto overscroll-contain'>
                                {allTemplates.map((t) => (
                                    <li key={t.name} className='flex items-center gap-2 py-1.5'>
                                        <button
                                            type='button'
                                            onClick={() => {
                                                setView({ ...defaults, order: t.order, hidden: t.hidden, sort: t.sort, sorts:t.sorts, widths:t.widths??{},pinned:t.pinned??null,pins:normalizePinnedColumns(t.pins,t.pinned), criteria: t.criteria, groupBy: t.groupBy ?? [], valueCols: t.valueCols ?? null, formulas: t.formulas ?? [] });
                                                setPanel('');
                                            }}
                                            className='min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-sm text-white active:bg-slate-800'
                                        >
                                            {t.name}{t.online && <span className='ml-1 text-[11px] text-emerald-300'>· My Tables</span>}
                                            <span className='ml-2 text-xs text-slate-500'>
                                                {t.order.length - t.hidden.length} columns{t.criteria.length ? ` · ${t.criteria.length} filters` : ''}{t.groupBy?.length ? ` · grouped ${t.groupBy.length}` : ''}{t.formulas?.length ? ` · ${t.formulas.length} formulas` : ''}
                                            </span>
                                        </button>
                                        {!t.online && canSync && (
                                            <button type='button' disabled={!!syncBusy} aria-label={`Add ${t.name} to My Tables`}
                                                onClick={() => { void saveCloud(t); }}
                                                className='flex h-11 shrink-0 items-center justify-center rounded-lg px-2 text-xs font-semibold text-emerald-300 disabled:opacity-40'>
                                                Add to My Tables
                                            </button>
                                        )}
                                        <button type='button' aria-label={`Delete template ${t.name}`}
                                            onClick={() => deleteTemplate(t.name, t.cloudId)}
                                            className='flex h-11 w-11 items-center justify-center rounded-lg text-red-400'>
                                            <Trash2 className='h-4 w-4' />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {canSync && olderTemplates.length > 0 && (
                            <div className='mt-3 border-t border-slate-800 pt-2'>
                                <p className='mb-2 text-xs text-slate-400'>Older saved views on this browser are not automatically assigned to your account on a shared device.</p>
                                {olderTemplates.map((t) => (
                                    <button key={t.name} type='button' disabled={!!syncBusy}
                                        onClick={() => { void saveCloud(t); }}
                                        className='mb-1 flex min-h-11 w-full items-center justify-between rounded-lg border border-slate-700 px-3 text-left text-xs text-emerald-300 disabled:opacity-40'>
                                        Import & save {t.name} to My Tables
                                        <BookmarkPlus className='h-4 w-4' />
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

</>;

    const iconBtn = (active: boolean) =>
        `relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${active ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 text-slate-300'}`;

    return (
        <div ref={frame} className={`flex ${height} min-h-[16rem] min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-line bg-panel`}>

            {mobileToolsOpen && createPortal(
                <div style={{zIndex:overlayZ}} className='fixed inset-0 flex items-end justify-center bg-black/70 sm:items-center sm:p-4' role='presentation'>
                    <button type='button' aria-label='Close table tools' tabIndex={-1} onClick={() => closeMobile(true)} className='absolute inset-0 cursor-default' />
                    <section ref={toolsPanel} tabIndex={-1} role='dialog' aria-modal='true' aria-label={activeAction ? activeAction.label : unified ? menuTitle : 'Table tools'} className='relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-700 bg-slate-900 text-white shadow-2xl sm:rounded-2xl'>
                        <div className='flex shrink-0 items-center gap-3 border-b border-slate-700 px-4 py-3'>
                            {activeAction && <button type='button' onClick={() => { setPanel(''); setMobileSnapshot(null); }} aria-label='Back to table tools' className='flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700'><ChevronRight className='h-5 w-5 rotate-180'/></button>}
                            <h2 className='min-w-0 flex-1 text-base font-semibold'>{activeAction?.label ?? (unified ? menuTitle : 'Table tools')}</h2>
                            <button ref={toolsClose} type='button' onClick={() => closeMobile(true)} aria-label='Close table tools' className='flex h-11 w-11 items-center justify-center rounded-lg border border-slate-700'><X className='h-5 w-5'/></button>
                        </div>
                        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
                            {!panel && menuTop && <div className='mb-3 border-b border-slate-700 pb-3'>{menuTop(() => closeMobile(false))}</div>}
                            {!panel && <div className='space-y-1'>
                                {mobileActions.map(({key,label,Icon})=><button key={key} type='button' onClick={() => { setMobileSnapshot(view); setPanel(key); }} className='flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400'><Icon className='h-5 w-5 shrink-0 text-emerald-300'/><span className='flex-1'>{label}</span><ChevronRight className='h-4 w-4 text-slate-400'/></button>)}
                                {allowExport && <button type='button' onClick={() => { exportExcel(); closeMobile(false); }} disabled={!filtered.length} className='flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm disabled:opacity-40'><Download className='h-5 w-5 text-emerald-300'/>Export Excel</button>}
                            </div>}
                            {panel && panelContent}
                        </div>
                        <div className='flex shrink-0 gap-2 border-t border-slate-700 bg-slate-900 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'>
                            {panel ? <>
                                <button type='button' onClick={() => closeMobile(true)} className='flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-600 px-4 text-sm font-semibold'>Cancel</button>
                                <button type='button' onClick={() => closeMobile(false)} className='flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-onbrand'><Eye className='h-4 w-4'/>Apply & close</button>
                            </> : <button type='button' onClick={() => closeMobile(false)} className='min-h-11 w-full rounded-xl border border-slate-600 text-sm font-semibold'>Done · Return to table</button>}
                        </div>
                    </section>
                </div>,
                document.body
            )}
            {/* Action bar: always visible */}
            <div className='shrink-0 space-y-1 border-b border-line p-2'>
                <div className='flex items-center gap-2'>
                    <div className='relative min-w-0 flex-1'>
                        <Search className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500' />
                        <input
                            type='search'
                            aria-label='Search visible columns'
                            placeholder='Search visible columns'
                            value={search}
                            maxLength={100}
                            onChange={(e) => setSearch(e.target.value)}
                            className={`h-11 w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 ${hideMenuButton||(!compact&&!unified) ? 'pr-3' : 'pr-14'} text-base text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none sm:text-sm`}
                        />
                        {!hideMenuButton && (compact||unified) && (
                        <button type='button' aria-expanded={mobileToolsOpen} aria-haspopup='dialog' aria-label={unified ? menuTitle : 'Table tools'} title={unified ? menuTitle : 'Table tools'} onClick={() => { setPanel(''); setMobileSnapshot(null); setMobileToolsOpen(true); }} className={`absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-white `}>
                            <Menu className='h-5 w-5'/>
                        </button>
                        )}
                    </div>
                    {!unified && !compact && <div className='flex shrink-0 items-center gap-1'>
                    <button type='button' aria-label='Filters' title='Filter by criteria' onClick={() => setPanel(panel === 'filters' ? '' : 'filters')} className={iconBtn(panel === 'filters' || view.criteria.length > 0)}>
                        <Filter className='h-4 w-4' />
                        {view.criteria.length > 0 && <span className='absolute -right-1 -top-1 rounded-full bg-emerald-500 px-1.5 text-[11px] font-bold text-onbrand'>{view.criteria.length}</span>}
                    </button>
                    <button type='button' aria-label='Sort' title='Multi-column sorting' onClick={()=>setPanel(panel==='sort'?'':'sort')} className={iconBtn(panel==='sort'||sorts.length>0)}><ArrowUpDown className='h-4 w-4'/></button>
                    <button type='button' aria-label='Group by' title='Group by up to four columns' onClick={() => setPanel(panel === 'group' ? '' : 'group')} className={iconBtn(panel === 'group' || groupBy.length > 0)}>
                        <Layers className='h-4 w-4' />
                        {groupBy.length > 0 && <span className='absolute -right-1 -top-1 rounded-full bg-emerald-500 px-1.5 text-[11px] font-bold text-onbrand'>{groupBy.length}</span>}
                    </button>
                    <button type='button' aria-label='Formula columns' title='Formula columns' onClick={() => setPanel(panel === 'formulas' ? '' : 'formulas')} className={iconBtn(panel === 'formulas' || formulaColumns.length > 0)}>
                        <Sigma className='h-4 w-4' />
                        {formulaColumns.length > 0 && <span className='absolute -right-1 -top-1 rounded-full bg-emerald-500 px-1.5 text-[11px] font-bold text-onbrand'>{formulaColumns.length}</span>}
                    </button>
                    <button type='button' aria-label='Columns' title='Show, hide and move columns' onClick={() => setPanel(panel === 'columns' ? '' : 'columns')} className={iconBtn(panel === 'columns')}>
                        <Columns3 className='h-4 w-4' />
                    </button>
                    <button type='button' aria-label='Templates' title='Saved templates' onClick={() => setPanel(panel === 'templates' ? '' : 'templates')} className={iconBtn(panel === 'templates')}>
                        <BookmarkPlus className='h-4 w-4' />
                    </button>
                    {allowExport && <button type='button' aria-label='Download Excel' title='Download Excel' onClick={exportExcel} disabled={!filtered.length} className={`${iconBtn(false)} disabled:opacity-40`}>
                        <Download className='h-4 w-4' />
                    </button>}
                    </div>}
                </div>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                    <p className='min-w-0 flex-1 break-words text-xs text-muted'>
                        {title ? <span className='font-medium text-slate-300'>{title} · </span> : null}
                        {filtered.length === rows.length ? `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}` : `${filtered.length} of ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`}
                        {groupBy.length ? ` · ${groups.length} groups` : ''}
                        {sorts.length ? ` · sorted by ${sorts.map(s=>(byKey.get(s.col)?.label??s.col)+(s.dir==='asc'?' ↑':' ↓')).join(', ')}` : ''}
                    </p>
                    {mobileRecordFields?.length&&narrow&&!groupBy.length&&!selection&&<button type='button' aria-label={recordMode?'Switch to full table':'Switch to record view'} onClick={()=>{setPreferTable(recordMode);scroller.current?.scrollTo({top:0,left:0});}} className='flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line px-2 text-xs font-semibold text-brand'><Columns3 className='h-4 w-4'/>{recordMode?'Table':'Records'}</button>}
                    {actions && <div className='flex max-w-full flex-wrap items-center gap-2'>{actions}</div>}
                </div>

                {!unified && !compact && !mobileToolsOpen && <div className='max-h-[min(36dvh,20rem)] overflow-y-auto overscroll-contain'>{panelContent}</div>}
            </div>

            {selection&&<div className='flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-2 py-1 text-xs text-soft'><span role='status'>{selectedKeys.size} selected{selectedKeys.size>shownSelected?' · '+(selectedKeys.size-shownSelected)+' outside shown rows':''}</span><button type='button' disabled={selection.disabled||!shownKeys.length} onClick={()=>changeSelection(shownKeys,shownSelected!==shownKeys.length)} className='min-h-11 rounded-lg border border-line px-2 text-brand disabled:opacity-40'>{shownKeys.length&&shownSelected===shownKeys.length?'Clear shown':'Select shown ('+shownKeys.length+')'}</button><button type='button' disabled={selection.disabled||!selectedKeys.size} onClick={()=>selection.onChange([])} className='min-h-11 rounded-lg border border-line px-2 text-brand disabled:opacity-40'>Clear all</button></div>}
            {/* Scrollable content: only this area scrolls */}
            <div ref={scroller} onScroll={onScroll} role='region' aria-label={(title||'Data table')+' records'} tabIndex={0} className='min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
                {items.length === 0 ? (
                    <p className='py-10 text-center text-sm text-slate-500'>{rows.length ? 'No rows match your search or filters.' : empty}</p>
                ) : recordMode ? (
                    <div className='divide-y divide-line' data-testid='mobile-record-list'>
                        {shownItems.flatMap(it=>it.kind==='row'?[it.row]:[]).map(r=><article key={rowKey(r)} className={'min-w-0 px-3 '+(dense?'py-2':'py-3')+' '+(rowClassName?.(r)??'')}>
                            <div className='flex items-start gap-2'>
                                <div className='min-w-0 flex-1'>
                                    {recordColumns.slice(0,2).map((c,i)=><div key={c.key} className={'break-words '+(i===0?'text-xs font-semibold text-brand':'mt-0.5 text-sm font-semibold text-ink')}><span className='sr-only'>{c.label}: </span>{c.render?c.render(r):String(c.value(r)??'—')}</div>)}
                                </div>
                                {onRowClick&&<button type='button' aria-label={'Open record '+rowKey(r)} onClick={()=>onRowClick(r)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><ChevronRight className='h-5 w-5'/></button>}
                            </div>
                            <dl className='mt-2 grid grid-cols-2 gap-x-3 gap-y-2'>{recordColumns.slice(2).map(c=><div key={c.key} className='min-w-0'><dt className='text-xs text-muted'>{c.label}</dt><dd className='break-words text-sm text-ink'>{c.render?c.render(r):String(c.value(r)??'—')}</dd></div>)}</dl>
                        </article>)}
                        {visibleValues.length>0&&<div className='border-t border-line bg-page p-3'><p className='mb-2 text-xs font-semibold text-soft'>Filtered totals · {totals.rows} records</p><dl className='grid grid-cols-2 gap-2'>{visibleValues.map(c=><div key={c.key} className='min-w-0'><dt className='break-words text-xs text-muted'>{c.label}</dt><dd className='break-words text-sm text-ink'><AggCell agg={totals.values[c.key]} strong/></dd></div>)}</dl></div>}
                    </div>
                ) : (
                    <table data-density={dense?'compact':'standard'} className={'w-full min-w-max border-separate border-spacing-0 '+(dense?'text-xs':'text-sm')}>
                        <thead>
                            <tr>
                                {selection&&<th data-table-selection scope='col' className={'sticky top-0 z-10 w-12 border-b border-line bg-panel px-2 text-xs text-muted'+(freezeSelection?' left-0 !z-30 border-r':'')}>Select</th>}
                                {visible.map((c) => (
                                    <th key={c.key} data-table-column={c.key} scope='col' aria-sort={sorts[0]?.col===c.key?(sorts[0].dir==='asc'?'ascending':'descending'):undefined} style={columnStyle(c.key)} className={'sticky top-0 z-10 border-b border-line bg-panel px-3 py-2 text-left font-medium text-muted'+pinClass(c.key,'head')}>
                                        <button type='button' onClick={e => toggleSort(c.key,e.shiftKey)} title='Sort; Shift+click to add a sort column' className='flex min-h-11 max-w-full items-center gap-1 pr-2 text-xs uppercase tracking-wide'>
                                            {c.label}
                                            {sorts.some(s=>s.col===c.key) ? <><span className='text-brand'>{sorts.findIndex(s=>s.col===c.key)+1}</span>{sorts.find(s=>s.col===c.key)?.dir==='asc'?<ArrowUp className='h-3 w-3 shrink-0 text-brand'/>:<ArrowDown className='h-3 w-3 shrink-0 text-brand'/>}</>:<ArrowUpDown className='h-3 w-3 shrink-0 opacity-40'/>}
                                        </button>
                                        {!compact&&<button type='button' aria-label={'Resize '+c.label+' column'} title='Drag to resize; arrow keys adjust width; double-click for Auto'
                                            className='absolute bottom-0 right-0 top-0 w-3 cursor-col-resize touch-none border-r-2 border-transparent hover:border-brand focus-visible:border-brand focus-visible:outline-none'
                                            onPointerDown={e=>beginResize(e,c.key)} onPointerMove={moveResize} onPointerUp={()=>endResize(true)} onPointerCancel={()=>endResize(false)} onLostPointerCapture={()=>endResize(false)}
                                            onDoubleClick={()=>setWidth(c.key,null)} onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;e.preventDefault();if(e.key==='Home')setWidth(c.key,null);else setWidth(c.key,boundWidth(c.key,(widths[c.key]??e.currentTarget.closest('th')?.getBoundingClientRect().width??160)+(e.key==='ArrowRight'?16:-16)));}}/>}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {shownItems.map((it) => {
                                if (it.kind === 'group') {
                                    const g = it.node;
                                    const open = expanded.has(g.path);
                                    return (
                                        <tr key={`g${g.path}`} onClick={() => toggleGroup(g.path)} className='cursor-pointer bg-slate-800/40 active:bg-slate-800'>
                                            {selection&&<td className={'border-b border-line'+selectionPinClass}/>}
                                            {visible.map((c, i) => (
                                                <td key={c.key} style={columnStyle(c.key)} className={`border-b border-line px-3 py-2 align-top ${valueKeys.includes(c.key) ? 'text-right' : ''}${pinClass(c.key,'group')}`}>
                                                    {i === 0 && (
                                                        <button type='button' aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${g.value}`} onClick={(e) => { e.stopPropagation(); toggleGroup(g.path); }} className='flex min-h-11 items-center gap-1 whitespace-nowrap text-left font-semibold text-white' style={{ paddingLeft: `${g.level * 1}rem` }}>
                                                            {open ? <ChevronDown className='h-4 w-4 shrink-0 text-emerald-400' /> : <ChevronRight className='h-4 w-4 shrink-0 text-emerald-400' />}
                                                            <span className='text-xs font-normal text-slate-400'>{byKey.get(g.col)?.label}:</span>
                                                            <span className='max-w-[14rem] truncate'>{g.value}</span>
                                                            <span className='rounded-full bg-slate-700 px-2 text-[11px] font-normal text-slate-200'>{g.totals.rows}</span>
                                                        </button>
                                                    )}
                                                    {valueKeys.includes(c.key) && <AggCell agg={g.totals.values[c.key]} />}
                                                </td>
                                            ))}
                                        </tr>
                                    );
                                }
                                const r = it.row;
                                return (
                                    <tr key={rowKey(r)} tabIndex={onRowClick?0:undefined} onKeyDown={onRowClick?e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onRowClick(r);}}:undefined} onClick={onRowClick ? () => onRowClick(r) : undefined} className={`${onRowClick ? 'cursor-pointer active:bg-slate-800 hover:bg-slate-800/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' : ''} ${rowClassName?.(r) ?? ''}`}>
                                        {selection&&<td className={'border-b border-line px-2'+selectionPinClass} onClick={e=>e.stopPropagation()}><label className='flex min-h-11 items-center justify-center'><input type='checkbox' aria-label={'Select record '+rowKey(r)} checked={selectedKeys.has(rowKey(r))} disabled={selection.disabled||!selection.canSelect(r)} onChange={e=>changeSelection([rowKey(r)],e.target.checked)}/></label></td>}
                                        {visible.map((c, i) => (
                                            <td key={c.key} style={{...columnStyle(c.key),...(i === 0 && it.level ? { paddingLeft: `${0.75 + it.level * 1}rem` } : {})}} className={`max-w-[22rem] border-b border-line/70 ${dense?'px-2 py-1':'px-3 py-2'} align-top text-soft ${c.type === 'number' || valueKeys.includes(c.key) ? 'text-right tabular-nums' : ''} ${c.className ?? ''}${pinClass(c.key,'row')}`}>
                                                {c.render ? c.render(r) : <span className='line-clamp-2'>{String(c.value(r) ?? '')}</span>}
                                            </td>
                                        ))}
                                    </tr>
                                );
                            })}
                        </tbody>
                        {visibleValues.length > 0 && (
                            <tfoot>
                                <tr>
                                    {selection&&<td className={'sticky bottom-0 z-10 border-t border-line bg-panel'+(freezeSelection?' left-0 !z-30 border-r':'')}/>}
                                    {visible.map((c, i) => (
                                        <td key={c.key} style={columnStyle(c.key)} className={`sticky bottom-0 z-10 border-t border-line bg-panel px-3 py-2 align-top ${valueKeys.includes(c.key) ? 'text-right' : ''}${pinClass(c.key,'total')}`}>
                                            {i === 0 && <span className='block whitespace-nowrap text-xs font-semibold uppercase tracking-wide text-slate-300'>Filtered total · {totals.rows} {totals.rows === 1 ? 'row' : 'rows'}</span>}
                                            {valueKeys.includes(c.key) && <AggCell agg={totals.values[c.key]} strong />}
                                        </td>
                                    ))}
                                </tr>
                            </tfoot>
                        )}
                    </table>
                )}
                {!renderWindow.paged && limit < items.length && <div className='flex flex-wrap items-center justify-center gap-2 p-2 text-xs text-muted'><span>Showing {Math.min(limit,items.length)} of {items.length} {groupBy.length?'expanded entries':'matching rows'}</span><button type='button' onClick={()=>setLimit(l=>Math.min(l+PAGE,items.length))} className='min-h-11 rounded-lg border border-line px-3 font-semibold text-brand'>Load more</button></div>}
            </div>
            {renderWindow.paged&&<div className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-2 py-1 text-xs text-soft' aria-label='Table pagination'><span role='status'>Rows {renderWindow.start+1}–{renderWindow.end} of {items.length} · Page {renderWindow.page+1} of {renderWindow.pages}</span><div className='flex items-center gap-1'><button type='button' aria-label='First page' disabled={renderWindow.page===0} onClick={()=>goPage(0)} className='min-h-11 rounded-lg border border-line px-2 disabled:opacity-40'>First</button><button type='button' aria-label='Previous page' disabled={renderWindow.page===0} onClick={()=>goPage(renderWindow.page-1)} className='h-11 w-10 rounded-lg border border-line disabled:opacity-40'><ChevronRight className='mx-auto h-4 w-4 rotate-180'/></button><button type='button' aria-label='Next page' disabled={renderWindow.page+1>=renderWindow.pages} onClick={()=>goPage(renderWindow.page+1)} className='h-11 w-10 rounded-lg border border-line disabled:opacity-40'><ChevronRight className='mx-auto h-4 w-4'/></button><button type='button' aria-label='Last page' disabled={renderWindow.page+1>=renderWindow.pages} onClick={()=>goPage(renderWindow.pages-1)} className='min-h-11 rounded-lg border border-line px-2 disabled:opacity-40'>Last</button></div></div>}
        </div>
    );
}

function FiltersPanel<T>({ columns, criteria, onChange }: { columns: Array<Column<T>>; criteria: Criterion[]; onChange: (c: Criterion[]) => void }) {
    const [col, setCol] = useState(columns[0]?.key ?? '');
    const [op, setOp] = useState<Op>('contains');
    const [value, setValue] = useState('');
    const [value2, setValue2] = useState('');
    const [error, setError] = useState('');
    const needs = OPS.find((o) => o.op === op)?.needs ?? 1;
    const select = 'h-11 min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2 text-base text-white sm:text-sm';

    const add = () => {
        setError('');
        if (!col) return;
        if (needs >= 1 && !value.trim()) return setError('Enter a value.');
        if (needs === 2 && !value2.trim()) return setError('Enter both values.');
        if (value.length > 200 || value2.length > 200) return setError('Values can be up to 200 characters.');
        onChange([...criteria, { col, op, value: value.trim(), value2: needs === 2 ? value2.trim() : undefined }]);
        setValue('');
        setValue2('');
    };

    const label = (k: string) => columns.find((c) => c.key === k)?.label ?? k;
    return (
        <div className='space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-2'>
            {criteria.length > 0 && (
                <ul className='flex flex-wrap gap-1'>
                    {criteria.map((c, i) => (
                        <li key={i} className='flex items-center gap-1 rounded-full bg-emerald-500/10 py-1 pl-3 pr-1 text-xs text-emerald-200 ring-1 ring-emerald-500/30'>
                            {label(c.col)} {OPS.find((o) => o.op === c.op)?.label.toLowerCase()} {c.value}
                            {c.value2 ? ` and ${c.value2}` : ''}
                            <button type='button' aria-label='Remove filter' onClick={() => onChange(criteria.filter((_, j) => j !== i))} className='-my-2 -mr-1 flex h-11 w-11 items-center justify-center rounded-full'>
                                <X className='h-3 w-3' />
                            </button>
                        </li>
                    ))}
                    <li>
                        <button type='button' onClick={() => onChange([])} className='flex min-h-11 items-center px-2 text-xs text-slate-400 underline'>
                            Clear all
                        </button>
                    </li>
                </ul>
            )}
            <div className='grid grid-cols-2 gap-2'>
                <select aria-label='Column' value={col} onChange={(e) => setCol(e.target.value)} className={select}>
                    {columns.map((c) => (
                        <option key={c.key} value={c.key}>
                            {c.label}
                        </option>
                    ))}
                </select>
                <select aria-label='Condition' value={op} onChange={(e) => setOp(e.target.value as Op)} className={select}>
                    {OPS.map((o) => (
                        <option key={o.op} value={o.op}>
                            {o.label}
                        </option>
                    ))}
                </select>
                {needs >= 1 && <input aria-label='Value' value={value} maxLength={200} placeholder={op === 'in' ? 'a, b, c' : 'Value'} onChange={(e) => setValue(e.target.value)} className={`${select} ${needs === 1 ? 'col-span-2' : ''}`} />}
                {needs === 2 && <input aria-label='Second value' value={value2} maxLength={200} placeholder='and' onChange={(e) => setValue2(e.target.value)} className={select} />}
            </div>
            {error && <p className='text-xs text-red-400'>{error}</p>}
            <button type='button' onClick={add} className='flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 text-sm font-medium text-emerald-300'>
                <Plus className='h-4 w-4' />
                Add filter
            </button>
        </div>
    );
}

/** Sum, simple average and count of a value column. */
function AggCell({ agg, strong }: { agg: Agg | undefined; strong?: boolean }) {
    if (!agg || !agg.n) return <span className='text-xs text-slate-600'>—</span>;
    return (
        <span className='block whitespace-nowrap text-right tabular-nums'>
            <span className={`block ${strong ? 'font-semibold text-white' : 'font-medium text-slate-100'}`} title='Sum'>
                Σ {fmtNumber(agg.sum)}
            </span>
            <span className='block text-[11px] text-slate-400'>
                <span title='Simple average'>x̄ {fmtNumber(agg.avg)}</span> · <span title='Number of values'>n {agg.n}</span>
            </span>
        </span>
    );
}

function GroupPanel<T>({ columns, groupBy, valueKeys, auto, onGroupBy, onValues, onExpandAll, onCollapseAll }: { columns: Array<Column<T>>; groupBy: string[]; valueKeys: string[]; auto: boolean; onGroupBy: (g: string[]) => void; onValues: (v: string[] | null) => void; onExpandAll: () => void; onCollapseAll: () => void }) {
    const select = 'h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-2 text-base text-white sm:text-sm';
    const choices = (level: number) => columns.filter((c) => !groupBy.some((g, i) => g === c.key && i !== level));
    return (
        <div className='max-h-[60dvh] space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-slate-800 bg-slate-950 p-2'>
            <div className='space-y-2'>
                <p className='text-xs text-slate-400'>Group rows by up to {MAX_GROUP_LEVELS} columns. Each group shows its sum (Σ), simple average (x̄) and number of values (n).</p>
                {groupBy.map((key, level) => (
                    <div key={level} className='flex items-center gap-2'>
                        <span className='w-14 shrink-0 text-xs text-slate-400'>Level {level + 1}</span>
                        <select aria-label={`Group level ${level + 1}`} value={key} onChange={(e) => onGroupBy(groupBy.map((g, i) => (i === level ? e.target.value : g)))} className={select}>
                            {choices(level).map((c) => (
                                <option key={c.key} value={c.key}>
                                    {c.label}
                                </option>
                            ))}
                        </select>
                        <button type='button' aria-label={`Remove group level ${level + 1}`} onClick={() => onGroupBy(groupBy.filter((_, i) => i !== level))} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-red-400'>
                            <X className='h-4 w-4' />
                        </button>
                    </div>
                ))}
                {groupBy.length < MAX_GROUP_LEVELS && choices(groupBy.length).length > 0 && (
                    <select aria-label='Add a group level' value='' onChange={(e) => e.target.value && onGroupBy([...groupBy, e.target.value])} className={`${select} w-full`}>
                        <option value=''>{groupBy.length ? `Add level ${groupBy.length + 1}…` : 'Group by…'}</option>
                        {choices(groupBy.length).map((c) => (
                            <option key={c.key} value={c.key}>
                                {c.label}
                            </option>
                        ))}
                    </select>
                )}
                {groupBy.length > 0 && (
                    <div className='flex flex-wrap gap-2'>
                        <button type='button' onClick={onExpandAll} className='flex min-h-11 items-center rounded-xl border border-slate-700 px-3 text-xs text-slate-200'>Expand all</button>
                        <button type='button' onClick={onCollapseAll} className='flex min-h-11 items-center rounded-xl border border-slate-700 px-3 text-xs text-slate-200'>Collapse all</button>
                        <button type='button' onClick={() => onGroupBy([])} className='flex min-h-11 items-center rounded-xl px-3 text-xs text-slate-400 underline'>Remove grouping</button>
                    </div>
                )}
            </div>
            <div className='space-y-2 border-t border-slate-800 pt-2'>
                <div className='flex items-center justify-between gap-2'>
                    <p className='text-xs text-slate-400'>Value columns {auto ? '(detected automatically)' : '(chosen)'}</p>
                    {!auto && (
                        <button type='button' onClick={() => onValues(null)} className='flex min-h-11 items-center gap-1 text-xs text-emerald-300'>
                            <RotateCcw className='h-3 w-3' /> Detect again
                        </button>
                    )}
                </div>
                <ul className='flex flex-wrap gap-1'>
                    {columns.map((c) => {
                        const on = valueKeys.includes(c.key);
                        return (
                            <li key={c.key}>
                                <button type='button' aria-pressed={on} onClick={() => onValues(on ? valueKeys.filter((k) => k !== c.key) : [...valueKeys, c.key])} className={`flex min-h-11 items-center rounded-full px-3 text-xs ring-1 ${on ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/40' : 'text-slate-400 ring-slate-700'}`}>
                                    {on ? 'Σ ' : ''}
                                    {c.label}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}

function FormulaPanel<T>({ columns, formulas, onChange }: { columns: Array<Column<T>>; formulas: Array<{ f: Formula; error: string }>; onChange: (f: Formula[]) => void }) {
    const [name, setName] = useState('');
    const [mode, setMode] = useState<'quick' | 'custom'>('quick');
    const [quick, setQuick] = useState(QUICK[0].id);
    const [picked, setPicked] = useState<string[]>([]);
    const [expr, setExpr] = useState('');
    const [error, setError] = useState('');
    const q = QUICK.find((x) => x.id === quick) ?? QUICK[0];
    const select = 'h-11 min-w-0 w-full rounded-xl border border-slate-700 bg-slate-950 px-2 text-base text-white sm:text-sm';
    const ref = (key: string) => `[${columns.find((c) => c.key === key)?.label ?? key}]`;
    const built = mode === 'quick' ? (picked.length >= q.min ? q.build(picked.slice(0, q.max).map(ref)) : '') : expr;
    const add = () => {
        setError('');
        const label = name.trim();
        if (!label) return setError('Name the column.');
        if (label.length > 40) return setError('Use up to 40 characters for the name.');
        if (/[\u0000-\u001f<>`\\]/.test(label)) return setError('The name has characters that are not allowed.');
        if (columns.some((c) => c.label.toLowerCase() === label.toLowerCase()) || formulas.some((x) => x.f.label.toLowerCase() === label.toLowerCase())) return setError('A column with this name already exists.');
        if (formulas.length >= MAX_FORMULAS) return setError(`You can add up to ${MAX_FORMULAS} formula columns.`);
        if (mode === 'quick' && picked.length < q.min) return setError(`Choose at least ${q.min} columns.`);
        if (mode === 'quick' && picked.length > q.max) return setError(`Choose at most ${q.max} columns.`);
        try {
            parseFormula(built, (n) => columns.find((c) => c.label.trim().toLowerCase() === n.trim().toLowerCase())?.key ?? columns.find((c) => c.key === n.trim())?.key);
        } catch (e) {
            return setError(e instanceof FormulaError ? e.message : 'The formula is not valid.');
        }
        const key = `fx_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        onChange([...formulas.map((x) => x.f), { key, label, expr: built.trim() }]);
        setName('');
        setPicked([]);
        setExpr('');
    };
    return (
        <div className='max-h-[60dvh] space-y-3 overflow-y-auto overscroll-contain rounded-xl border border-slate-800 bg-slate-950 p-2'>
            {formulas.length > 0 && (
                <ul className='space-y-1'>
                    {formulas.map(({ f, error: err }) => (
                        <li key={f.key} className='flex items-start gap-2 rounded-lg border border-slate-800 px-3 py-2'>
                            <div className='min-w-0 flex-1'>
                                <p className='truncate text-sm font-medium text-white'>{f.label}</p>
                                <p className='break-words font-mono text-[11px] text-slate-400'>{f.expr}</p>
                                {err && <p className='text-xs text-red-400'>{err}</p>}
                            </div>
                            <button type='button' aria-label={`Remove formula ${f.label}`} onClick={() => onChange(formulas.filter((x) => x.f.key !== f.key).map((x) => x.f))} className='-my-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-red-400'>
                                <Trash2 className='h-4 w-4' />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className='space-y-2'>
                <p className='text-xs text-slate-400'>Add a column calculated from each row. Formula columns can be grouped, filtered, sorted and totalled like any other.</p>
                <input aria-label='Formula column name' value={name} maxLength={40} placeholder='Column name, e.g. Line total' onChange={(e) => setName(e.target.value)} className={select} />
                <div className='grid grid-cols-2 gap-2'>
                    {(['quick', 'custom'] as const).map((m) => (
                        <button key={m} type='button' aria-pressed={mode === m} onClick={() => setMode(m)} className={`flex min-h-11 items-center justify-center rounded-xl border text-xs ${mode === m ? 'border-emerald-500 bg-emerald-500/10 text-emerald-200' : 'border-slate-700 text-slate-300'}`}>
                            {m === 'quick' ? 'Simple' : 'Formula'}
                        </button>
                    ))}
                </div>
                {mode === 'quick' ? (
                    <>
                        <select aria-label='Calculation' value={quick} onChange={(e) => setQuick(e.target.value)} className={select}>
                            {QUICK.map((x) => (
                                <option key={x.id} value={x.id}>
                                    {x.label}
                                </option>
                            ))}
                        </select>
                        <p className='text-xs text-slate-400'>Choose {q.min === q.max ? q.min : `${q.min} to ${q.max}`} columns{q.min === 2 && q.max === 2 ? ' in order' : ''}:</p>
                        <ul className='flex flex-wrap gap-1'>
                            {columns.map((c) => {
                                const i = picked.indexOf(c.key);
                                return (
                                    <li key={c.key}>
                                        <button type='button' aria-pressed={i >= 0} onClick={() => setPicked((cur) => (i >= 0 ? cur.filter((k) => k !== c.key) : [...cur, c.key]))} className={`flex min-h-11 items-center rounded-full px-3 text-xs ring-1 ${i >= 0 ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/40' : 'text-slate-400 ring-slate-700'}`}>
                                            {i >= 0 ? `${i + 1}. ` : ''}
                                            {c.label}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                ) : (
                    <>
                        <textarea aria-label='Formula' rows={2} maxLength={300} value={expr} placeholder='e.g. [Quantity] * [Unit price]' onChange={(e) => setExpr(e.target.value)} className='w-full rounded-xl border border-slate-700 bg-slate-950 p-2 font-mono text-base text-white sm:text-sm' />
                        <select aria-label='Insert a column' value='' onChange={(e) => e.target.value && setExpr((x) => `${x}${x && !/[\s(,+\-*/]$/.test(x) ? ' ' : ''}${ref(e.target.value)}`)} className={select}>
                            <option value=''>Insert a column…</option>
                            {columns.map((c) => (
                                <option key={c.key} value={c.key}>
                                    {c.label}
                                </option>
                            ))}
                        </select>
                        <p className='text-[11px] leading-snug text-slate-500'>
                            Use + − × (*) ÷ (/) and brackets. Functions: {Object.entries(FUNCTIONS).filter(([k]) => k !== 'AVERAGE').map(([k, v]) => `${k} – ${v.help}`).join('; ')}. Empty cells count as 0 in arithmetic.
                        </p>
                    </>
                )}
                {built && <p className='break-words rounded-lg bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-300'>= {built}</p>}
                {error && <p role='alert' className='text-xs text-red-400'>{error}</p>}
                <button type='button' onClick={add} disabled={formulas.length >= MAX_FORMULAS} className='flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 text-sm font-medium text-emerald-300 disabled:opacity-40'>
                    <Plus className='h-4 w-4' />
                    Add formula column
                </button>
            </div>
        </div>
    );
}
