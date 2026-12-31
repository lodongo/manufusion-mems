import type React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { firebaseAuth } from '../../src/firebase';
import { applyTheme, THEME_PRESETS } from '../../src/lib/site';
import { useHashRoute } from '../../src/lib/route';
import { DialogHost } from '../../src/components/dialogs';
import MaturityCatalogAdmin from '../../src/admin/MaturityCatalogAdmin';
import PublicContentPage from '../../src/admin/PublicContentPage';
import SitePage from '../../src/components/SitePage';
import OrganizationMaturity from '../../src/org/OrganizationMaturity';

await firebaseAuth.authStateReady();
Object.defineProperty(firebaseAuth, 'currentUser', { configurable: true, value: { uid: 'ME', getIdToken: async () => 'fictional-browser-token' } });
applyTheme(THEME_PRESETS[new URLSearchParams(location.search).get('theme') === 'emerald' ? 0 : 1].theme);
function App() {
    const route = useHashRoute(), [, section, tab, id] = route.split('/'); if (/^site(\/|$)/.test(route)) return <SitePage />;
    return <div className='mems-shell-org min-h-dvh bg-page text-ink'><header className='h-14 border-b border-line px-4 py-3'>Manufusion</header><main className='w-full min-w-0 px-4 py-3'>{section === 'web' ? <div style={{ '--mems-gutter': '0px' } as React.CSSProperties}><PublicContentPage canWrite /></div> : section === 'admin' ? <MaturityCatalogAdmin canWrite /> : <OrganizationMaturity tab={tab} selected={id ? decodeURIComponent(id) : ''} uid='ME' />}</main><footer data-fixture-footer className='fixed inset-x-0 bottom-0 z-40 flex h-9 items-center justify-center border-t border-line bg-panel'>Footer</footer><DialogHost /></div>;
}
createRoot(document.getElementById('root')!).render(<App />);
