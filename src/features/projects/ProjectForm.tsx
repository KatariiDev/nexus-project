import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Dialog, DialogHeader, DialogBody, DialogFooter } from '../../components/ui/dialog';
import { Field, Input, Textarea, Select } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/controls';
import { Avatar } from '../../components/ui/avatar';
import { toast } from '../../components/ui/toast';
import { useApp, useCurrentUser } from '../../store/AppContext';
import { canDirectProjectAction } from '../../lib/roles';
import { newId, cn } from '../../lib/utils';
import { addDaysISO, toISODate } from '../../lib/format';
import { PROJECT_STATUSES, PRIORITIES } from '../../types';
import type { Priority, Project, ProjectStatus } from '../../types';

const SWATCHES = ['#176B5B', '#2563A0', '#5B7227', '#B56611', '#B54154', '#52647A'];

interface ProjectFormProps {
  open: boolean;
  onClose: () => void;
  initial?: Project;
}

interface FormState {
  name: string;
  code: string;
  description: string;
  status: ProjectStatus;
  priority: Priority;
  managerId: string;
  memberIds: string[];
  startDate: string;
  endDate: string;
  budget: string;
  color: string;
}

type Errors = Partial<Record<keyof FormState, string>>;

function toInputDate(iso: string): string {
  return iso ? iso.slice(0, 10) : '';
}

const PROJECT_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** Sinh mã dự án dạng NEX-XXXXXX (6 ký tự chữ hoa + số ngẫu nhiên). */
function randomProjectCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += PROJECT_CODE_ALPHABET[Math.floor(Math.random() * PROJECT_CODE_ALPHABET.length)];
  }
  return `NEX-${suffix}`;
}

/** Sinh mã chưa trùng với dự án nào khác (trừ dự án đang sửa, nếu có). */
function uniqueProjectCode(projects: Project[], excludeId?: string): string {
  let code = randomProjectCode();
  while (projects.some((p) => p.code.toLowerCase() === code.toLowerCase() && p.id !== excludeId)) {
    code = randomProjectCode();
  }
  return code;
}

