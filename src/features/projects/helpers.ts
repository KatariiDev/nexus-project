import { dueLabel } from '../../lib/format';
import type { Project } from '../../types';

export function projectDueLabel(project: Pick<Project, 'endDate' | 'status'>) {
  return dueLabel(project.endDate, project.status === 'completed' ? 'done' : undefined);
}

export const DUE_TONE_CLASS: Record<string, string> = {
  overdue: 'text-destructive',
  today: 'text-warning',
  tomorrow: 'text-primary',
  soon: 'text-primary',
  done: 'text-success',
  normal: 'text-muted-foreground',
};
