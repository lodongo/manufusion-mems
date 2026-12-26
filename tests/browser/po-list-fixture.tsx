import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import InventoryPendingPos from '../../src/org/InventoryPendingPos';
import PurchaseOrders from '../../src/org/PurchaseOrders';
import WorkflowActionsPanel from '../../src/org/WorkflowActionsPanel';
import UnifiedActions from '../../src/org/UnifiedActions';

await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { getIdToken: async () => 'fictional-browser-token' } });
const params = new URLSearchParams(location.search);
applyTheme(THEME_PRESETS[params.get('theme') === 'ocean' ? 2 : params.get('theme') === 'emerald' ? 0 : 1].theme);
const view = params.get('view');
createRoot(document.getElementById('root')!).render(<main className='min-w-0 max-w-full p-3 text-ink'><div className='flex h-14 items-center text-sm font-semibold'>Procurement</div>{view === 'inventory' ? <InventoryPendingPos/> : view === 'actions' ? <WorkflowActionsPanel/> : view === 'todo' ? <UnifiedActions uid='APPROVER'/> : <PurchaseOrders kind='orders'/>}</main>);