export function ProjectForm({ open, onClose, initial }: ProjectFormProps) {
  const { state, dispatch } = useApp();
  const me = useCurrentUser();
  const canDirect = canDirectProjectAction(me.role, me.isSuperAdmin);
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [memberQuery, setMemberQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Chỉ Chủ dự án + Admin được đổi trạng thái khi sửa; khi tạo mới thì trạng thái
  // luôn là "Lập kế hoạch", không cho chọn.
  const canChangeStatus = initial ? canDirect || initial.managerId === me.id : canDirect;
  // Member gửi yêu cầu tạo dự án thì Chủ dự án mặc định là chính mình.
  const managerLocked = !canDirect;

  useEffect(() => {
    if (!open) return;
    const today = toISODate(new Date()).slice(0, 10);
    setForm(
      initial
        ? {
            name: initial.name,
            code: initial.code,
            description: initial.description,
            status: initial.status,
            priority: initial.priority,
            managerId: initial.managerId,
            memberIds: initial.memberIds,
            startDate: toInputDate(initial.startDate),
            endDate: toInputDate(initial.endDate),
            budget: initial.budget != null ? String(initial.budget) : '',
            color: initial.color,
          }
        : {
            name: '',
            code: uniqueProjectCode(state.projects),
            description: '',
            status: 'planning',
            priority: 'medium',
            managerId: me.id,
            memberIds: [],
            startDate: today,
            endDate: addDaysISO(new Date(), 30).slice(0, 10),
            budget: '',
            color: SWATCHES[0],
          },
    );
    setErrors({});
    setMemberQuery('');
  }, [open, initial]);

  if (!open || !form) return null;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const toggleMember = (id: string) => {
    setForm((f) =>
      f ? { ...f, memberIds: f.memberIds.includes(id) ? f.memberIds.filter((m) => m !== id) : [...f.memberIds, id] } : f,
    );
  };

  // Đổi Chủ dự án thì người mới làm Chủ sẽ biến khỏi danh sách Thành viên
  // (đang tick thì bỏ tick); người cũ quay lại danh sách chọn.
  const setManager = (id: string) => {
    setForm((f) => (f ? { ...f, managerId: id, memberIds: f.memberIds.filter((m) => m !== id) } : f));
    setErrors((e) => ({ ...e, managerId: undefined }));
  };

  const validate = (code: string): boolean => {
    const e: Errors = {};
    const today = toISODate(new Date()).slice(0, 10);
    if (!form.name.trim()) e.name = 'Vui lòng nhập tên dự án';
    if (!code.trim()) {
      e.code = 'Vui lòng nhập mã dự án';
    } else if (
      state.projects.some((p) => p.code.toLowerCase() === code.trim().toLowerCase() && p.id !== initial?.id)
    ) {
      e.code = 'Mã dự án đã tồn tại';
    }
    if (!form.managerId) e.managerId = 'Vui lòng chọn Chủ dự án';
    // Chỉ khi tạo mới: ngày bắt đầu không được trước hôm nay.
    if (!initial && form.startDate && form.startDate < today) {
      e.startDate = 'Ngày bắt đầu phải từ hôm nay trở đi';
    }
    if (form.startDate && form.endDate && form.endDate < form.startDate) {
      e.endDate = 'Ngày kết thúc phải từ ngày bắt đầu trở đi';
    }
    if (form.budget.trim() !== '') {
      const budget = Number(form.budget);
      if (Number.isNaN(budget) || budget < 0 || budget > 10000) {
        e.budget = 'Ngân sách phải là số từ 0 đến 10.000 coin';
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const matches = state.users.filter((u) => u.id !== form.managerId
    && `${u.name} ${u.email} ${u.title || ''}`.toLowerCase().includes(memberQuery.trim().toLowerCase()));

  const handleSubmit = async () => {
    if (saving) return;
    // Mã tự sinh: nếu trùng với dự án khác (hiếm) thì sinh lại mã khác rồi mới kiểm tra.
    let code = form.code;
    if (!initial && state.projects.some((p) => p.code.toLowerCase() === code.trim().toLowerCase())) {
      code = uniqueProjectCode(state.projects);
      set('code', code);
    }
    if (!validate(code)) return;
    const project: Project = {
      id: initial?.id ?? newId(),
      workspaceId: initial?.workspaceId ?? state.workspace.id,
      code: code.trim().toUpperCase(),
      name: form.name.trim(),
      description: form.description.trim(),
      status: form.status,
      priority: form.priority,
      startDate: form.startDate ? `${form.startDate}T00:00:00` : '',
      endDate: form.endDate ? `${form.endDate}T23:59:59` : '',
      managerId: form.managerId,
      memberIds: initial?.memberIds ?? [form.managerId],
      budget: form.budget.trim() === '' ? undefined : Number(form.budget),
      budgetUsed: initial?.budgetUsed,
      color: form.color,
      createdAt: initial?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setSaving(true);
    try {
      if (initial) {
        if (!await dispatch({ type: 'PROJECT_UPDATE', project })) return;
        toast('Đã cập nhật dự án', project.name);
      } else if (canDirect) {
        if (!await dispatch({ type: 'PROJECT_ADD', project, inviteeIds: form.memberIds })) return;
        toast('Đã tạo dự án', `${project.code} · ${project.name}`);
      } else {
        // Member: gửi yêu cầu để Admin phê duyệt.
        const ok = await dispatch({
          type: 'PROJECT_REQUEST_CREATE',
          request: {
            id: newId(),
            workspaceId: state.workspace.id,
            type: 'create_project',
            payload: {
              code: project.code,
              name: project.name,
              description: project.description,
              priority: project.priority,
              startDate: project.startDate,
              endDate: project.endDate,
              managerId: project.managerId,
              memberIds: form.memberIds,
              budget: project.budget,
              color: project.color,
            },
            status: 'pending',
            requestedBy: state.currentUserId,
            createdAt: new Date().toISOString(),
          },
        });
        if (!ok) return;
        toast('Đã gửi yêu cầu tạo dự án', 'Admin sẽ phê duyệt trong trang Quản trị.');
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} wide>
      <DialogHeader
        title={initial ? 'Chỉnh sửa dự án' : canDirect ? 'Tạo dự án mới' : 'Yêu cầu tạo dự án'}
        desc={initial ? `Cập nhật thông tin cho ${initial.code}` : canDirect ? 'Điền thông tin để bắt đầu một dự án mới' : 'Yêu cầu của bạn sẽ được gửi đến Admin để phê duyệt'}
        onClose={onClose}
      />
      <DialogBody className="flex flex-col gap-4">
        <Field label="Tên dự án *" error={errors.name ?? errors.code}>
          <Input aria-label="Tên dự án" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ví dụ: Nền tảng thương mại điện tử" />
        </Field>

        <Field label="Mô tả">
          <Textarea aria-label="Mô tả" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Mục tiêu, phạm vi và ghi chú của dự án..." rows={3} />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Ngày bắt đầu" error={errors.startDate}>
            <Input
              type="date"
              value={form.startDate}
              min={initial ? undefined : toISODate(new Date()).slice(0, 10)}
              onChange={(e) => set('startDate', e.target.value)}
            />
          </Field>
          <Field label="Ngày kết thúc" error={errors.endDate}>
            <Input
              type="date"
              value={form.endDate}
              min={form.startDate || undefined}
              onChange={(e) => set('endDate', e.target.value)}
            />
          </Field>
        </div>

        {!initial && (
          <Field label="Mời thành viên">
            <p className="text-xs text-muted-foreground">Người được mời sẽ vào dự án sau khi chấp nhận.</p>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)}
                aria-label="Tìm thành viên" placeholder="Tìm theo tên, email hoặc chức danh" />
            </div>
            <div className="max-h-36 overflow-y-auto rounded-lg border bg-background p-1">
              {matches.map((u) => (
                <label key={u.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-accent">
                  <Checkbox label={`Mời ${u.name}`} checked={form.memberIds.includes(u.id)} onChange={() => toggleMember(u.id)} />
                  <Avatar name={u.name} avatarUrl={u.avatarUrl} size="xs" />
                  <span className="min-w-0 truncate text-sm">{u.name}</span>
                </label>
              ))}
              {!matches.length && <p className="p-3 text-sm text-muted-foreground">Không tìm thấy thành viên.</p>}
            </div>
          </Field>
        )}

        <details className="rounded-lg border bg-background px-4 py-3" open={Boolean(initial || errors.budget || errors.managerId) || undefined}>
          <summary className="cursor-pointer text-sm font-semibold">Thiết lập dự án</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {initial && canChangeStatus && (
              <Field label="Trạng thái">
                <Select value={form.status} onChange={(e) => set('status', e.target.value as ProjectStatus)}>
                  {PROJECT_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
              </Field>
            )}
            {!managerLocked && (
              <Field label="Chủ dự án" error={errors.managerId}>
                <Select value={form.managerId} onChange={(e) => setManager(e.target.value)}>
                  {state.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === me.id ? ' (Bạn)' : ''}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Mức độ ưu tiên">
              <Select value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
                {PRIORITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </Select>
            </Field>
            <Field label="Ngân sách (coin)" error={errors.budget}>
              <Input aria-label="Ngân sách (coin)" type="number" min={0} max={10000} value={form.budget} onChange={(e) => set('budget', e.target.value)} placeholder="Tối đa 10.000" />
            </Field>
        <Field label="Màu đại diện">
          <div className="flex items-center gap-2.5">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Chọn màu ${c}`}
                onClick={() => set('color', c)}
                className={cn(
                  'h-9 w-9 rounded-full transition-transform hover:scale-110',
                  form.color === c && 'ring-2 ring-ring ring-offset-2 ring-offset-card',
                )}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </Field>
          </div>
        </details>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Hủy
        </Button>
        <Button onClick={handleSubmit} loading={saving}>{initial ? 'Lưu thay đổi' : canDirect ? 'Tạo dự án' : 'Gửi yêu cầu'}</Button>
      </DialogFooter>
    </Dialog>
  );
}
