/**
 * Lớp truy cập dữ liệu Supabase cho Nexus Project.
 *
 * - Định nghĩa kiểu dòng DB (snake_case) và hàm map sang kiểu của app (camelCase).
 * - Tải toàn bộ dữ liệu của một workspace sau khi đăng nhập.
 * - `persistAction`: ghi mỗi thao tác của người dùng xuống Supabase trước,
 *   rồi trả về action đã làm giàu (id/log) để reducer cập nhật state cục bộ.
 *   Nếu ghi DB thất bại, action không được áp dụng và UI báo lỗi.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityLog,
  ChecklistItem,
  Document,
  Label,
  Notification,
  Project,
  ProjectInvitePayload,
  ProjectRequest,
  Task,
  TaskAttachment,
  TaskComment,
  TaskDependency,
  User,
  Workspace,
  WorkspaceRole,
} from '../types';
import type { Action, AppState, RichAction } from '../store/AppContext';
import { getSupabase } from './supabase';
import { newId, workloadFromOpenCount } from './utils';
import { DEFAULT_PROJECT_COLOR } from '../types';
import { dateInputToISO, formatBytes, isoToDateInput } from './format';

type Sb = SupabaseClient;

/* ================= Kiểu dòng DB ================= */

interface DbProfile {
  id: string;
  name: string;
  email: string;
  username?: string | null;
  title: string | null;
  avatar_url: string | null;
  is_super_admin: boolean | null;
}
interface DbWorkspace {
  id: string;
  name: string;
  timezone: string | null;
  invite_expiry_days: number | null;
}
interface DbWorkspaceMember {
  workspace_id: string;
  user_id: string;
  role: string;
}
interface DbProject {
  id: string;
  code: string;
  name: string;
  workspace_id?: string;
  description: string | null;
  status: string;
  priority: string;
  start_date: string | null;
  end_date: string | null;
  manager_id: string | null;
  budget: number | string | null;
  budget_used: number | string | null;
  color: string | null;
  created_at: string;
  updated_at: string;
}
interface DbTask {
  id: string;
  project_id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  creator_id: string | null;
  start_date: string | null;
  due_date: string | null;
  estimate_hours: number | string | null;
  actual_hours: number | string | null;
  completed_at: string | null;
  assigned_at: string | null;
  declined_by: string | null;
  declined_reason: string | null;
  declined_at: string | null;
  created_at: string;
  updated_at: string;
}

/* ================= Mapper DB -> App ================= */

/** Chuỗi rỗng -> null (cho cột timestamptz). */
const tsToDb = (iso?: string | null): string | null => (iso && iso.trim() !== '' ? iso : null);
const num = (v: number | string | null | undefined): number | undefined =>
  v === null || v === undefined || v === '' ? undefined : Number(v);

function mapUser(p: DbProfile, role: string): User {
  let mappedUsername = p.username ?? undefined;
  if (!mappedUsername && p.email) {
    const prefix = p.email.split('@')[0];
    mappedUsername = prefix.toLowerCase() === 'trantuongvan' ? '_trantuongvan' : prefix;
  }
  if (mappedUsername?.toLowerCase() === 'trantuongvan') {
    mappedUsername = '_trantuongvan';
  }
  return {
    id: p.id,
    name: p.name,
    email: p.email,
    title: p.title ?? '',
    role: normalizeRole(role),
    status: 'active',
    avatarUrl: p.avatar_url ?? undefined,
    username: mappedUsername,
    isSuperAdmin: Boolean((p as unknown as { is_super_admin?: boolean }).is_super_admin),
  };
}

/**
 * Chuẩn hóa vai trò từ DB về 2 vai trò Admin / Member.
 * DB vẫn có thể chứa giá trị cũ ('owner'/'manager'/'viewer'/'leader') —
 * các giá trị cũ đều về 'member' (fail closed: không tự nâng quyền cho ai).
 * CHECK trên DB đã migrate về 2 giá trị từ 01/11/2026; hàm này giữ lại làm
 * lưới an toàn phòng khi DB còn sót giá trị cũ.
 */
function normalizeRole(role: string): WorkspaceRole {
  if (role === 'admin' || role === 'member') return role;
  return 'member';
}

