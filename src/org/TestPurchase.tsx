import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert } from '../components/ui';
import { Badge, Button } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';

interface Plan { documents: string[]; suppliers: string[]; planned: boolean }
const PATH = '/api/org/procurement/test/continue';

/** Marks a test purchase, or lets the super admin go on with a real one as a test. The server decides whether it is offered. */
export default function TestPurchase({ id, test, offer, onDone }: { id: string; test?: boolean; offer?: boolean; onDone: () => void }) {
    const confirm = useConfirm(), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    if (test) return <Badge tone='danger'>TEST</Badge>;
    if (!offer) return null;
    const start = async () => {
        setBusy(true);
        setProblem('');
        try {
            const plan = await callBackend<Plan>(PATH, { id });
            confirm.ask(
                {
                    title: 'Continue as test',
                    message: (
                        <div className='space-y-2'>
                            <p>You can then take every step and approval yourself. Nothing is posted, bought or sent to a supplier.</p>
                            <p className='break-words font-semibold text-ink'>{plan.documents.join(', ')}</p>
                            {plan.suppliers.length > 0 && <p>The links already sent to {plan.suppliers.join(', ')} stop working. They are not told.</p>}
                            {plan.planned && <p>What this was raised for will not be supplied. Raise it again if it is really needed.</p>}
                        </div>
                    ),
                    confirmLabel: 'Continue as test',
                    acknowledge: 'This cannot be undone.',
                },
                async () => {
                    await callBackend(PATH, { id, confirm: true, documents: plan.documents });
                    onDone();
                }
            );
        } catch (e) {
            setProblem(messageOf(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <>
            <Button variant='secondary' busy={busy} onClick={() => void start()}><FlaskConical className='mr-1 h-4 w-4' /> Continue as test</Button>
            {problem && <div className='basis-full'><Alert tone='error'>{problem}</Alert></div>}
            {confirm.sheet}
        </>
    );
}
