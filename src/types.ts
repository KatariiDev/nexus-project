export type WorkspaceRole = 'admin' | 'member';

export type ProjectStatus = 'planning' | 'active' | 'paused' | 'completed' | 'archived';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done';

export interface User {
  id: string;
  name: string;
  email: string;
  title: string;
  role: WorkspaceRole;
  status: 'active' | 'invited';
  workload?: number; // 0-100 estimated capacity
  /** Admin tổng: quản lý tất cả workspace (vượt ra ngoài role trong từng workspace). */
  isSuperAdmin?: boolean;
  /** Ảnh đại diện (dùng ở một số trang từ PR #12). */
  avatarUrl?: string;
  /** Tên đăng nhập hiển thị (dùng ở SettingsPage từ PR #12). */
  username?: string;
}

export interface Workspace {
  id: string;
  name: string;
  timezone: string;
  /** Số ngày hiệu lực của lời mời vào dự án mới (mặc định 3). */
  inviteExpiryDays?: number;
}

export interface Project {
  id: string;
  workspaceId?: string;
  code: string;
  name: string;
  description: string;
  status: ProjectStatus;
  priority: Priority;
  startDate: string;
  endDate: string;
  managerId: string;
  memberIds: string[];
  budget?: number;
  budgetUsed?: number;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskResponse = { status: 'accepted' | 'declined'; reason?: string; at?: string };

export interface Task {
  id: string;
  code: string;
  title: string;
  description: string;
  projectId: string;
  status: TaskStatus;
  priority: Priority;
  assigneeIds: string[];
  responses?: Record<string, TaskResponse>;
  creatorId: string;
  watcherIds: string[];
  startDate?: string;
  dueDate?: string;
  labelIds: string[];
  estimateHours?: number;
  actualHours?: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  /** Thời điểm giao gần nhất — đồng hồ 12h tự động nhận tính từ đây. */
  assignedAt?: string;
  /** Người đã từ chối nhận task (nếu có). */
  declinedBy?: string | null;
  /** Lý do từ chối nhận task. */
  declinedReason?: string | null;
  /** Thời điểm từ chối nhận task. */
  declinedAt?: string | null;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  title: string;
  done: boolean;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface TaskDependency {
  id: string;
  taskId: string;
  dependsOnId: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
}

export interface TaskAttachment {
  id: string;
  taskId: string;
  name: string;
  size: string;
  uploadedBy: string;
  createdAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  kind: 'assigned' | 'due_soon' | 'overdue' | 'comment' | 'project' | 'member' | 'review' | 'declined' | 'invite';
  title: string;
  body: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

/** Yêu cầu phê duyệt liên quan đến dự án (Member gửi → Admin duyệt; riêng `join_project` do Leader của dự án duyệt). */
type ProjectRequestType = 'create_project' | 'pause_project' | 'delete_project' | 'join_project' | 'invite_member';
export type ProjectRequestStatus = 'pending' | 'approved' | 'rejected';

/** Payload của lời mời vào dự án (chỉ dùng với invite_member). */
export interface ProjectInvitePayload {
  invitee_id: string;
  /** Thời điểm lời mời hết hạn (ISO). */
  expires_at: string;
}

export interface ProjectRequest {
  id: string;
  workspaceId: string;
  type: ProjectRequestType;
  /** Có giá trị với pause/delete; null với create (dự án chưa tồn tại). */
  projectId?: string;
  /** Dữ liệu dự án muốn tạo (chỉ dùng với create_project) hoặc dữ liệu lời mời (invite_member). */
  payload: Partial<Project> & Partial<ProjectInvitePayload>;
  status: ProjectRequestStatus;
  requestedBy: string;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

const PROJECT_REQUEST_TYPES: { value: ProjectRequestType; label: string }[] = [
  { value: 'create_project', label: 'Tạo dự án' },
  { value: 'pause_project', label: 'Tạm dừng dự án' },
  { value: 'delete_project', label: 'Xóa dự án' },
  { value: 'join_project', label: 'Xin tham gia dự án' },
  { value: 'invite_member', label: 'Mời vào dự án' },
];

export function projectRequestTypeLabel(t: ProjectRequestType): string {
  return PROJECT_REQUEST_TYPES.find((x) => x.value === t)?.label ?? t;
}

/** Số bản ghi hoạt động tối đa giữ lại trong log (dùng ở AppContext + trang Nhật ký admin). */
export const MAX_ACTIVITY_LOGS = 200;

/** Màu mặc định của dự án khi chưa chọn màu. */
export const DEFAULT_PROJECT_COLOR = '#4F46E5';

/** Số ngày hiệu lực mặc định của lời mời vào dự án mới. */
export const DEFAULT_INVITE_EXPIRY_DAYS = 3;

export interface ActivityLog {
  id: string;
  actorId: string;
  action: string;
  entityType: 'project' | 'task' | 'comment' | 'member' | 'document';
  entityId: string;
  entityName: string;
  createdAt: string;
}

export interface Document {
  id: string;
  projectId?: string;
  title: string;
  content: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
  /** Tệp đính kèm (tab Tài liệu trong dự án): đường dẫn trong bucket `project-documents`. */
  fileUrl?: string;
  /** Tên file gốc hiển thị (VD: "bao-cao.pdf"). */
  fileName?: string;
  /** Dung lượng file (bytes). */
  fileSize?: number;
  /** MIME type của file (VD: "application/pdf"). */
  fileType?: string;
}

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: 'todo', label: 'Cần thực hiện' },
  { value: 'in_progress', label: 'Đang thực hiện' },
  { value: 'in_review', label: 'Đang chờ duyệt' },
  { value: 'done', label: 'Hoàn thành' },
];

export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: 'planning', label: 'Lập kế hoạch' },
  { value: 'active', label: 'Đang thực hiện' },
  { value: 'paused', label: 'Tạm dừng' },
  { value: 'completed', label: 'Hoàn thành' },
  { value: 'archived', label: 'Lưu trữ' },
];

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Thấp' },
  { value: 'medium', label: 'Trung bình' },
  { value: 'high', label: 'Cao' },
  { value: 'urgent', label: 'Khẩn cấp' },
];

export const WORKSPACE_ROLES: { value: WorkspaceRole; label: string; desc: string }[] = [
  { value: 'admin', label: 'Admin', desc: 'Quản trị toàn hệ thống, phê duyệt dự án' },
  { value: 'member', label: 'Member', desc: 'Chủ workspace của mình: tham gia dự án đã join, gửi yêu cầu tạo dự án' },
];

export function taskStatusLabel(s: TaskStatus): string {
  return TASK_STATUSES.find((x) => x.value === s)?.label ?? s;
}
export function projectStatusLabel(s: ProjectStatus): string {
  return PROJECT_STATUSES.find((x) => x.value === s)?.label ?? s;
}
export function priorityLabel(p: Priority): string {
  return PRIORITIES.find((x) => x.value === p)?.label ?? p;
}
export function roleLabel(r: WorkspaceRole): string {
  return WORKSPACE_ROLES.find((x) => x.value === r)?.label ?? r;
}