function mapProject(r: DbProject, memberIds: string[]): Project {
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    code: r.code,
    name: r.name,
    description: r.description ?? '',
    status: r.status as Project['status'],
    priority: r.priority as Project['priority'],
    startDate: dateInputToISO(r.start_date ?? '') ?? '',
    endDate: dateInputToISO(r.end_date ?? '') ?? '',
    managerId: r.manager_id ?? '',
    memberIds,
    budget: num(r.budget),
    budgetUsed: num(r.budget_used) ?? 0,
    color: r.color ?? DEFAULT_PROJECT_COLOR,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapTask(r: DbTask, assigneeIds: string[], watcherIds: string[], labelIds: string[]): Task {
  return {
    id: r.id,
    code: r.code,
    title: r.title,
    description: r.description ?? '',
    projectId: r.project_id,
    status: r.status as Task['status'],
    priority: r.priority as Task['priority'],
    assigneeIds,
    creatorId: r.creator_id ?? '',
    watcherIds,
    startDate: r.start_date ?? undefined,
    dueDate: r.due_date ?? undefined,
    labelIds,
    estimateHours: num(r.estimate_hours),
    actualHours: num(r.actual_hours),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    completedAt: r.completed_at ?? undefined,
    assignedAt: r.assigned_at ?? undefined,
    declinedBy: r.declined_by ?? undefined,
    declinedReason: r.declined_reason ?? undefined,
    declinedAt: r.declined_at ?? undefined,
  };
}

/* ================= Tải dữ liệu ================= */

interface Membership {
  workspaceId: string;
  role: WorkspaceRole;
}

export async function fetchMyMemberships(sb: Sb, userId: string): Promise<Membership[]> {
  const { data, error } = await sb
    .from('workspace_members')
    .select('workspace_id, role')
    .eq('user_id', userId);
  if (error) throw error;
  return ((data ?? []) as unknown as DbWorkspaceMember[]).map((m) => ({
    workspaceId: m.workspace_id,
    role: normalizeRole(m.role),
  }));
}

/** Tạo hoặc tham gia workspace chung + profile cho user (RPC security definer). */
export async function bootstrapWorkspace(sb: Sb, name = 'Ban Công Nghệ'): Promise<string> {
  const { data, error } = await sb.rpc('bootstrap_workspace', { ws_name: name });
  if (error) throw error;
  return data as string;
}

export interface WorkspaceBundle {
  workspace: Workspace;
  /** Toàn bộ workspace (chỉ super-admin mới có nhiều hơn 1) — dùng để hiển thị nhãn. */
  workspaces: Workspace[];
  users: User[];
  labels: Label[];
  projects: Project[];
  tasks: Task[];
  checklists: ChecklistItem[];
  comments: TaskComment[];
  dependencies: TaskDependency[];
  attachments: TaskAttachment[];
  notifications: Notification[];
  activityLogs: ActivityLog[];
  documents: Document[];
  projectRequests: ProjectRequest[];
}

/**
 * Tải toàn bộ dữ liệu của workspace sau khi đăng nhập.
 * Nếu là Admin tổng (isSuperAdmin) thì tải dữ liệu TẤT CẢ workspace.
 */
export async function loadWorkspaceData(
  sb: Sb, userId: string, workspaceId: string, isSuperAdmin = false,
): Promise<WorkspaceBundle> {
  // Lọc theo workspace — bỏ qua khi là Admin tổng.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byWs = (q: any) => (isSuperAdmin ? q : q.eq('workspace_id', workspaceId));

  // Lấy dự án trước để giới hạn các truy vấn con theo project_id.
  const [projectsRes, discoveryRes] = await Promise.all([
    byWs(sb.from('projects').select('*').order('created_at', { ascending: false })),
    sb.rpc('nexus_discover_projects', { workspace: workspaceId }),
  ]);
  if (projectsRes.error) throw projectsRes.error;
  if (discoveryRes.error) throw discoveryRes.error;
  const projectIds = (projectsRes.data as DbProject[]).map((p) => p.id);
  const projectIdFilter = projectIds.length > 0 ? projectIds : ['00000000-0000-0000-0000-000000000000'];

  const [
    wsRes,
    membersRes,
    labelsRes,
    projectMembersRes,
    tasksRes,
    assigneesRes,
    watchersRes,
    taskLabelsRes,
    commentsRes,
    checklistsRes,
    depsRes,
    attachmentsRes,
    notifsRes,
    logsRes,
    docsRes,
    requestsRes,
  ] = await Promise.all([
    isSuperAdmin ? sb.from('workspaces').select('*') : sb.from('workspaces').select('*').eq('id', workspaceId),
    byWs(sb.from('workspace_members').select('user_id, role, profiles(id, name, email, username, title, avatar_url, is_super_admin)')),
    byWs(sb.from('labels').select('*')),
    sb.from('project_members').select('project_id, user_id').in('project_id', projectIdFilter),
    sb.from('tasks').select('*').in('project_id', projectIdFilter).order('created_at', { ascending: false }),
    sb.from('task_assignees').select('task_id, user_id, response, decline_reason, responded_at'),
    sb.from('task_watchers').select('task_id, user_id'),
    sb.from('task_labels').select('task_id, label_id'),
    sb.from('task_comments').select('*').order('created_at', { ascending: true }),
    sb.from('task_checklists').select('*').order('created_at', { ascending: true }),
    sb.from('task_dependencies').select('*'),
    sb.from('task_attachments').select('*').order('created_at', { ascending: true }),
    sb.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
    byWs(sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(200)),
    byWs(sb.from('documents').select('*').order('updated_at', { ascending: false })),
    byWs(sb.from('project_requests').select('*').order('created_at', { ascending: false }).limit(200)),
  ]);

  for (const r of [wsRes, membersRes, labelsRes, projectMembersRes, tasksRes, assigneesRes, watchersRes, taskLabelsRes, commentsRes, checklistsRes, depsRes, attachmentsRes, notifsRes, logsRes, docsRes, requestsRes]) {
    if (r.error) throw r.error;
  }

  const wsList = (wsRes.data ?? []) as DbWorkspace[];
  const ws = wsList.find((w) => w.id === workspaceId) ?? wsList[0];
  const projectIdSet = new Set((projectsRes.data as DbProject[]).map((p) => p.id));
  const taskIds = new Set((tasksRes.data as DbTask[]).map((t) => t.id));

  const memberIdsByProject = new Map<string, string[]>();
  for (const m of (projectMembersRes.data ?? []) as { project_id: string; user_id: string }[]) {
    if (!projectIdSet.has(m.project_id)) continue;
    const list = memberIdsByProject.get(m.project_id) ?? [];
    list.push(m.user_id);
    memberIdsByProject.set(m.project_id, list);
  }

  const byTask = (rows: { task_id: string; ref: string }[]): Map<string, string[]> => {
    const map = new Map<string, string[]>();
    for (const r of rows) {
      if (!taskIds.has(r.task_id)) continue;
      const list = map.get(r.task_id) ?? [];
      list.push(r.ref);
      map.set(r.task_id, list);
    }
    return map;
  };
  const assignments = (assigneesRes.data ?? []) as {
    task_id: string; user_id: string; response: 'accepted' | 'declined' | null;
    decline_reason: string | null; responded_at: string | null;
  }[];
  const assigneesByTask = byTask(assignments.map((r) => ({ task_id: r.task_id, ref: r.user_id })));
  const responsesByTask = new Map<string, NonNullable<Task['responses']>>();
  for (const row of assignments) {
    if (!row.response || !taskIds.has(row.task_id)) continue;
    const responses = responsesByTask.get(row.task_id) ?? {};
    responses[row.user_id] = { status: row.response, reason: row.decline_reason ?? undefined, at: row.responded_at ?? undefined };
    responsesByTask.set(row.task_id, responses);
  }
  const watchersByTask = byTask(((watchersRes.data ?? []) as { task_id: string; user_id: string }[]).map((r) => ({ task_id: r.task_id, ref: r.user_id })));
  const labelsByTask = byTask(((taskLabelsRes.data ?? []) as { task_id: string; label_id: string }[]).map((r) => ({ task_id: r.task_id, ref: r.label_id })));

  const users = ((membersRes.data ?? []) as unknown as { user_id: string; role: string; profiles: DbProfile }[])
    .filter((m) => m.profiles)
    .map((m) => mapUser(m.profiles, m.role));

  // Admin tổng: gộp trùng user (một người có thể ở nhiều workspace), giữ role cao nhất.
  const ROLE_RANK: Record<string, number> = { member: 0, admin: 1 };
  const deduped = new Map<string, User>();
  for (const u of users) {
    const prev = deduped.get(u.id);
    if (!prev) deduped.set(u.id, u);
    else {
      if ((ROLE_RANK[u.role] ?? 0) > (ROLE_RANK[prev.role] ?? 0)) prev.role = u.role;
      if (u.isSuperAdmin) prev.isSuperAdmin = true;
    }
  }
  const finalUsers = [...deduped.values()];

  // workload: suy ra từ số nhiệm vụ đang mở được giao (10 nhiệm vụ mở = 100%)
  const taskById = new Map((tasksRes.data as DbTask[]).map((t) => [t.id, t]));
  const openCount = new Map<string, number>();
  for (const [taskId, ids] of assigneesByTask) {
    const t = taskById.get(taskId);
    if (t && t.status !== 'done') for (const uid of ids) openCount.set(uid, (openCount.get(uid) ?? 0) + 1);
  }
  for (const u of finalUsers) u.workload = workloadFromOpenCount(openCount.get(u.id) ?? 0);

  return {
    workspace: { id: ws.id, name: ws.name, timezone: ws.timezone ?? 'Asia/Ho_Chi_Minh', inviteExpiryDays: ws.invite_expiry_days ?? undefined },
    workspaces: wsList.map((w) => ({ id: w.id, name: w.name, timezone: w.timezone ?? 'Asia/Ho_Chi_Minh', inviteExpiryDays: w.invite_expiry_days ?? undefined })),
    users: finalUsers,
    labels: ((labelsRes.data ?? []) as { id: string; name: string; color: string }[]).map((l) => ({
      id: l.id, name: l.name, color: l.color,
    })),
    projects: [
      ...(projectsRes.data as DbProject[]).map((p) => mapProject(p, memberIdsByProject.get(p.id) ?? [])),
      ...((discoveryRes.data ?? []) as DbProject[]).filter((p) => !projectIdSet.has(p.id)).map((p) => mapProject(p, [])),
    ],
    tasks: (tasksRes.data as DbTask[]).map((t) =>
      ({ ...mapTask(t, assigneesByTask.get(t.id) ?? [], watchersByTask.get(t.id) ?? [], labelsByTask.get(t.id) ?? []),
        responses: responsesByTask.get(t.id) ?? {} })),
    checklists: ((checklistsRes.data ?? []) as { id: string; task_id: string; title: string; done: boolean }[])
      .filter((c) => taskIds.has(c.task_id))
      .map((c) => ({ id: c.id, taskId: c.task_id, title: c.title, done: c.done })),
    comments: ((commentsRes.data ?? []) as { id: string; task_id: string; author_id: string; body: string; created_at: string }[])
      .filter((c) => taskIds.has(c.task_id))
      .map((c) => ({ id: c.id, taskId: c.task_id, authorId: c.author_id, body: c.body, createdAt: c.created_at })),
    dependencies: ((depsRes.data ?? []) as { id: string; task_id: string; depends_on_id: string }[])
      .filter((d) => taskIds.has(d.task_id) && taskIds.has(d.depends_on_id))
      .map((d) => ({ id: d.id, taskId: d.task_id, dependsOnId: d.depends_on_id })),
    attachments: ((attachmentsRes.data ?? []) as { id: string; task_id: string; name: string; size_bytes: number | null; uploaded_by: string; created_at: string }[])
      .filter((a) => taskIds.has(a.task_id))
      .map((a) => ({
        id: a.id, taskId: a.task_id, name: a.name,
        size: formatBytes(a.size_bytes),
        uploadedBy: a.uploaded_by, createdAt: a.created_at,
      })),
    notifications: ((notifsRes.data ?? []) as { id: string; user_id: string; kind: string; title: string; body: string; link: string | null; read: boolean; created_at: string }[])
      .map((n) => ({
        id: n.id, userId: n.user_id, kind: n.kind as Notification['kind'], title: n.title,
        body: n.body ?? '', link: n.link ?? undefined, read: n.read, createdAt: n.created_at,
      })),
    activityLogs: ((logsRes.data ?? []) as { id: string; actor_id: string; action: string; entity_type: string; entity_id: string; entity_name: string; created_at: string }[])
      .map((l) => ({
        id: l.id, actorId: l.actor_id, action: l.action,
        entityType: l.entity_type as ActivityLog['entityType'], entityId: l.entity_id,
        entityName: l.entity_name ?? '', createdAt: l.created_at,
      })),
    documents: ((docsRes.data ?? []) as { id: string; project_id: string | null; title: string; content: string | null; author_id: string; created_at: string; updated_at: string; file_url?: string | null; file_name?: string | null; file_size?: number | null; file_type?: string | null }[])
      .map((d) => ({
        id: d.id, projectId: d.project_id ?? undefined, title: d.title, content: d.content ?? '',
        authorId: d.author_id, createdAt: d.created_at, updatedAt: d.updated_at,
        fileUrl: d.file_url ?? undefined, fileName: d.file_name ?? undefined,
        fileSize: d.file_size ?? undefined, fileType: d.file_type ?? undefined,
      })),
    projectRequests: ((requestsRes.data ?? []) as {
      id: string; workspace_id: string; type: string; project_id: string | null;
      payload: Record<string, unknown>; status: string; requested_by: string;
      reviewed_by: string | null; review_note: string | null;
      created_at: string; reviewed_at: string | null;
    }[])
      .map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        type: r.type as ProjectRequest['type'],
        projectId: r.project_id ?? undefined,
        payload: (r.payload ?? {}) as Partial<Project> & Partial<ProjectInvitePayload>,
        status: r.status as ProjectRequest['status'],
        requestedBy: r.requested_by,
        reviewedBy: r.reviewed_by ?? undefined,
        reviewNote: r.review_note ?? undefined,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at ?? undefined,
      })),
  };
}

