import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import { useHashRoute } from '../../src/lib/route';
import PurchaseRequirements from '../../src/org/PurchaseRequirements';

// This page is used only by the isolated browser test. Requests are intercepted with fictional records.
await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { getIdToken: async () => 'fictional-browser-token' } });
const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'ocean' ? 2 : params.get('theme') === 'emerald' ? 0 : 1;
applyTheme(THEME_PRESETS[theme].theme);
function Fixture() {
    const route = useHashRoute();
    return <main className='min-w-0 max-w-full p-3 text-ink'>
        <div className='flex h-14 items-center text-sm font-semibold'>Procurement</div>
        <PurchaseRequirements id='REQ000000012' sub='item' no={params.get('edit') === '1' ? '10' : 'new'} view={route.split('/')[5]} />
    </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
