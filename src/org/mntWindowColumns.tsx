import type { Column } from '../components/RichTable';
import { responsibleText, workGroupText } from './mntShared';
import type { MntData } from './MntWorkOrder';

/** Maintenance window table columns, shared by the window list and the weekly PM window's execution windows. */
const statusLabel = (w: MntData) => w.finalClosure?.at?'closed':(w.model === 'equipment_v2' ? '' : 'older line window · ') + String(w.status || '').replaceAll('_', ' ');
export const windowColumns: Array<Column<MntData>> = [
    {
        key: 'title',
        label: 'Window',
        value: (w) => `${w.title} ${w.id}`,
        render: (w) => (
            <span className="block min-w-[10rem]">
                <span className="block font-semibold text-ink">{w.title}</span>
                <span className="block font-mono text-xs text-muted">{w.id}</span>
            </span>
        ),
    },
    {key:'workGroup',label:'Work group',value:workGroupText},
    {key:'waitingStage',label:'Current action',value:w=>w.responsibility?.stage||''},
    {key:'waitingFor',label:'Waiting for (role & name)',value:responsibleText},
    { key: 'equipment', label: 'Equipment', value: (w) => (w.equipmentCode ? `${w.equipmentCode} ${w.equipmentName}` : w.lineName) },
    { key: 'start', label: 'Start', type: 'date', value: (w) => w.start, render: (w) => new Date(w.start).toLocaleString() },
    { key: 'duration', label: 'Duration (h)', type: 'number', value: (w) => w.durationHours ?? (Date.parse(w.end) - Date.parse(w.start)) / 3600000 },
    { key: 'end', label: 'End', type: 'date', value: (w) => w.end, render: (w) => new Date(w.end).toLocaleString(), hidden: true },
    { key: 'orders', label: 'Work orders', value: (w) => (w.workOrderIds || []).join(', ') },
    { key: 'status', label: 'Status', value: (w) => statusLabel(w) },
    { key: 'progress', label: 'Progress %', type: 'number', value: (w) => w.progress || 0 },
    { key: 'planner', label: 'Planner', value: (w) => w.plannedByName, hidden: true },
];
