import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, Menu, Bell, Sun, Moon, ChevronRight, LogOut, Settings as SettingsIcon, ShieldCheck } from 'lucide-react';
import { useApp, useCurrentUser } from '../../store/AppContext';
import { canAccessAdmin } from '../../lib/roles';
import { Avatar } from '../ui/avatar';
import { Dropdown, DropdownItem, DropdownSeparator, DropdownLabel } from '../ui/dropdown';
import { fmtDateTime } from '../../lib/format';

const CRUMBS: Record<string, string> = {
  '': 'Tổng quan',
  projects: 'Dự án',
  tasks: 'Dự án',
  'my-tasks': 'Công việc của tôi',
  calendar: 'Lịch',
  timeline: 'Timeline',
  team: 'Nhân sự',
  notifications: 'Thông báo',
  settings: 'Cài đặt',
  overview: 'Tổng quan',
  approvals: 'Phê duyệt',
  users: 'Nhân sự',
  logs: 'Nhật ký',
};

export function Header({ onOpenSearch, menuOpen, onToggleMenu }: {
  onOpenSearch: () => void; menuOpen: boolean; onToggleMenu: () => void;
}) {
  const { state, dispatch, signOut } = useApp();
  const user = useCurrentUser();
  const isAdmin = canAccessAdmin(user.role, user.isSuperAdmin);
  const location = useLocation();
  const navigate = useNavigate();

  const parts = location.pathname.split('/').filter(Boolean);
  // Bỏ tiền tố /user hoặc /admin, lấy đúng tên tab đang mở.
  const seg = parts[1] ?? '';
  const adminArea = parts[0] === 'admin';
  const crumb = adminArea && seg === 'settings' ? 'Cấu hình' : CRUMBS[seg] ?? 'Tổng quan';
  const notifs = state.notifications.filter((n) => n.userId === state.currentUserId).slice(0, 6);
  const unread = state.notifications.filter((n) => n.userId === state.currentUserId && !n.read).length;

  return (
    <header className="workspace-header">
      <button type="button" className="workspace-menu" aria-label="Điều hướng" aria-expanded={menuOpen}
        aria-controls="workspace-navigation" onClick={onToggleMenu}><Menu className="h-5 w-5" /></button>
      <nav className="flex min-w-0 items-center gap-1.5 text-sm" aria-label="Đường dẫn">
        <Link to={adminArea ? "/admin/overview" : "/user"} className="hidden text-muted-foreground hover:text-foreground sm:block">{adminArea ? 'Quản trị' : 'Nexus'}</Link>
        <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:block" />
        <span className="truncate font-semibold" aria-current="page">{crumb}</span>
      </nav>

      <div className="flex-1" />

      <button
        onClick={onOpenSearch}
        className="hidden md:flex h-9 w-64 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground hover:bg-accent"
      >
        <Search className="h-4 w-4" />
        <span className="flex-1 text-left">Tìm kiếm...</span>
        <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] font-semibold">Ctrl K</kbd>
      </button>
      <button
        onClick={onOpenSearch}
        className="md:hidden rounded-md p-2 hover:bg-accent text-muted-foreground"
        aria-label="Tìm kiếm"
      >
        <Search className="h-5 w-5" />
      </button>

      <Dropdown
        panelClassName="workspace-notification-panel w-[420px] max-w-[calc(100vw-2rem)]"
        trigger={
          <button className="relative rounded-md p-2 hover:bg-accent text-muted-foreground" aria-label="Thông báo">
            <Bell className="h-5 w-5" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
                {unread}
              </span>
            )}
          </button>
        }
      >
        <DropdownLabel>Thông báo</DropdownLabel>
        {notifs.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">Không có thông báo nào.</p>}
        {notifs.map((n) => (
          <button
            key={n.id}
            onClick={() => {
              dispatch({ type: 'NOTIF_READ', id: n.id });
              if (!n.link) return;
              // Thông báo xin tham gia dự án: mở thẳng tab Hoạt động của dự án đó.
              if (n.kind === 'member' && /^\/user\/projects\/[^/?#]+$/.test(n.link)) {
                navigate(`${n.link}?tab=activity`);
              } else if (!n.link.startsWith('/admin/') || isAdmin) {
                navigate(n.link);
              } else {
                navigate('/user/projects');
              }
            }}
            className="flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left hover:bg-accent"
          >
            {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />}
            <span className={n.read ? 'ml-4' : ''}>
              <span className="block text-sm font-medium">{n.title}</span>
              <span className="block text-xs text-muted-foreground line-clamp-2">{n.body}</span>
              <span className="block text-[11px] text-muted-foreground mt-0.5">{fmtDateTime(n.createdAt)}</span>
            </span>
          </button>
        ))}
        <DropdownSeparator />
        <DropdownItem label="Xem tất cả thông báo" onClick={() => navigate('/user/notifications')} />
      </Dropdown>

      <button
        onClick={() => dispatch({ type: 'SET_THEME', theme: state.theme === 'light' ? 'dark' : 'light' })}
        className="rounded-md p-2 hover:bg-accent text-muted-foreground"
        aria-label="Đổi giao diện"
      >
        {state.theme === 'light' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
      </button>

      <Dropdown
        trigger={
          <button aria-label="Menu tài khoản" className="flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-2 transition hover:bg-accent focus:outline-none">
            <Avatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
            {isAdmin && (
              <span className="hidden items-center gap-1 rounded-full bg-primary/10 sm:inline-flex px-2 py-0.5 text-xs font-semibold text-primary">
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin
              </span>
            )}
          </button>
        }
      >
        <div className="flex items-center gap-3 px-3 py-2.5">
          <Avatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              {isAdmin && (
                <span className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  Admin
                </span>
              )}
            </div>
            <p className="truncate text-xs font-mono text-muted-foreground">
              {user.username}
            </p>
          </div>
        </div>
        <DropdownSeparator />
        {isAdmin && (
          <>
            <DropdownItem
              icon={<ShieldCheck className="h-4 w-4 text-primary" />}
              label="Trang quản trị"
              onClick={() => navigate('/admin/overview')}
            />
            <DropdownSeparator />
          </>
        )}
        <DropdownItem icon={<SettingsIcon className="h-4 w-4" />} label="Cài đặt" onClick={() => navigate('/user/settings')} />
        <DropdownSeparator />
        <DropdownItem
          icon={<LogOut className="h-4 w-4" />}
          label="Đăng xuất"
          danger
          onClick={() => { void signOut(); navigate('/login'); }}
        />
      </Dropdown>
    </header>
  );
}

