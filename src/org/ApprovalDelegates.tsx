import { Screen } from '../components/screen';
import { Delegations } from './ProcurementControlsSetup';

/** Who approves for me while I am away. */
export default function ApprovalDelegates() {
    return <Screen title='Approval delegates' eyebrow='Procurement'><Delegations /></Screen>;
}
