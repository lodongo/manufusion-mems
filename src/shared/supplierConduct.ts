// The code of conduct every supplier signs, and the questions a high-risk supplier answers. The questions follow the
// seven subjects of ISO 20400: governance, human rights, labour, environment, fair operation, customers, community.

export const CONDUCT_VERSION = 1;
export const CONDUCT: Array<{ title: string; text: string }> = [
    { title: 'Honest business', text: 'We do not offer, give, ask for or accept bribes, kickbacks, facilitation payments or hidden commissions. We do not fix prices, share out customers or agree offers with competitors.' },
    { title: 'Conflicts of interest', text: 'We tell the buyer at once when an owner, director or employee of ours has a personal or family tie to anyone who takes part in the purchase.' },
    { title: 'People', text: 'We use no child labour and no forced or bonded labour. We keep no identity papers or deposits of workers. Everyone may join a union, and nobody is discriminated against or harassed.' },
    { title: 'Pay and hours', text: 'We pay at least the legal wage, on time, and keep working hours and rest within the law.' },
    { title: 'Safety', text: 'We provide a safe workplace, the right protective equipment and training, and report serious accidents that happen while we work for the buyer.' },
    { title: 'Environment', text: 'We hold the permits we need, handle waste and chemicals lawfully, and work to use less energy, water and material.' },
    { title: 'Products', text: 'What we deliver is genuine, safe and as described, and we can show where it comes from.' },
    { title: 'Information', text: 'We protect the buyer\'s information and personal data, use it only for the order, and report a loss or breach at once.' },
    { title: 'Sanctions', text: 'Neither we nor our owners are under sanctions, and we do not supply from sanctioned parties. We tell the buyer when our owners or directors change.' },
    { title: 'Our own suppliers', text: 'We expect the same from the suppliers and subcontractors we use for the buyer.' },
    { title: 'Checks and concerns', text: 'We answer reasonable questions about this code and accept a visit after notice. We raise concerns openly and never punish anyone who does.' },
];

export type Answer = 'yes' | 'partly' | 'no' | 'na';
export interface Question { id: string; subject: string; text: string; weight: number; proof: boolean; must?: boolean }
export const QUESTIONS_VERSION = 1;
export const QUESTIONS: Question[] = [
    { id: 'gov1', subject: 'Governance', text: 'Is a named manager responsible for ethics, labour and environmental matters?', weight: 1, proof: false },
    { id: 'gov2', subject: 'Governance', text: 'Do you have a written anti-bribery policy that staff are trained on?', weight: 2, proof: true, must: true },
    { id: 'hr1', subject: 'Human rights', text: 'Do you check the age of every worker before they start?', weight: 2, proof: true, must: true },
    { id: 'hr2', subject: 'Human rights', text: 'Can workers raise a complaint without fear, and is it followed up?', weight: 1, proof: false },
    { id: 'lab1', subject: 'Labour', text: 'Are all workers paid at least the legal wage with a written contract?', weight: 2, proof: true, must: true },
    { id: 'lab2', subject: 'Labour', text: 'Do you record accidents, and act on the causes?', weight: 2, proof: true },
    { id: 'lab3', subject: 'Labour', text: 'Do you hold a safety certificate such as ISO 45001, or a safety inspection from the last two years?', weight: 1, proof: true },
    { id: 'env1', subject: 'Environment', text: 'Do you hold every environmental permit your activity needs?', weight: 2, proof: true, must: true },
    { id: 'env2', subject: 'Environment', text: 'Do you measure energy, water, waste or emissions and have a plan to reduce them?', weight: 1, proof: false },
    { id: 'env3', subject: 'Environment', text: 'Is waste, and hazardous waste above all, handed only to licensed handlers?', weight: 1, proof: true },
    { id: 'fair1', subject: 'Fair operation', text: 'Do you check your own main suppliers for the points in the code of conduct?', weight: 1, proof: false },
    { id: 'fair2', subject: 'Fair operation', text: 'In the last five years, was your company free of convictions for bribery, fraud or unfair competition?', weight: 2, proof: false, must: true },
    { id: 'cust1', subject: 'Customers', text: 'Can you trace what you deliver back to its origin, and recall it if it is unsafe?', weight: 1, proof: false },
    { id: 'com1', subject: 'Community', text: 'Do you hire, train or buy locally where you work?', weight: 1, proof: false },
];
export const QUESTIONNAIRE_MONTHS = 12;

export interface Given { id: string; answer: Answer; note: string; fileId?: string }
const POINTS: Record<Answer, number | null> = { yes: 1, partly: 0.5, no: 0, na: null };
/** What still stops the supplier from sending its answers. */
export function answerGaps(given: Given[]): string[] {
    const out: string[] = [];
    for (const q of QUESTIONS) {
        const a = given.find((x) => x.id === q.id);
        if (!a || !(a.answer in POINTS)) { out.push(`${q.subject}: answer missing`); continue; }
        if (q.proof && a.answer === 'yes' && !a.fileId) out.push(`${q.subject}: attach proof`);
        if (a.answer !== 'yes' && a.note.trim().length < 5) out.push(`${q.subject}: a short explanation`);
    }
    return out;
}
/** 0 to 100 from the answers the reviewer accepted. An answer the reviewer did not accept counts as no. */
export function sustainabilityScore(given: Given[], refused: string[]): { score: number; missed: string[] } {
    let sum = 0, weights = 0;
    const missed: string[] = [];
    for (const q of QUESTIONS) {
        const a = given.find((x) => x.id === q.id), p = refused.includes(q.id) ? 0 : a ? POINTS[a.answer] : 0;
        if (p === null) continue;
        weights += q.weight; sum += p * q.weight;
        if (q.must && p < 1) missed.push(q.text);
    }
    return { score: weights ? Math.round((sum / weights) * 100) : 0, missed };
}
