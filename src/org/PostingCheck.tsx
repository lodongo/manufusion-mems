/**
 * Mandatory buyer verification of where each procurement line is charged (cost center and GL account),
 * shown in the confirmation of order creation and order confirmation. The server re-checks what is sent.
 */
export interface PostingLine {
    no?: number;
    itemName?: string;
    costCenterId?: string;
    costCenterCode?: string;
    costCenterName?: string;
    glCode?: string;
    glName?: string;
}
type KeyOf = (l: PostingLine, i: number) => string;

export const rqKey: KeyOf = (_l, i) => String(i + 1);
export const poKey: KeyOf = (l) => String(l.no);
export const VERIFY_ACK = 'I verified the cost center and GL account of every line.';

export function PostingCheck({ lines, keyOf }: { lines: PostingLine[]; keyOf: KeyOf }) {
    return (
        <div className='space-y-1'>
            <p className='text-sm font-semibold'>Verify where each line will be charged</p>
            <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-xs'>
                {lines.map((l, i) => (
                    <li key={keyOf(l, i)} className='rounded-lg border border-line px-2 py-1'>
                        <b>{keyOf(l, i)}.</b> {l.itemName || '—'} · cost center <b>{[l.costCenterCode, l.costCenterName].filter(Boolean).join(' ') || '—'}</b> · GL <b className='font-mono'>{l.glCode || '—'}</b> {l.glName || ''}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The body fields the server needs: the verification flag and what was verified, line by line. */
export const postingOf = (lines: PostingLine[], keyOf: KeyOf) => ({ postingVerified: true, posting: lines.map((l, i) => ({ key: keyOf(l, i), costCenterId: l.costCenterId || '', glCode: l.glCode || '' })) });

/** Where a received or accepted line posts: cost center, debit account (or the GL), GR/IR credit and any work order split. */
export interface ReceiptPostingLine {
    no: number;
    item?: string;
    costCenterId?: string;
    costCenterCode?: string;
    costCenterName?: string;
    glCode?: string;
    glName?: string;
    debitGlCode?: string;
    debitGlName?: string;
    creditGlCode?: string;
    creditGlName?: string;
    warehouse?: boolean;
    type?: string;
    split?: Array<{ code: string; name?: string; pct: number }> | null;
}
/** The debit account a receipt line posts to: inventory for stock, asset clearing for assets, the line GL otherwise. */
export const receiptDebitGl = (l: ReceiptPostingLine) => (l.warehouse || l.type === 'asset' ? l.debitGlCode || '' : l.glCode || l.debitGlCode || '');
export function ReceiptPostingCheck({ lines, title = 'Verify where each line posts' }: { lines: ReceiptPostingLine[]; title?: string }) {
    return (
        <div className='space-y-1'>
            <p className='text-sm font-semibold'>{title}</p>
            <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-xs'>
                {lines.map((l) => {
                    const gl = receiptDebitGl(l);
                    return (
                        <li key={l.no} className='rounded-lg border border-line px-2 py-1'>
                            <b>{l.no}.</b> {l.item || '—'} · {l.warehouse ? 'warehouse' : 'cost center'} <b>{[l.costCenterCode, l.costCenterName].filter(Boolean).join(' ') || '—'}</b>
                            {' '}· Dr <b className='font-mono'>{gl || 'not mapped'}</b> {gl === l.glCode ? l.glName : l.debitGlName}
                            {l.creditGlCode ? <> · Cr <span className='font-mono'>{l.creditGlCode}</span> {l.creditGlName || 'GR/IR'}</> : null}
                            {l.split?.length ? <span className='block text-soft'>Split (work order): {l.split.map((x) => `${x.code} ${x.pct}%`).join(', ')}</span> : null}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
export const receiptPostingOf = (lines: ReceiptPostingLine[]) => ({ postingVerified: true, posting: lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId || '', glCode: receiptDebitGl(l) })) });

/** Accounts a supplier invoice or payment posts to, for the capturer, preparer and every approver to verify. */
export interface PostingAccount { key: string; side: 'D' | 'C'; label: string; glCode: string; glName: string; costCenterId: string; costCenterCode: string; note: string }
export function AccountsCheck({ accounts, title = 'Verify the accounts it posts to' }: { accounts: PostingAccount[]; title?: string }) {
    return (
        <div className='space-y-1'>
            <p className='text-sm font-semibold'>{title}</p>
            <ul className='space-y-1 text-xs'>
                {accounts.map((a) => (
                    <li key={a.key} className='rounded-lg border border-line px-2 py-1'>
                        <b>{a.side === 'D' ? 'Dr' : 'Cr'}</b> <b className='font-mono'>{a.glCode || 'not mapped'}</b> {a.glName} · {a.label}
                        {a.costCenterCode ? ` · cost center ${a.costCenterCode}` : ''}{a.note ? ` · ${a.note}` : ''}
                    </li>
                ))}
            </ul>
            {accounts.some((a) => !a.glCode) && <p className='text-xs text-amber-500'>An account is not mapped: Finance must map it before this can post.</p>}
        </div>
    );
}
export const accountsOf = (accounts: PostingAccount[]) => ({ postingVerified: true, posting: accounts.map((a) => ({ key: a.key, costCenterId: a.costCenterId, glCode: a.glCode })) });
export const ACCOUNTS_ACK = 'I verified the GL accounts and cost centers it posts to.';
