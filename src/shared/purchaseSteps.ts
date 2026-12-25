// The seven steps of every purchase, in the same words on every screen, with the person responsible. Nobody does two
// neighbouring steps of the same purchase: the server checks that on each record.

export interface PurchaseStepInfo { key: string; name: string; does: string; by: string }
export const PURCHASE_STEPS: PurchaseStepInfo[] = [
    { key: 'Requirement', name: 'Say what is needed', does: 'The need, quantity, date and cost center. No supplier and no price.', by: 'Requester, then their manager' },
    { key: 'Quotation', name: 'Compare suppliers', does: 'Suppliers quote on equal terms. People who do not run the purchase compare the offers.', by: 'Buyer and evaluators' },
    { key: 'Requisition', name: 'Confirm the choice', does: 'The requester confirms the item, price and supplier.', by: 'Requester' },
    { key: 'Order', name: 'Approve and order', does: 'Checked, approved at the level its value asks for, then sent.', by: 'Buyer, then approvers' },
    { key: 'Delivery', name: 'Receive and check', does: 'Someone who neither bought nor approved it receives it. Goods that need it are inspected.', by: 'Receiver and inspector' },
    { key: 'Invoice', name: 'Match the invoice', does: 'Compared with the order and the receipt, then approved.', by: 'Accounts payable' },
    { key: 'Payment', name: 'Pay', does: 'Prepared and approved by people who never touched the supplier\'s bank details.', by: 'Finance' },
];
export type StepState = 'done' | 'now' | 'next' | 'stopped' | 'skipped';
/** The state of each step, from where the purchase stands. An emergency starts at the order. */
export function stepStates(at: number, done: boolean, stopped: boolean, first = 0): StepState[] {
    return PURCHASE_STEPS.map((_, i) => (i < first ? 'skipped' : done || i < at ? 'done' : i === at ? (stopped ? 'stopped' : 'now') : stopped ? 'skipped' : 'next'));
}
