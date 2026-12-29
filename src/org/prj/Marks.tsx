import type { Mark } from '../../shared/opportunity';

/** The person who raised the idea and the one who writes the business case. */
export interface People { creator: string; owner: string }
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
/** Who added a row and who changed it. Nothing is said where the author of the case did both. */
export function By({ mark, people, always }: { mark?: Mark; people?: People; always?: boolean }) {
    if (!mark) return null;
    const other = always || !people?.owner || mark.by !== people.owner, changed = !!mark.edBy && (always || mark.edBy !== people?.owner || other), idea = !!mark.by && mark.by === people?.creator && mark.by !== people?.owner;
    const text = [other && mark.byName ? `${idea ? 'From the idea of' : 'Added by'} ${mark.byName}${mark.at ? `, ${day(mark.at)}` : ''}` : '', changed ? `changed by ${mark.edName}, ${day(mark.edAt)}` : ''].filter(Boolean).join('; ');
    return text ? <span className='block text-xs text-soft'>{text.charAt(0).toUpperCase() + text.slice(1)}</span> : null;
}
