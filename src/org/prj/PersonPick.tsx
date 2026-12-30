import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import { SelectField } from '../../components/ui';

export interface Picked { uid: string; name: string; outside?: true }
/** Work goes to the project team. Everyone else shows only after this is asked for, and is marked as not in the team. */
export default function PersonPick({ label, value, users, members, onPick, empty = 'Choose', hint, id }: { label: string; value: string; users: Array<{ id: string; name: string }>; members: string[]; onPick: (u: Picked | null) => void; empty?: string; hint?: string; id?: string }) {
    const [every, setEvery] = useState(false), team = users.filter((u) => members.includes(u.id)), rest = users.filter((u) => !members.includes(u.id)), chosen = rest.find((u) => u.id === value);
    return <div className='space-y-1'><SelectField id={id} label={label} value={value} hint={chosen ? 'Not in the project team' : hint} onChange={(e) => { const u = users.find((x) => x.id === e.target.value); onPick(u ? { uid: u.id, name: u.name, ...(members.includes(u.id) ? {} : { outside: true as const }) } : null); }}>
        <option value=''>{empty}</option><optgroup label='Project team'>{team.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</optgroup>{(every || chosen) && <optgroup label='Not in the team'>{(every ? rest : [chosen!]).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</optgroup>}
    </SelectField>{rest.length > 0 && <button type='button' aria-pressed={every} onClick={() => setEvery(!every)} className='flex min-h-11 items-center gap-2 text-sm font-semibold text-brand'><UsersRound aria-hidden className='h-4 w-4' />{every ? 'Only the project team' : 'Include everyone'}</button>}</div>;
}
