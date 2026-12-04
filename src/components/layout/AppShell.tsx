import { Outlet, useLocation } from 'react-router-dom';
import { Suspense, useEffect, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { useUI } from './UIContext';
import { SearchOverlay } from './SearchOverlay';
import { Toaster } from '../ui/toast';
import { TaskDetailDrawer } from '../../features/tasks/TaskDetailDrawer';
import './workspace.css';

export function AppShell({ admin = false }: { admin?: boolean }) {
  const { setSearchOpen, openTaskId, openTask } = useUI();
  const [menuAt, setMenuAt] = useState<string | null>(null);
  const { pathname } = useLocation();
  const menuOpen = menuAt === pathname;

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuAt(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);

  return (
    <div className="workspace flex overflow-hidden bg-background text-foreground">
      <a className="workspace-skip" href="#workspace-main">Đến nội dung chính</a>
      {menuOpen && <button type="button" className="workspace-scrim" aria-label="Đóng điều hướng" onClick={() => setMenuAt(null)} />}
      <Sidebar admin={admin} mobileOpen={menuOpen} onNavigate={() => setMenuAt(null)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenSearch={() => setSearchOpen(true)} menuOpen={menuOpen} onToggleMenu={() => setMenuAt(menuOpen ? null : pathname)} />
        <main id="workspace-main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto">
          <div key={pathname} className="workspace-content">
            <Suspense fallback={<p className="text-sm text-muted-foreground" role="status">Đang tải trang…</p>}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
      <SearchOverlay />
      {openTaskId && <TaskDetailDrawer taskId={openTaskId} onClose={() => openTask(null)} />}
      <Toaster />
    </div>
  );
}
