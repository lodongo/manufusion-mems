import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import PositionsPage from '../../src/org/PositionsPage';

// Isolated fixture: the browser test supplies fictional records and intercepts every API call.
await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { getIdToken: async () => 'fictional-browser-token' } });
const theme = new URLSearchParams(location.search).get('theme') === 'emerald' ? 0 : 1;
applyTheme(THEME_PRESETS[theme].theme);
createRoot(document.getElementById('root')!).render(<div className='mems-shell-org min-h-dvh bg-page text-ink'>
    <header className='sticky top-0 z-20 flex h-14 items-center border-b border-line bg-page px-4'>Job roles</header>
    <main className='w-full min-w-0 max-w-none px-4 py-6'><PositionsPage canEdit code='ROL_000005' /></main>
    <footer data-fixture-footer className='fixed inset-x-0 bottom-0 z-40 flex h-9 items-center justify-center border-t border-line bg-panel'>Footer</footer>
</div>);