/* ================= Tài liệu dự án: upload file (bucket project-documents) ================= */

/** Bucket private chứa tệp tài liệu của dự án. */
const PROJECT_DOCS_BUCKET = 'project-documents';

/** Loại tệp cho phép kéo-thả vào tab Tài liệu của dự án. */
export const PROJECT_DOC_ACCEPT = [
  'image/*',
  'video/*',
  'application/pdf',
  '.doc', '.docx',
  '.xls', '.xlsx',
] as const;

/** Dung lượng tối đa cho một tệp tài liệu (20 MB). */
export const PROJECT_DOC_MAX_BYTES = 20 * 1024 * 1024;

function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120) || 'file';
}

interface UploadedProjectDoc {
  /** Đường dẫn trong bucket — lưu vào documents.file_url. */
  path: string;
  name: string;
  size: number;
  type: string;
}

/**
 * Upload một tệp lên bucket `project-documents` theo quy ước
 * `<workspace_id>/<project_id>/<doc_id>-<tên-file>`.
 */
export async function uploadProjectDocumentFile(
  workspaceId: string,
  projectId: string,
  file: File,
): Promise<UploadedProjectDoc> {
  const docId = newId();
  const path = `${workspaceId}/${projectId}/${docId}-${sanitizeFileName(file.name)}`;
  const { error } = await getSupabase().storage
    .from(PROJECT_DOCS_BUCKET)
    .upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error(error.message || 'Không tải lên được tệp.');
  return { path, name: file.name, size: file.size, type: file.type };
}

