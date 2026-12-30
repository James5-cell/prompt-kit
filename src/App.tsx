import { lazy, Suspense, useEffect, useState } from 'react';
import { createBrowserRouter, RouterProvider, Routes, Route, ScrollRestoration, useLocation } from 'react-router-dom';
import { db } from './storage/db';
import { initFirebase } from './storage/firebase';
import { AuthProvider } from './auth/AuthContext';
import PageErrorBoundary from './components/PageErrorBoundary';
import SEOHead from './components/SEOHead';
import breakpoints from './design/breakpoints.json';
const Layout = lazy(() => import('./components/Layout'));
const PromptKitMascot = lazy(() => import('./mascot/Mascot'));
const PromptList = lazy(() => import('./pages/PromptList'));
const PromptEditor = lazy(() => import('./pages/PromptEditor'));
const PromptRunner = lazy(() => import('./pages/PromptRunner'));
const PromptDetail = lazy(() => import('./pages/PromptDetail'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Settings = lazy(() => import('./pages/Settings'));
const SkillLab = lazy(() => import('./pages/SkillLab'));
const DevLibrary = lazy(() => import('./pages/DevLibrary'));
const AIInsights = lazy(() => import('./pages/AIInsights'));
const Admin = lazy(() => import('./pages/Admin'));
const About = lazy(() => import('./pages/About'));
import PostSomaAnalytics from './components/PostSomaAnalytics';
import './App.css';

initFirebase();

const pageLoading = <div role="status" className="p-8 text-muted">正在加载页面…</div>;

/**
 * Conditionally wraps children in Layout sidebar.
 * Public routes (e.g. /p/:id) render without the sidebar.
 */
function ConditionalLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const isPublicRoute = location.pathname.startsWith('/p/');

  if (isPublicRoute) {
    return <>{children}</>;
  }
  return <Layout>{children}</Layout>;
}

function AppShell() {
  const location = useLocation();
  const [showMascot, setShowMascot] = useState(false);
  const hideMascot = ['/settings', '/admin'].includes(location.pathname) ||
    location.pathname.startsWith('/p/') || location.pathname.startsWith('/prompts/');

  useEffect(() => {
    void db.init().catch(() => {});
  }, []);

  useEffect(() => {
    const viewport = window.matchMedia(`(min-width: ${breakpoints.m}px)`);
    const show = () => setShowMascot(true);
    let cancelIdle: (() => void) | undefined;
    function updateMascot() {
      cancelIdle?.();
      if (!viewport.matches) {
        setShowMascot(false);
      } else if ('requestIdleCallback' in window) {
        const idle = window.requestIdleCallback(show, { timeout: 2000 });
        cancelIdle = () => window.cancelIdleCallback(idle);
      } else {
        const timer = setTimeout(show, 1000);
        cancelIdle = () => clearTimeout(timer);
      }
    }
    updateMascot();
    viewport.addEventListener('change', updateMascot);
    return () => {
      cancelIdle?.();
      viewport.removeEventListener('change', updateMascot);
    };
  }, []);

  return (
    <>
      <PostSomaAnalytics />
      <ScrollRestoration getKey={location => location.pathname + location.search} />
      <AuthProvider>
        <PageErrorBoundary>
          <Suspense fallback={pageLoading}>
            <ConditionalLayout>
              <Suspense fallback={pageLoading}>
                <Routes>
                  {/* ── Public routes (no sidebar) ────────────────────── */}
                  <Route path="/p/:id" element={<PromptDetail />} />

                  {/* ── Studio routes (with sidebar) ──────────────────── */}
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/prompts" element={<PromptList />} />
                  <Route path="/prompts/new" element={<PromptEditor />} />
                  <Route path="/prompts/:id" element={<PromptEditor />} />
                  <Route path="/prompts/:id/run" element={<PromptRunner />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="/skill-lab" element={<SkillLab />} />
                  <Route path="/dev-library" element={<DevLibrary />} />
                  <Route path="/ai-insights" element={<AIInsights />} />
                  <Route path="/about" element={<About />} />
                  <Route path="*" element={<div className="p-8"><SEOHead title="頁面不存在" noindex /><h1 className="text-xl">页面不存在</h1><a href="/dashboard" className="btn-primary mt-4 inline-block">返回指令库首页</a></div>} />
                </Routes>
              </Suspense>
            </ConditionalLayout>
          </Suspense>
        </PageErrorBoundary>
        {showMascot && !hideMascot && <Suspense fallback={null}><PromptKitMascot /></Suspense>}
      </AuthProvider>
    </>
  );
}

const router = createBrowserRouter([{ path: '*', element: <AppShell /> }]);
function App() { return <RouterProvider router={router} />; }

export default App;
