import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import ProjectManagement from '../../src/org/prj/ProjectManagement';

await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { getIdToken: async () => 'fictional-browser-token' } });
applyTheme(THEME_PRESETS[new URLSearchParams(location.search).get('theme') === 'emerald' ? 0 : 1].theme);
createRoot(document.getElementById('root')!).render(<div className='mems-shell-org min-h-dvh bg-page text-ink'><header className='h-14 border-b border-line px-4 py-3'>Projects</header><main className='w-full min-w-0 px-4 py-3'><ProjectManagement submodule='prj_ideas' selected='IDEA_2026_000001' /></main><footer data-fixture-footer className='fixed inset-x-0 bottom-0 z-40 flex h-9 items-center justify-center border-t border-line bg-panel'>Footer</footer></div>);