/** Lấy link tải (signed URL, hiệu lực 15 phút) cho một tệp tài liệu. */
export async function removeProjectDocumentFile(filePath: string): Promise<void> {
  const { error } = await getSupabase().storage.from(PROJECT_DOCS_BUCKET).remove([filePath]);
  if (error) throw error;
}

export async function getProjectDocumentUrl(filePath: string): Promise<string> {
  const { data, error } = await getSupabase().storage
    .from(PROJECT_DOCS_BUCKET)
    .createSignedUrl(filePath, 900, { download: true });
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Không lấy được link tải.');
  return data.signedUrl;
}

/* ================= Ghi thao tác xuống Supabase ================= */

export interface PersistContext {
  workspaceId: string;
  userId: string;
  userName: string;
  /** Admin tổng: thao tác vượt ra ngoài workspace hiện tại (RLS cho phép). */
  isSuperAdmin: boolean;
}

function buildLog(
  ctx: PersistContext,
  action: string,
  entityType: ActivityLog['entityType'],
  entityId: string,
  entityName: string,
): ActivityLog {
  return {
    id: newId(),
    actorId: ctx.userId,
    action,
    entityType,
    entityId,
    entityName,
    createdAt: new Date().toISOString(),
  };
}

async function insertLog(sb: Sb, ctx: PersistContext, log: ActivityLog): Promise<void> {
  const { error } = await sb.from('activity_logs').insert({
    id: log.id,
    workspace_id: ctx.workspaceId,
    actor_id: log.actorId,
    action: log.action,
    entity_type: log.entityType,
    entity_id: log.entityId,
    entity_name: log.entityName,
  });
  if (error) throw error;
}

async function syncJoin(
  sb: Sb,
  table: 'project_members' | 'task_assignees' | 'task_watchers' | 'task_labels',
  ownerCol: 'project_id' | 'task_id',
  ownerId: string,
  memberCol: 'user_id' | 'label_id',
  prevIds: string[],
  nextIds: string[],
): Promise<void> {
  const prev = new Set(prevIds);
  const next = new Set(nextIds);
  const toAdd = [...next].filter((id) => !prev.has(id));
  const toRemove = [...prev].filter((id) => !next.has(id));
  if (toAdd.length > 0) {
    const { error } = await sb.from(table).insert(
      toAdd.map((id) => ({ [ownerCol]: ownerId, [memberCol]: id })),
    );
    if (error && !isConflict(error)) throw error;
  }
  if (toRemove.length > 0) {
    const { error } = await sb.from(table).delete().eq(ownerCol, ownerId).in(memberCol, toRemove);
    if (error) throw error;
  }
}

const isConflict = (e: { code?: string }) => e.code === '23505';

/**
 * Lấy id các thành viên có vai trò cho trước — luôn đọc mới từ DB.
 * (state.users chỉ tải một lần lúc đăng nhập nên role có thể đã cũ
 *  nếu vừa được đổi trên Supabase.)
 */
