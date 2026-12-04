
import { Link, NavLink } from 'react-router-dom';
import {
  ArrowLeft, Bell, Briefcase, CalendarDays, ChevronsLeft, ChevronsRight,
  Hexagon, History, LayoutDashboard, ListChecks, Milestone, Settings, ShieldCheck, Users,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useApp, useCurrentUser } from '../../store/AppContext';
import { canAccessAdmin } from '../../lib/roles';
import { Avatar } from '../ui/avatar';

const USER_NAV = [
  { to: '/user', label: 'Tổng quan', icon: LayoutDashboard, end: true },
  { to: '/user/projects', label: 'Dự án', icon: Briefcase },
  { to: '/user/my-tasks', label: 'Công việc của tôi', icon: ListChecks },
  { to: '/user/calendar', label: 'Lịch', icon: CalendarDays },
  { to: '/user/timeline', label: 'Timeline', icon: Milestone },
  { to: '/user/team', label: 'Nhân sự', icon: Users },
  { to: '/user/notifications', label: 'Thông báo', icon: Bell },
  { to: '/user/settings', label: 'Cài đặt', icon: Settings },
];

const ADMIN_NAV = [
  { to: '/admin/overview', label: 'Tổng quan', icon: LayoutDashboard, end: true },
  { to: '/admin/approvals', label: 'Phê duyệt', icon: ShieldCheck },
  { to: '/admin/users', label: 'Nhân sự', icon: Users },
  { to: '/admin/projects', label: 'Dự án', icon: Briefcase },
  { to: '/admin/logs', label: 'Nhật ký', icon: History },
  { to: '/admin/settings', label: 'Cấu hình', icon: Settings },
];

export function Sidebar({ admin, mobileOpen, onNavigate }: { admin: boolean; mobileOpen: boolean; onNavigate: () => void }) {
  const { state, dispatch } = useApp();
  const user = useCurrentUser();
  const collapsed = state.sidebarCollapsed;
  const unread = state.notifications.filter((n) => n.userId === user.id && !n.read).length;
  const pending = state.projectRequests.filter((r) => r.status === 'pending' && r.type !== 'join_project' && r.type !== 'invite_member').length;
  const navigation = admin ? ADMIN_NAV : USER_NAV;

  return (
    <aside id="workspace-navigation" className={cn('workspace-sidebar', collapsed && 'is-collapsed', mobileOpen && 'is-open')}>
      <Link to={admin ? '/admin/overview' : '/user'} onClick={onNavigate} className="workspace-brand" aria-label="Nexus · Tổng quan">
        <span className="workspace-mark"><Hexagon className="h-5 w-5" /></span>
        <span className="workspace-nav-text min-w-0">
          <strong className="block text-lg font-bold tracking-tight">Nexus</strong>
          <span className="block truncate text-xs text-slate-300">{admin ? 'Quản trị workspace' : state.workspace.name}</span>
        </span>
      </Link>

      <nav aria-label={admin ? 'Điều hướng quản trị' : 'Điều hướng chính'} className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {navigation.map(({ to, label, icon: Icon, end }) => {
            const count = to === '/user/notifications' ? unread : to === '/admin/approvals' ? pending : 0;
            return (
              <li key={to}>
                <NavLink to={to} end={end} onClick={onNavigate} title={label} aria-label={label} className="workspace-nav-link">
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="workspace-nav-text flex-1 truncate">{label}</span>
                  {count > 0 && <span className="workspace-nav-text workspace-nav-count">{count}</span>}
                </NavLink>
              </li>
            );
          })}
        </ul>
        {(admin || canAccessAdmin(user.role, user.isSuperAdmin)) && (
          <NavLink to={admin ? '/user' : '/admin/overview'} onClick={onNavigate} title={admin ? 'Về trang người dùng' : 'Trang quản trị'}
            aria-label={admin ? 'Về trang người dùng' : 'Trang quản trị'} className="workspace-nav-link mt-5">
            {admin ? <ArrowLeft className="h-[18px] w-[18px] shrink-0" /> : <ShieldCheck className="h-[18px] w-[18px] shrink-0" />}
            <span className="workspace-nav-text">{admin ? 'Về trang người dùng' : 'Trang quản trị'}</span>
          </NavLink>
        )}
      </nav>

      <div className="workspace-sidebar-footer">
        <Link to="/user/settings" onClick={onNavigate} className="workspace-nav-link" aria-label="Cài đặt tài khoản" title="Cài đặt tài khoản">
          <Avatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
          <span className="workspace-nav-text min-w-0">
            <span className="block truncate font-semibold">{user.name}</span>
            <span className="block truncate text-xs text-slate-300">{user.username || (admin ? 'Quản trị viên' : 'Thành viên')}</span>
          </span>
        </Link>
        <button type="button" aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          className="workspace-collapse" onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Thu gọn</>}
        </button>
      </div>
    </aside>
  );
}
