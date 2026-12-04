import { useMemo } from 'react';
import { AlertTriangle, CalendarDays, CheckCheck, Clock, Inbox, InboxIcon, ShieldCheck, XCircle } from 'lucide-react';
import { useApp, useCurrentUser } from '../../store/AppContext';
import { visibleProjects } from '../../lib/roles';
import { useUI } from '../../components/layout/UIContext';
import type { Task } from '../../types';
import { Badge } from '../../components/ui/badge';
import { EmptyState, PageHeader } from '../../components/ui/feedback';
import { dueLabel, isOverdue } from '../../lib/format';
import { MyTaskRow } from './MyTaskRow';
import { needsTaskResponse } from './helpers';

export { ProjectTaskBoard } from './ProjectTaskBoard';

export function MyTasksPage() {
  const { state } = useApp();
  const { openTask } = useUI();
  const me = useCurrentUser();

  const groups = useMemo(() => {
    // Chỉ tính nhiệm vụ trong các dự án mình được thấy (đã tham gia; Admin thấy tất cả).
    const visibleIds = new Set(visibleProjects(state.projects, me).map((p) => p.id));
    const mine = state.tasks.filter((t) => t.assigneeIds.includes(me.id) && visibleIds.has(t.projectId));
    const g = {
      assigned: [] as Task[], overdue: [] as Task[], today: [] as Task[], upcoming: [] as Task[],
      active: [] as Task[], review: [] as Task[], declined: [] as Task[], done: [] as Task[],
    };
    for (const t of mine) {
      if (t.status === 'done') g.done.push(t);
      else if (t.responses?.[me.id]?.status === 'declined' || (!t.responses && t.declinedBy === me.id)) g.declined.push(t);
      else if (t.status === 'in_review') g.review.push(t);
      else if (needsTaskResponse(t, me.id)) g.assigned.push(t);
      else if (t.status === 'in_progress') g.active.push(t);
      else if (isOverdue(t.dueDate, t.status)) g.overdue.push(t);
      else if (dueLabel(t.dueDate, t.status).tone === 'today') g.today.push(t);
      else g.upcoming.push(t);
    }
    const byDue = (a: Task, b: Task) => (a.dueDate ?? 'zzz').localeCompare(b.dueDate ?? 'zzz');
    (Object.keys(g) as (keyof typeof g)[]).forEach((k) => g[k].sort(byDue));
    return g;
  }, [state.tasks, state.projects, me]);

  const total = Object.values(groups).reduce((sum, items) => sum + items.length, 0);

  const sections = [
    { key: 'assigned', title: 'Chờ phản hồi', icon: <InboxIcon className="h-4 w-4 text-primary" /> },
    { key: 'active', title: 'Đang thực hiện', icon: <Clock className="h-4 w-4 text-primary" /> },
    { key: 'overdue', title: 'Quá hạn', icon: <AlertTriangle className="h-4 w-4 text-destructive" /> },
    { key: 'today', title: 'Hôm nay', icon: <CalendarDays className="h-4 w-4 text-warning" /> },
    { key: 'upcoming', title: 'Sắp đến hạn', icon: <Clock className="h-4 w-4 text-primary" /> },
    { key: 'review', title: 'Chờ duyệt', icon: <ShieldCheck className="h-4 w-4 text-warning" /> },
    { key: 'declined', title: 'Đã từ chối', icon: <XCircle className="h-4 w-4 text-destructive" /> },
    { key: 'done', title: 'Đã hoàn thành', icon: <CheckCheck className="h-4 w-4 text-success" /> },
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Công việc của tôi" desc={`${total} nhiệm vụ được giao cho bạn`} />

      {total === 0 ? (
        <EmptyState
          icon={<Inbox className="h-6 w-6" />}
          title="Chưa có nhiệm vụ nào"
          desc="Các nhiệm vụ được giao cho bạn sẽ xuất hiện tại đây."
        />
      ) : (
        sections.map(
          (s) =>
            groups[s.key].length > 0 && (
              <section key={s.key} className="rounded-xl border bg-muted/40 p-3 sm:p-4">
                <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
                  {s.icon}
                  {s.title}
                  <Badge tone="muted">{groups[s.key].length}</Badge>
                </h2>
                <div className="flex flex-col gap-2">
                  {groups[s.key].map((t) => (
                    <MyTaskRow key={t.id} task={t} onOpen={() => openTask(t.id)} />
                  ))}
                </div>
              </section>
            ),
        )
      )}
    </div>
  );
}