async function freshRoleUserIds(sb: Sb, workspaceId: string, roles: string[]): Promise<string[]> {
  const { data, error } = await sb
    .from('workspace_members')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .in('role', roles);
  if (error) throw error;
  return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id);
}

async function notifyAssignees(
  sb: Sb,
  ctx: PersistContext,
  task: Task,
  assigneeIds: string[],
): Promise<void> {
  const targets = assigneeIds.filter((id) => id !== ctx.userId);
  if (targets.length === 0) return;
  const rows = targets.map((userId) => ({
    id: newId(),
    user_id: userId,
    kind: 'assigned',
    title: 'Bạn được giao nhiệm vụ mới',
    body: `${ctx.userName} đã giao cho bạn "${task.title}".`,
    link: `/user/tasks/${task.id}`,
  }));
  const { error } = await sb.from('notifications').insert(rows);
  if (error) throw error;
}

/**
 * Thông báo quy trình duyệt nhiệm vụ:
 * - requested: có người gửi yêu cầu duyệt (→ in_review) → báo cho Admin + Leader của dự án.
 * - approved: duyệt (in_review → done) → báo cho người thực hiện.
 * - rejected: trả về (in_review → trạng thái khác) → báo cho người thực hiện.
 */
async function notifyReview(
  sb: Sb,
  ctx: PersistContext,
  task: Task,
  event: 'requested' | 'approved' | 'rejected',
  leaderId?: string,
): Promise<void> {
  const targets =
    event === 'requested'
      ? [...new Set([
          ...(await freshRoleUserIds(sb, ctx.workspaceId, ['admin'])),
          ...(leaderId ? [leaderId] : []),
        ])].filter((id) => id !== ctx.userId)
      : task.assigneeIds.filter((id) => id !== ctx.userId);
  if (targets.length === 0) return;
  const meta = {
    requested: { title: 'Có nhiệm vụ chờ duyệt', body: `${ctx.userName} đã gửi "${task.title}" chờ duyệt.` },
    approved: { title: 'Nhiệm vụ đã được duyệt', body: `"${task.title}" đã được ${ctx.userName} duyệt.` },
    rejected: { title: 'Nhiệm vụ bị trả về', body: `"${task.title}" đã bị ${ctx.userName} trả về.` },
  }[event];
  const rows = targets.map((userId) => ({
    id: newId(),
    user_id: userId,
    kind: 'review',
    title: meta.title,
    body: meta.body,
    link: `/user/tasks/${task.id}`,
  }));
  const { error } = await sb.from('notifications').insert(rows);
  if (error) throw error;
}

function toProjectRow(p: Project, workspaceId: string) {
  return {
    id: p.id,
    workspace_id: workspaceId,
    code: p.code,
    name: p.name,
    description: p.description || '',
    status: p.status,
    priority: p.priority,
    start_date: isoToDateInput(p.startDate) || null,
    end_date: isoToDateInput(p.endDate) || null,
    manager_id: p.managerId || null,
    budget: p.budget ?? null,
    budget_used: p.budgetUsed ?? 0,
    color: p.color,
  };
}

function toTaskRow(t: Task) {
  return {
    id: t.id,
    project_id: t.projectId,
    code: t.code,
    title: t.title,
    description: t.description || '',
    status: t.status,
    priority: t.priority,
    creator_id: t.creatorId || null,
    start_date: tsToDb(t.startDate),
    due_date: tsToDb(t.dueDate),
    estimate_hours: t.estimateHours ?? null,
    actual_hours: t.actualHours ?? null,
    completed_at: tsToDb(t.completedAt),
    assigned_at: tsToDb(t.assignedAt),
    declined_by: t.declinedBy ?? null,
    declined_reason: t.declinedReason ?? null,
    declined_at: tsToDb(t.declinedAt),
  };
}

