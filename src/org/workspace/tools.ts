import { BarChart3, CalendarDays, ClipboardList, FileText, Footprints, Mail, MessageCircle, Sun } from 'lucide-react';
/** The tools of the workspace, each with its own color. */
export const TOOLS = [
    { value: 'today', label: 'Today', icon: Sun, tone: '#f59e0b' }, { value: 'todo', label: 'To-do', icon: ClipboardList, tone: '#7c3aed' }, { value: 'chat', label: 'Chat', icon: MessageCircle, tone: '#059669' }, { value: 'calendar', label: 'Calendar', icon: CalendarDays, tone: '#e11d48' }, { value: 'mail', label: 'Email', icon: Mail, tone: '#0284c7' },
    { value: 'notepad', label: 'Notes', icon: FileText, tone: '#ca8a04' }, { value: 'gemba', label: 'Gemba', icon: Footprints, tone: '#ea580c' }, { value: 'tat', label: 'My times', icon: BarChart3, tone: '#4f46e5' },
] as const;
export type Tool = (typeof TOOLS)[number]['value'];
export const toolRoute = (v: string) => (v === 'mail' ? 'organization_home/mail' : `organization_home/quick/${v}`);
