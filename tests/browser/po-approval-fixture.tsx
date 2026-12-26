import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import PurchaseOrders from '../../src/org/PurchaseOrders';

await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { getIdToken: async () => 'fictional-browser-token' } });
const params = new URLSearchParams(location.search);
applyTheme(THEME_PRESETS[params.get('theme') === 'ocean' ? 2 : params.get('theme') === 'emerald' ? 0 : 1].theme);
const initialAction = params.get('action') === 'approve' ? 'approve' : params.get('action') === 'reject' ? 'reject' : undefined;
createRoot(document.getElementById('root')!).render(<main className='min-w-0 max-w-full p-3 text-ink'><div className='flex h-14 items-center text-sm font-semibold'>Procurement</div><PurchaseOrders kind='orders' id='PO00000001-V1' initialAction={initialAction} /></main>);
