/**
 * Mandatory verification of the cost center and GL account of procurement lines (requirements and purchase orders),
 * and the responsibility notice an approver of a purchase order must accept.
 */
export type VerifiedLine = { key: string; costCenterId: string; glCode: string };

/** Problems when the confirmed cost centers / GL accounts do not match the lines as they stand now. */
export function verificationProblems(lines: VerifiedLine[], confirmed: unknown): string[] {
    if (!Array.isArray(confirmed)) return ['Verify the cost center and GL account of every line.'];
    const out: string[] = [];
    for (const l of lines) {
        const c = confirmed.find((x) => x && String((x as VerifiedLine).key) === l.key) as VerifiedLine | undefined;
        if (!c) { out.push('Verify the cost center and GL account of every line.'); break; }
        if (String(c.costCenterId || '') !== l.costCenterId) out.push(`Line ${l.key}: the cost center changed. Review it again.`);
        else if (String(c.glCode || '') !== l.glCode) out.push(`Line ${l.key}: the GL account changed. Review it again.`);
    }
    return [...new Set(out)].slice(0, 5);
}

export const RESPONSIBILITY_VERSION = 1;
/** The notice shown to a purchase order approver (also recorded, versioned, with the approval). */
export function responsibilityNotice(o: { amount: string; vendor: string; level: string | number; position: string }): string {
    return `You are approving a commitment of ${o.amount} to ${o.vendor} at level ${o.level}${o.position ? ` as ${o.position}` : ''}. `
        + 'By approving you confirm, under the authority delegated to you in the Chart of Authority, that the purchase is necessary, '
        + 'within budget, fairly priced against the quotations, and charged to the correct cost centers and GL accounts. '
        + 'You are personally accountable for this decision: your name, position and the time are recorded permanently with the order and in the audit trail, '
        + 'and approving outside your authority or without due review may lead to disciplinary action.';
}
export const RESPONSIBILITY_ACKNOWLEDGEMENT = 'I have read the notice and accept personal responsibility for this approval.';