function throwDb(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

/**
 * Ghi một action xuống Supabase, trả về action đã làm giàu để reducer áp dụng.
 * Ném lỗi khi ghi thất bại — caller sẽ báo lỗi và KHÔNG cập nhật state cục bộ.
 */
export async function persistAction(
  sb: Sb,
  ctx: PersistContext,
  state: AppState,
  action: Action,
): Promise<RichAction> {
  switch (action.type) {
    case 'SET_THEME':
    case 'TOGGLE_SIDEBAR':
      return action;

    case 'PROJECT_ADD': {
      const { data, error } = await sb.rpc('nexus_create_project', {
        workspace: ctx.workspaceId,
        project_data: toProjectRow(action.project, ctx.workspaceId),
        invitees: action.inviteeIds ?? [],
      });
      if (error) throwDb(error, 'Không tạo được dự án.');
      const projectRow = (Array.isArray(data) ? data[0] : data) as DbProject | null;
      if (!projectRow) throw new Error('Máy chủ chưa trả về dự án đã tạo.');
      return { ...action, project: mapProject(projectRow, [action.project.managerId]) };
    }

    case 'PROJECT_UPDATE': {
      const { id, workspace_id: _workspace, ...fields } = toProjectRow(action.project, ctx.workspaceId);
      const { error } = await sb.from('projects').update(fields).eq('id', id).select('id').single();
      if (error) throwDb(error, 'Không cập nhật được dự án.');
      const log = buildLog(ctx, 'đã cập nhật', 'project', action.project.id, action.project.name);
      await insertLog(sb, ctx, log);
      return { ...action, log };
    }

    case 'PROJECT_DELETE': {
      const { error } = await sb.from('projects').delete().eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không xóa được dự án.');
      return action;
    }

    case 'PROJECT_REQUEST_CREATE': {
      const r = action.request;
      const { error } = await sb.from('project_requests').insert({
        id: r.id,
        workspace_id: ctx.workspaceId,
        type: r.type,
        project_id: r.projectId ?? null,
        payload: r.payload as Record<string, unknown>,
        status: 'pending',
        requested_by: ctx.userId,
      });
      if (error) throwDb(error, 'Không gửi được yêu cầu.');
      return action;
    }

    case 'PROJECT_INVITE_MEMBER': {
      const project = state.projects.find((p) => p.id === action.projectId);
      if (!project) throwDb(new Error('not found'), 'Không tìm thấy dự án.');
      const activeInvites = new Set(state.projectRequests
        .filter((r) => r.type === 'invite_member' && r.projectId === project.id && r.status === 'pending'
          && Date.parse(r.payload.expires_at ?? '') > Date.now())
        .map((r) => r.payload.invitee_id));
      const inviteeIds = [...new Set(action.inviteeIds)].filter(
        (id) => !project.memberIds.includes(id) && id !== project.managerId && !activeInvites.has(id),
      );
      if (!inviteeIds.length) throw new Error('Không còn ai đủ điều kiện nhận lời mời.');
      const { data, error } = await sb.from('project_requests').insert(inviteeIds.map((id) => ({
        workspace_id: project.workspaceId ?? ctx.workspaceId,
        type: 'invite_member',
        project_id: project.id,
        payload: { invitee_id: id },
        requested_by: ctx.userId,
      }))).select('*');
      if (error) throwDb(error, 'Không gửi được lời mời.');
      const requests: ProjectRequest[] = data.map((r) => ({
        id: r.id, workspaceId: r.workspace_id, type: r.type, projectId: r.project_id,
        payload: r.payload, status: r.status, requestedBy: r.requested_by, createdAt: r.created_at,
      }));
      return { ...action, requests };
    }

    case 'PROJECT_INVITE_CANCEL': {
      const req = state.projectRequests.find((x) => x.id === action.id);
      if (!req) throwDb(new Error('not found'), 'Không tìm thấy lời mời.');
      if (req.type !== 'invite_member') throw new Error('Đây không phải lời mời vào dự án.');
      if (req.status !== 'pending') throwDb(new Error('already reviewed'), 'Lời mời đã được xử lý trước đó.');
      const { error } = await sb.from('project_requests').delete().eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không hủy được lời mời.');
      const proj = req.projectId ? state.projects.find((p) => p.id === req.projectId) : undefined;
      const invitee = state.users.find((u) => u.id === req.payload.invitee_id);
      const log = buildLog(ctx, `đã hủy lời mời ${invitee?.name ?? 'thành viên'} vào dự án`, 'project', proj?.id ?? req.id, proj?.name ?? '');
      await insertLog(sb, ctx, log);
      return { ...action, log };
    }

    case 'WORKSPACE_UPDATE_SETTINGS': {
      const { error } = await sb
        .from('workspaces')
        .update({ invite_expiry_days: action.inviteExpiryDays })
        .eq('id', ctx.workspaceId);
      if (error) throwDb(error, 'Không lưu được cấu hình.');
      return action;
    }

    case 'PROJECT_REQUEST_REVIEW': {
      const req = state.projectRequests.find((r) => r.id === action.id);
      if (!req) throw new Error('Không tìm thấy yêu cầu.');
      const { data, error } = await sb.rpc('nexus_review_project_request', {
        request_id: req.id, approved: action.approve, note: action.note ?? null,
      });
      if (error) throwDb(error, 'Không xử lý được yêu cầu.');
      const result = data as { project?: DbProject; members: string[]; deleted_id?: string; reviewed_at: string };
      const request: ProjectRequest = {
        ...req, status: action.approve ? 'approved' : 'rejected',
        reviewedBy: ctx.userId, reviewedAt: result.reviewed_at, reviewNote: action.note,
      };
      return { ...action, request, project: result.project ? mapProject(result.project, result.members) : undefined,
        projectDeletedId: result.deleted_id };
    }

    case 'TASK_ADD': {
      // Đồng hồ 12h tự động nhận bắt đầu từ lúc giao.
      const task = action.task.assigneeIds.length > 0
        ? { ...action.task, assignedAt: new Date().toISOString() }
        : action.task;
      const { error } = await sb.from('tasks').insert(toTaskRow(task));
      if (error) throwDb(error, 'Không tạo được nhiệm vụ.');
      await syncJoin(sb, 'task_assignees', 'task_id', task.id, 'user_id', [], task.assigneeIds);
      await syncJoin(sb, 'task_watchers', 'task_id', task.id, 'user_id', [], task.watcherIds);
      await syncJoin(sb, 'task_labels', 'task_id', task.id, 'label_id', [], task.labelIds);
      const log = buildLog(ctx, 'đã tạo', 'task', task.id, task.title);
      await insertLog(sb, ctx, log);
      await notifyAssignees(sb, ctx, task, task.assigneeIds);
      return { ...action, task, log };
    }

    case 'TASK_UPDATE': {
      const prev = state.tasks.find((t) => t.id === action.task.id);
      const statusChanged = prev && prev.status !== action.task.status;
      const assigneesChanged =
        prev && [...action.task.assigneeIds].sort().join() !== [...prev.assigneeIds].sort().join();
      let completedAt = action.task.completedAt;
      if (statusChanged) {
        completedAt = action.task.status === 'done' ? new Date().toISOString() : undefined;
      }
      let task = { ...action.task, completedAt };
      // Đổi người thực hiện: reset đồng hồ 12h + xóa thông tin từ chối cũ.
      // Task rời khỏi 'todo' (bắt đầu làm / gửi duyệt / hoàn thành): từ chối không còn ý nghĩa.
      if (assigneesChanged) {
        task = {
          ...task,
          assignedAt: task.assigneeIds.length ? new Date().toISOString() : undefined,
          responses: Object.fromEntries(Object.entries(task.responses ?? {}).filter(([id]) => task.assigneeIds.includes(id))),
          declinedBy: task.declinedBy && task.assigneeIds.includes(task.declinedBy) ? task.declinedBy : undefined,
        };
      } else if (statusChanged && task.status !== 'todo') {
        task = { ...task, declinedBy: undefined, declinedReason: undefined, declinedAt: undefined };
      }
      const { error } = await sb.from('tasks').update(toTaskRow(task)).eq('id', task.id).select('id').single();
      if (error) throwDb(error, 'Không cập nhật được nhiệm vụ.');
      await syncJoin(sb, 'task_assignees', 'task_id', task.id, 'user_id', prev?.assigneeIds ?? [], task.assigneeIds);
      await syncJoin(sb, 'task_watchers', 'task_id', task.id, 'user_id', prev?.watcherIds ?? [], task.watcherIds);
      await syncJoin(sb, 'task_labels', 'task_id', task.id, 'label_id', prev?.labelIds ?? [], task.labelIds);
      // Chỉ ghi log cho sự kiện đáng chú ý (đổi trạng thái / đổi người thực hiện), tránh spam.
      let log: ActivityLog | undefined;
      if (statusChanged || assigneesChanged) {
        log = buildLog(ctx, statusChanged ? 'đã chuyển trạng thái' : 'đã cập nhật người thực hiện', 'task', task.id, task.title);
        await insertLog(sb, ctx, log);
      }
      if (prev) {
        const added = task.assigneeIds.filter((id) => !prev.assigneeIds.includes(id));
        await notifyAssignees(sb, ctx, task, added);
      }
      if (statusChanged) {
        const wasReview = prev?.status === 'in_review';
        const leaderId = state.projects.find((p) => p.id === task.projectId)?.managerId;
        if (!wasReview && task.status === 'in_review') {
          await notifyReview(sb, ctx, task, 'requested', leaderId);
        } else if (wasReview && task.status === 'done') {
          await notifyReview(sb, ctx, task, 'approved');
        } else if (wasReview) {
          await notifyReview(sb, ctx, task, 'rejected');
        }
      }
      return { ...action, task, log };
    }

    case 'TASK_MOVE':
    case 'TASK_DECLINE': {
      const task = state.tasks.find((t) => t.id === action.id);
      if (!task) throw new Error('Không tìm thấy nhiệm vụ.');
      const declined = action.type === 'TASK_DECLINE';
      const { error } = await sb.rpc('nexus_respond_to_task', {
        task_id: task.id, previous_status: task.status,
        next_status: declined ? task.status : action.status, reason: declined ? action.reason : null,
      });
      if (error) throwDb(error, 'Không cập nhật được phản hồi.');
      return action;
    }

    case 'TASK_DELETE': {
      const { error } = await sb.from('tasks').delete().eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không xóa được nhiệm vụ.');
      return action;
    }

    case 'CHECKLIST_TOGGLE': {
      const item = state.checklists.find((c) => c.id === action.id);
      if (!item) return action;
      const { error } = await sb.from('task_checklists').update({ done: !item.done }).eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không cập nhật được checklist.');
      return action;
    }

    case 'CHECKLIST_ADD': {
      const { error } = await sb.from('task_checklists').insert({
        id: action.id, task_id: action.taskId, title: action.title, done: false,
      });
      if (error) throwDb(error, 'Không thêm được mục checklist.');
      return action;
    }

    case 'CHECKLIST_DELETE': {
      const { error } = await sb.from('task_checklists').delete().eq('id', action.id);
      if (error) throwDb(error, 'Không xóa được mục checklist.');
      return action;
    }

    case 'COMMENT_ADD': {
      const { error } = await sb.from('task_comments').insert({
        id: action.id, task_id: action.taskId, author_id: ctx.userId, body: action.body,
      });
      if (error) throwDb(error, 'Không gửi được bình luận.');
      const task = state.tasks.find((t) => t.id === action.taskId);
      const log = buildLog(ctx, 'đã bình luận trong', 'task', action.taskId, task?.title ?? '');
      await insertLog(sb, ctx, log);
      return { ...action, log };
    }

    case 'COMMENT_DELETE': {
      const { error } = await sb.from('task_comments').delete().eq('id', action.id);
      if (error) throwDb(error, 'Không xóa được bình luận.');
      return action;
    }

    case 'DEPENDENCY_ADD': {
      const { error } = await sb.from('task_dependencies').insert({
        id: action.id, task_id: action.taskId, depends_on_id: action.dependsOnId,
      });
      if (error) {
        if (isConflict(error)) throw new Error('Phụ thuộc này đã tồn tại.');
        throwDb(error, 'Không thêm được phụ thuộc.');
      }
      return action;
    }

    case 'DEPENDENCY_DELETE': {
      const { error } = await sb.from('task_dependencies').delete().eq('id', action.id);
      if (error) throwDb(error, 'Không gỡ được phụ thuộc.');
      return action;
    }

    case 'NOTIF_READ': {
      const { error } = await sb.from('notifications').update({ read: true }).eq('id', action.id).eq('user_id', ctx.userId);
      if (error) throwDb(error, 'Không đánh dấu được thông báo.');
      return action;
    }

    case 'NOTIF_READ_ALL': {
      const { error } = await sb.from('notifications').update({ read: true }).eq('user_id', ctx.userId).eq('read', false);
      if (error) throwDb(error, 'Không đánh dấu được thông báo.');
      return action;
    }

    case 'USER_ADD': {
      // Thêm thành viên đã có tài khoản Nexus vào workspace bằng email.
      const cleanInput = action.email.trim().toLowerCase();
      const { data: profile, error: findErr } = await sb
        .from('profiles')
        .select('id, name, email, username, title, avatar_url')
        .ilike('email', cleanInput)
        .maybeSingle();
      if (findErr) throwDb(findErr, 'Không tìm được thành viên.');
      if (!profile) throw new Error(`Email ${action.email} chưa đăng ký tài khoản Nexus. Người này cần đăng ký trước.`);
      if (profile.id === ctx.userId) throw new Error('Đây là tài khoản của chính bạn.');
      const { error: insErr } = await sb.from('workspace_members').insert({
        workspace_id: ctx.workspaceId, user_id: profile.id, role: action.role,
      });
      if (insErr) {
        if (isConflict(insErr)) throw new Error('Thành viên này đã có trong workspace.');
        throwDb(insErr, 'Không thêm được thành viên.');
      }
      const p = profile as DbProfile;
      const user: User = mapUser(p, action.role);
      user.workload = 0;
      return { ...action, user };
    }

    case 'USER_UPDATE_ROLE': {
      const { error } = await sb.from('workspace_members')
        .update({ role: action.role })
        .eq('workspace_id', ctx.workspaceId)
        .eq('user_id', action.id);
      if (error) throwDb(error, 'Không đổi được vai trò.');
      return action;
    }

    case 'USER_UPDATE_PROFILE': {
      const { error } = await sb.from('profiles')
        .update({ name: action.name, title: action.title })
        .eq('id', action.id);
      if (error) throwDb(error, 'Không cập nhật được hồ sơ.');
      return action;
    }

    case 'WORKSPACE_UPDATE': {
      const { error } = await sb.from('workspaces')
        .update({ name: action.name, timezone: action.timezone })
        .eq('id', ctx.workspaceId);
      if (error) throwDb(error, 'Không cập nhật được workspace.');
      return action;
    }

    case 'DOC_ADD': {
      const projectWorkspace = state.projects.find((p) => p.id === action.projectId)?.workspaceId ?? ctx.workspaceId;
      const doc: Document = {
        id: newId(),
        title: action.title,
        content: action.content,
        projectId: action.projectId,
        authorId: ctx.userId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        fileUrl: action.fileUrl,
        fileName: action.fileName,
        fileSize: action.fileSize,
        fileType: action.fileType,
      };
      const row: Record<string, unknown> = {
        id: doc.id,
        workspace_id: projectWorkspace,
        project_id: doc.projectId ?? null,
        title: doc.title,
        content: doc.content,
        author_id: doc.authorId,
      };
      // Tài liệu chữ và tệp tải lên dùng chung bảng documents.
      if (doc.fileUrl) {
        row.file_url = doc.fileUrl;
        row.file_name = doc.fileName ?? null;
        row.file_size = doc.fileSize ?? null;
        row.file_type = doc.fileType ?? null;
      }
      const { error } = await sb.from('documents').insert(row);
      if (error) throwDb(error, 'Không tạo được tài liệu.');
      return { ...action, doc };
    }

    case 'DOC_UPDATE': {
      const { error } = await sb.from('documents')
        .update({ title: action.title, content: action.content })
        .eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không cập nhật được tài liệu.');
      return action;
    }

    case 'DOC_DELETE': {
      const doc = state.documents.find((d) => d.id === action.id);
      const { error } = await sb.from('documents').delete().eq('id', action.id).select('id').single();
      if (error) throwDb(error, 'Không xóa được tài liệu.');
      // Xóa luôn file trong Storage nếu tài liệu có tệp đính kèm (lỗi thì bỏ qua).
      if (doc?.fileUrl) {
        await sb.storage.from(PROJECT_DOCS_BUCKET).remove([doc.fileUrl]).catch(() => undefined);
      }
      return action;
    }

    case 'PROJECT_JOIN_REQUEST': {
      const project = state.projects.find((p) => p.id === action.projectId);
      if (!project) throwDb(new Error('not found'), 'Không tìm thấy dự án.');
      if (project.managerId === ctx.userId) throw new Error('Bạn đã là Chủ dự án này.');
      if (project.memberIds.includes(ctx.userId)) throw new Error('Bạn đã là thành viên của dự án này.');
      // Chặn gửi trùng khi đã có đơn xin vào đang chờ duyệt.
      const dup = state.projectRequests.some(
        (r) => r.type === 'join_project' && r.projectId === action.projectId && r.requestedBy === ctx.userId && r.status === 'pending',
      );
      if (dup) throw new Error('Bạn đã gửi yêu cầu tham gia dự án này rồi.');
      const req: ProjectRequest = {
        id: newId(),
        workspaceId: ctx.workspaceId,
        type: 'join_project',
        projectId: project.id,
        payload: {},
        status: 'pending',
        requestedBy: ctx.userId,
        createdAt: new Date().toISOString(),
      };
      const { error: rErr } = await sb.from('project_requests').insert({
        id: req.id,
        workspace_id: ctx.workspaceId,
        type: 'join_project',
        project_id: project.id,
        payload: {},
        status: 'pending',
        requested_by: ctx.userId,
      });
      if (rErr) throwDb(rErr, 'Không gửi được yêu cầu tham gia.');
      return { ...action, request: req };
    }

    default:
      return action;
  }
}

export async function fetchIsSuperAdmin(sb: Sb, userId: string): Promise<boolean> {
  try {
    const { data } = await sb.from('profiles').select('is_super_admin').eq('id', userId).maybeSingle();
    return Boolean((data as unknown as { is_super_admin?: boolean })?.is_super_admin);
  } catch {
    return false;
  }
}

export async function setSuperAdmin(sb: Sb, targetId: string, makeAdmin: boolean): Promise<void> {
  const { error } = await sb.from('profiles').update({ is_super_admin: makeAdmin }).eq('id', targetId);
  if (error) throwDb(error, 'Không thể cập nhật quyền Admin tổng.');
}
