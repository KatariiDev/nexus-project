alter table public.profiles add column if not exists is_super_admin boolean not null default false;
update public.workspace_members set role = 'member' where role not in ('admin', 'member');
alter table public.workspace_members drop constraint if exists workspace_members_role_check;
alter table public.workspace_members add constraint workspace_members_role_check check (role in ('admin', 'member'));
alter table public.workspaces add column if not exists invite_expiry_days integer not null default 3;
alter table public.workspaces drop constraint if exists workspaces_invite_expiry_days_check;
alter table public.workspaces add constraint workspaces_invite_expiry_days_check check (invite_expiry_days between 1 and 30) not valid;
alter table public.tasks add column if not exists assigned_at timestamptz,
  add column if not exists declined_by uuid references public.profiles(id) on delete set null,
  add column if not exists declined_reason text,
  add column if not exists declined_at timestamptz;
alter table public.task_assignees add column if not exists response text,
  add column if not exists responded_at timestamptz,
  add column if not exists decline_reason text;
alter table public.task_assignees drop constraint if exists task_assignees_response_check;
alter table public.task_assignees add constraint task_assignees_response_check check (response in ('accepted', 'declined'));
update public.task_assignees a set response = 'declined', responded_at = t.declined_at, decline_reason = t.declined_reason
  from public.tasks t where a.task_id = t.id and a.user_id = t.declined_by and a.response is null;
update public.task_assignees a set response = 'accepted', responded_at = t.updated_at
  from public.tasks t where a.task_id = t.id and a.response is null and t.status <> 'todo';
alter table public.documents add column if not exists file_url text,
  add column if not exists file_name text,
  add column if not exists file_size bigint,
  add column if not exists file_type text;
alter table public.projects drop constraint if exists projects_budget_limit;
alter table public.projects add constraint projects_budget_limit check (budget between 0 and 10000) not valid;

alter table public.project_requests drop constraint if exists project_requests_type_check;
alter table public.project_requests add constraint project_requests_type_check
  check (type in ('create_project', 'pause_project', 'delete_project', 'join_project', 'invite_member'));
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('assigned', 'due_soon', 'overdue', 'comment', 'project', 'member', 'review', 'declined', 'invite'));

create or replace function public.nexus_is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_super_admin);
$$;

create or replace function public.nexus_admin(workspace uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.ws_role(workspace) = 'admin', false) or public.nexus_is_super_admin();
$$;

create or replace function public.nexus_manage_project(project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = project
    and ((p.manager_id = auth.uid() and public.is_ws_member(p.workspace_id)) or public.nexus_admin(p.workspace_id)));
$$;

create or replace function public.is_project_member(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.nexus_manage_project(p_id) or exists (
    select 1 from public.project_members pm join public.projects p on p.id = pm.project_id
    where pm.project_id = p_id and pm.user_id = auth.uid() and public.is_ws_member(p.workspace_id)
  );
$$;

create or replace function public.nexus_protect_super_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and new.is_super_admin is distinct from
    (case when tg_op = 'UPDATE' then old.is_super_admin else false end)
    and not public.nexus_is_super_admin() then
    raise exception 'Chỉ Quản trị cấp cao mới được đổi quyền này';
  end if;
  return new;
end;
$$;
drop trigger if exists nexus_protect_super_admin on public.profiles;
create trigger nexus_protect_super_admin before insert or update on public.profiles
  for each row execute function public.nexus_protect_super_admin();

drop policy if exists p_proj_select on public.projects;
create policy p_proj_select on public.projects for select using (public.is_project_member(id));
drop policy if exists p_proj_insert on public.projects;
create policy p_proj_insert on public.projects for insert with check (public.nexus_admin(workspace_id));
drop policy if exists p_proj_update on public.projects;
create policy p_proj_update on public.projects for update using (public.nexus_manage_project(id))
  with check (public.nexus_admin(workspace_id) or (manager_id = auth.uid() and public.is_ws_member(workspace_id)));
drop policy if exists p_proj_delete on public.projects;
create policy p_proj_delete on public.projects for delete using (public.nexus_admin(workspace_id));
drop policy if exists p_pm_write on public.project_members;
drop policy if exists p_pm_select on public.project_members;
create policy p_pm_select on public.project_members for select using (public.is_project_member(project_id));

create or replace function public.nexus_discover_projects(workspace uuid)
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'workspace_id', p.workspace_id, 'code', p.code, 'name', p.name, 'description', left(p.description, 300),
    'status', p.status, 'priority', p.priority, 'start_date', p.start_date, 'end_date', p.end_date,
    'manager_id', p.manager_id, 'color', p.color, 'created_at', p.created_at, 'updated_at', p.updated_at)
  from public.projects p where p.workspace_id = workspace and p.status <> 'archived'
    and public.is_ws_member(workspace) and not public.is_project_member(p.id);
$$;
revoke execute on function public.nexus_discover_projects(uuid) from public, anon;
grant execute on function public.nexus_discover_projects(uuid) to authenticated;

drop policy if exists p_tasks_select on public.tasks;
create policy p_tasks_select on public.tasks for select using (public.is_project_member(project_id));
drop policy if exists p_tasks_insert on public.tasks;
create policy p_tasks_insert on public.tasks for insert with check (public.nexus_manage_project(project_id));
drop policy if exists p_tasks_update on public.tasks;
create policy p_tasks_update on public.tasks for update using (public.nexus_manage_project(project_id))
  with check (public.nexus_manage_project(project_id));
drop policy if exists p_tasks_delete on public.tasks;
create policy p_tasks_delete on public.tasks for delete using (public.nexus_manage_project(project_id));

do $$
declare item record;
begin
  for item in select * from (values
    ('task_assignees', 'p_ta'), ('task_watchers', 'p_tw'), ('task_labels', 'p_tl'),
    ('task_dependencies', 'p_td'), ('task_attachments', 'p_att'),
    ('task_comments', 'p_tc'), ('task_checklists', 'p_tcl')
  ) as related(table_name, policy_prefix) loop
    execute format('drop policy if exists %I on public.%I', item.policy_prefix || '_select', item.table_name);
    execute format('create policy %I on public.%I for select using (public.is_task_project_member(task_id))', item.policy_prefix || '_select', item.table_name);
    if item.table_name not in ('task_comments', 'task_checklists') then
      execute format('drop policy if exists %I on public.%I', item.policy_prefix || '_write', item.table_name);
      execute format('create policy %I on public.%I for all using (exists (select 1 from public.tasks t where t.id = task_id and public.nexus_manage_project(t.project_id)))', item.policy_prefix || '_write', item.table_name);
    end if;
  end loop;
end;
$$;

drop policy if exists p_ws_update on public.workspaces;
create policy p_ws_update on public.workspaces for update using (public.nexus_admin(id));
drop policy if exists p_ws_select on public.workspaces;
create policy p_ws_select on public.workspaces for select using (public.is_ws_member(id) or public.nexus_is_super_admin());
drop policy if exists p_wsm_select on public.workspace_members;
create policy p_wsm_select on public.workspace_members for select using (
  user_id = auth.uid() or public.is_ws_member(workspace_id) or public.nexus_is_super_admin());
drop policy if exists p_labels_select on public.labels;
create policy p_labels_select on public.labels for select using (public.is_ws_member(workspace_id) or public.nexus_is_super_admin());
drop policy if exists p_logs_select on public.activity_logs;
create policy p_logs_select on public.activity_logs for select using (public.nexus_admin(workspace_id) or (
  public.is_ws_member(workspace_id) and (
    actor_id = auth.uid()
    or entity_type = 'project' and exists (select 1 from public.projects p where p.id::text = entity_id and public.is_project_member(p.id))
    or entity_type = 'task' and exists (select 1 from public.tasks t where t.id::text = entity_id and public.is_project_member(t.project_id))
    or entity_type = 'comment' and exists (select 1 from public.task_comments c where c.id::text = entity_id and public.is_task_project_member(c.task_id))
    or entity_type = 'document' and exists (select 1 from public.documents d where d.id::text = entity_id and public.is_project_member(d.project_id))
  )
));

insert into storage.buckets (id, name, public, file_size_limit)
values ('project-documents', 'project-documents', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create or replace function public.nexus_document_path_allowed(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p
    where p.workspace_id::text = split_part(object_name, '/', 1)
      and p.id::text = split_part(object_name, '/', 2)
      and public.is_project_member(p.id));
$$;

-- Older deployments used workspace-wide policies for this bucket.
drop policy if exists p_storage_doc_read on storage.objects;
drop policy if exists p_storage_doc_insert on storage.objects;
drop policy if exists p_storage_doc_delete on storage.objects;

drop policy if exists nexus_project_files_read on storage.objects;
create policy nexus_project_files_read on storage.objects for select to authenticated
  using (bucket_id = 'project-documents' and public.nexus_document_path_allowed(name));
drop policy if exists nexus_project_files_upload on storage.objects;
create policy nexus_project_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'project-documents' and public.nexus_document_path_allowed(name));
drop policy if exists nexus_project_files_delete on storage.objects;
create policy nexus_project_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-documents' and public.nexus_document_path_allowed(name) and (
    owner_id = auth.uid()::text or exists (select 1 from public.projects p
      where p.id::text = split_part(name, '/', 2) and public.nexus_manage_project(p.id))));

drop policy if exists p_docs_select on public.documents;
create policy p_docs_select on public.documents for select using (
  case when project_id is null then public.is_ws_member(workspace_id) else public.is_project_member(project_id) end);
drop policy if exists p_docs_insert on public.documents;
create policy p_docs_insert on public.documents for insert with check (author_id = auth.uid()
  and public.project_ws(project_id) = workspace_id and public.is_project_member(project_id)
  and (file_url is null or public.nexus_document_path_allowed(file_url)
    and split_part(file_url, '/', 1) = workspace_id::text and split_part(file_url, '/', 2) = project_id::text));
drop policy if exists p_docs_update on public.documents;
create policy p_docs_update on public.documents for update using (public.is_project_member(project_id)
  and (author_id = auth.uid() or public.nexus_manage_project(project_id)));
drop policy if exists p_docs_delete on public.documents;
create policy p_docs_delete on public.documents for delete using (public.is_project_member(project_id)
  and (author_id = auth.uid() or public.nexus_manage_project(project_id)));

drop policy if exists p_preq_select on public.project_requests;
create policy p_preq_select on public.project_requests for select using (
  public.nexus_admin(workspace_id) or requested_by = auth.uid()
  or (type in ('invite_member', 'join_project') and public.nexus_manage_project(project_id))
  or (type = 'invite_member' and payload->>'invitee_id' = auth.uid()::text and public.is_ws_member(workspace_id)));
drop policy if exists p_preq_update on public.project_requests;
drop policy if exists p_preq_delete on public.project_requests;
create policy p_preq_delete on public.project_requests for delete using (
  type = 'invite_member' and status = 'pending' and public.nexus_manage_project(project_id));
drop policy if exists p_preq_insert on public.project_requests;
create policy p_preq_insert on public.project_requests for insert with check (
  requested_by = auth.uid() and status = 'pending' and (public.is_ws_member(workspace_id) or public.nexus_admin(workspace_id))
  and (case type
    when 'create_project' then project_id is null
    when 'join_project' then public.project_ws(project_id) = workspace_id and not public.is_project_member(project_id)
    else public.project_ws(project_id) = workspace_id and public.nexus_manage_project(project_id)
  end));

create or replace function public.nexus_notify_project_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  project public.projects%rowtype;
  invitee uuid;
  expiry integer;
  request_name text;
begin
  if new.type not in ('invite_member', 'join_project') then
    request_name := coalesce(nullif(new.payload->>'name', ''), 'Yêu cầu dự án');
    insert into public.activity_logs(workspace_id, actor_id, action, entity_type, entity_id, entity_name)
      values (new.workspace_id, new.requested_by, 'đã gửi yêu cầu', 'project', coalesce(new.project_id, new.id)::text, request_name);
    insert into public.notifications(user_id, kind, title, body, link)
      select wm.user_id, 'project', 'Yêu cầu mới cần phê duyệt', request_name, '/admin/approvals?request=' || new.id
      from public.workspace_members wm where wm.workspace_id = new.workspace_id and wm.role = 'admin' and wm.user_id <> new.requested_by;
    return new;
  end if;
  select * into strict project from public.projects where id = new.project_id for update;
  if project.workspace_id <> new.workspace_id or project.status = 'archived' then
    raise exception 'Dự án này không nhận thêm thành viên';
  end if;

  if new.type = 'join_project' then
    if exists (select 1 from public.project_requests r where r.project_id = project.id
      and r.type = new.type and r.status = 'pending' and r.requested_by = new.requested_by) then
      raise exception 'Bạn đã gửi đơn xin tham gia';
    end if;
    insert into public.notifications(user_id, kind, title, body, link)
      select project.manager_id, 'member', 'Có người xin tham gia dự án', project.name,
        '/user/projects/' || project.id || '?tab=activity' where project.manager_id is not null;
  else
    invitee := (new.payload->>'invitee_id')::uuid;
    if invitee is null or invitee = project.manager_id or exists (
      select 1 from public.project_members where project_id = project.id and user_id = invitee
    ) or not exists (
      select 1 from public.workspace_members where workspace_id = project.workspace_id and user_id = invitee
    ) then raise exception 'Người này không thể nhận lời mời'; end if;

    if exists (select 1 from public.project_requests r where r.project_id = project.id
      and r.type = new.type and r.status = 'pending' and r.payload->>'invitee_id' = invitee::text
      and (r.payload->>'expires_at')::timestamptz > now()) then
      raise exception 'Người này đang có lời mời còn hiệu lực';
    end if;
    select invite_expiry_days into expiry from public.workspaces where id = project.workspace_id;
    new.payload := jsonb_build_object('invitee_id', invitee, 'expires_at', now() + make_interval(days => coalesce(expiry, 3)));
    insert into public.notifications(user_id, kind, title, body, link)
      values (invitee, 'invite', 'Bạn được mời vào dự án', project.name, '/user/projects/' || project.id);
  end if;
  return new;
end;
$$;
drop trigger if exists nexus_notify_project_request on public.project_requests;
create trigger nexus_notify_project_request before insert on public.project_requests
  for each row execute function public.nexus_notify_project_request();

create or replace function public.nexus_create_project(workspace uuid, project_data jsonb, invitees uuid[])
returns public.projects language plpgsql security definer set search_path = '' as $$
declare project public.projects%rowtype;
begin
  if auth.uid() is null or not public.nexus_admin(workspace) then raise exception 'Chỉ Admin được tạo dự án trực tiếp'; end if;
  project := jsonb_populate_record(null::public.projects, project_data);
  if not exists (select 1 from public.workspace_members wm where wm.workspace_id = workspace and wm.user_id = project.manager_id)
    or coalesce(btrim(project.name), '') = '' or coalesce(btrim(project.code), '') = ''
    or project.end_date < project.start_date then raise exception 'Thông tin dự án không hợp lệ'; end if;
  insert into public.projects(id, workspace_id, code, name, description, priority, start_date, end_date, manager_id, budget, color, created_by)
  values (coalesce(project.id, gen_random_uuid()), workspace, project.code, project.name, project.description,
    project.priority, project.start_date, project.end_date, project.manager_id, project.budget, project.color, auth.uid())
  returning * into project;
  insert into public.project_members(project_id, user_id) values (project.id, project.manager_id);
  insert into public.project_requests(workspace_id, type, project_id, payload, requested_by)
    select distinct workspace, 'invite_member', project.id, jsonb_build_object('invitee_id', u), auth.uid()
    from unnest(invitees) u where u <> project.manager_id;
  insert into public.activity_logs(workspace_id, actor_id, action, entity_type, entity_id, entity_name)
    values (workspace, auth.uid(), 'đã tạo', 'project', project.id::text, project.name);
  return project;
end;
$$;

create or replace function public.nexus_review_project_request(request_id uuid, approved boolean, note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  request public.project_requests%rowtype;
  project public.projects%rowtype;
  new_member uuid;
  deleted_id uuid;
  p jsonb;
begin
  select * into strict request from public.project_requests where id = request_id for update;
  if auth.uid() is null or request.status <> 'pending' or approved is null then
    raise exception 'Yêu cầu đã được xử lý hoặc không hợp lệ';
  end if;
  if request.project_id is not null then
    select * into strict project from public.projects where id = request.project_id and workspace_id = request.workspace_id;
  end if;
  if request.type = 'invite_member' then
    new_member := (request.payload->>'invitee_id')::uuid;
    if new_member is distinct from auth.uid() or not public.is_ws_member(request.workspace_id)
      or (approved and coalesce((request.payload->>'expires_at')::timestamptz <= now(), true)) then
      raise exception 'Bạn không thể xử lý lời mời này hoặc lời mời đã hết hạn';
    end if;
  elsif request.type = 'join_project' then
    if not public.nexus_manage_project(project.id) then raise exception 'Bạn không có quyền duyệt đơn tham gia'; end if;
    new_member := request.requested_by;
    if approved and not exists (select 1 from public.workspace_members where workspace_id = project.workspace_id and user_id = new_member)
      then raise exception 'Người gửi không còn trong workspace'; end if;
  elsif not public.nexus_admin(request.workspace_id) then
    raise exception 'Chỉ Admin được duyệt yêu cầu này';
  end if;

  if approved then
    if request.type = 'create_project' then
      p := request.payload;
      project := public.nexus_create_project(request.workspace_id, jsonb_build_object(
        'name', p->>'name', 'code', p->>'code', 'description', p->>'description',
        'priority', coalesce(p->>'priority', 'medium'), 'start_date', nullif(left(p->>'startDate', 10), ''),
        'end_date', nullif(left(p->>'endDate', 10), ''), 'manager_id', request.requested_by,
        'budget', p->'budget', 'color', p->>'color'),
        array(select value::uuid from jsonb_array_elements_text(coalesce(p->'memberIds', '[]'::jsonb))));
    elsif request.type = 'pause_project' then
      update public.projects set status = 'paused' where id = project.id returning * into project;
    elsif request.type = 'delete_project' then
      deleted_id := project.id;
    else
      if project.status = 'archived' then raise exception 'Dự án đã được lưu trữ'; end if;
      insert into public.project_members(project_id, user_id) values (project.id, new_member) on conflict do nothing;
    end if;
  end if;

  update public.project_requests set status = case when approved then 'approved' else 'rejected' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = note
    where id = request.id returning * into request;
  if project.id is not null and request.type <> 'create_project' then
    insert into public.activity_logs(workspace_id, actor_id, action, entity_type, entity_id, entity_name)
      values (request.workspace_id, auth.uid(), (case when approved then 'đã duyệt' else 'đã từ chối' end) || ' yêu cầu dự án',
        'project', project.id::text, project.name);
  end if;
  if request.requested_by <> auth.uid() then
    insert into public.notifications(user_id, kind, title, body, link) values (request.requested_by, 'project',
      case when approved then 'Yêu cầu đã được duyệt' else 'Yêu cầu đã bị từ chối' end,
      coalesce(project.name, request.payload->>'name', 'Yêu cầu dự án') || coalesce(' · ' || nullif(note, ''), ''),
      case when project.id is null or deleted_id is not null then '/user/projects' else '/user/projects/' || project.id end);
  end if;
  if deleted_id is not null then delete from public.projects where id = deleted_id; end if;
  return jsonb_build_object('reviewed_at', request.reviewed_at, 'deleted_id', deleted_id,
    'project', case when approved and deleted_id is null then to_jsonb(project) end,
    'members', (select coalesce(jsonb_agg(user_id), '[]'::jsonb) from public.project_members where project_id = project.id));
end;
$$;

revoke execute on function public.nexus_create_project(uuid, jsonb, uuid[]),
  public.nexus_review_project_request(uuid, boolean, text) from public, anon;
grant execute on function public.nexus_create_project(uuid, jsonb, uuid[]),
  public.nexus_review_project_request(uuid, boolean, text) to authenticated;

create or replace function public.accept_project_invite(p_request_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform public.nexus_review_project_request(p_request_id, true, null);
end;
$$;
revoke execute on function public.accept_project_invite(uuid) from public, anon;
grant execute on function public.accept_project_invite(uuid) to authenticated;

create or replace function public.nexus_respond_to_task(task_id uuid, previous_status text, next_status text, reason text default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  task public.tasks%rowtype;
  project public.projects%rowtype;
  can_manage boolean;
  assignment public.task_assignees%rowtype;
  declined boolean := reason is not null;
  changed_at timestamptz := now();
  link text := '/user/tasks/' || task_id;
begin
  select * into strict task from public.tasks where id = task_id for update;
  select * into strict project from public.projects where id = task.project_id;
  can_manage := public.nexus_manage_project(project.id);
  select * into assignment from public.task_assignees a where a.task_id = task.id and a.user_id = auth.uid();

  if auth.uid() is null or task.status is distinct from previous_status then
    raise exception 'Nhiệm vụ đã thay đổi. Hãy tải lại và thử lại';
  end if;
  if (declined or not can_manage) and (not public.is_project_member(project.id) or assignment.user_id is null)
    then raise exception 'Chỉ người được giao mới có quyền phản hồi nhiệm vụ'; end if;

  if declined then
    if task.status not in ('todo', 'in_progress') or assignment.response is not null or length(btrim(reason)) not between 1 and 500 then
      raise exception 'Nhiệm vụ không còn chờ phản hồi hoặc lý do không hợp lệ';
    end if;
    update public.task_assignees a set response = 'declined', responded_at = changed_at, decline_reason = btrim(reason)
      where a.task_id = task.id and a.user_id = auth.uid();
    update public.tasks set declined_by = auth.uid(), declined_reason = btrim(reason), declined_at = changed_at where id = task.id;
    insert into public.notifications(user_id, kind, title, body, link)
      select project.manager_id, 'declined', 'Nhiệm vụ bị từ chối', task.title || ' · ' || btrim(reason), link
      where project.manager_id is not null;
  else
    if not can_manage and (assignment.response = 'declined' or not (
      (task.status = 'todo' and next_status in ('in_progress', 'in_review')) or
      (task.status = 'in_progress' and (next_status = 'in_review' or (next_status = 'in_progress' and assignment.response is null)))
    )) then raise exception 'Bạn không có quyền chuyển sang trạng thái này'; end if;
    if next_status in ('in_progress', 'in_review', 'done') then
      update public.task_assignees a set response = 'accepted', responded_at = changed_at
        where a.task_id = task.id and a.user_id = auth.uid() and a.response is null;
    end if;
    update public.tasks set status = next_status, completed_at = case when next_status = 'done' then changed_at end where id = task.id;

    if task.status <> 'in_review' and next_status = 'in_review' then
      insert into public.notifications(user_id, kind, title, body, link)
        select reviewer, 'review', 'Nhiệm vụ chờ duyệt', task.title, link from (
          select project.manager_id as reviewer union
          select user_id from public.workspace_members where workspace_id = project.workspace_id and role = 'admin'
        ) reviewers where reviewer is not null and reviewer <> auth.uid();
    elsif task.status = 'in_review' and next_status <> 'in_review' then
      insert into public.notifications(user_id, kind, title, body, link)
        select a.user_id, 'review', case when next_status = 'done' then 'Nhiệm vụ đã được duyệt' else 'Nhiệm vụ được trả về' end,
          task.title, link from public.task_assignees a where a.task_id = task.id and a.user_id <> auth.uid();
    end if;
  end if;

  insert into public.activity_logs(workspace_id, actor_id, action, entity_type, entity_id, entity_name)
    values (project.workspace_id, auth.uid(), case when declined then 'đã từ chối nhận' else 'đã chuyển trạng thái' end,
      'task', task.id::text, task.title);
  return changed_at;
end;
$$;
revoke execute on function public.nexus_respond_to_task(uuid, text, text, text) from public, anon;
grant execute on function public.nexus_respond_to_task(uuid, text, text, text) to authenticated;

update public.tasks t set assigned_at = assignments.assigned_at
from (select task_id, max(created_at) as assigned_at from public.task_assignees group by task_id) assignments
where t.id = assignments.task_id and t.status = 'todo' and t.assigned_at is null;

create index if not exists nexus_pending_assignment_deadline_idx on public.task_assignees(created_at) where response is null;

create or replace function public.nexus_accept_overdue_tasks()
returns void language sql set search_path = '' as $$
  with due_tasks as materialized (
    select t.id, t.project_id, t.title from public.tasks t where t.status in ('todo', 'in_progress')
      and exists (select 1 from public.task_assignees a where a.task_id = t.id
        and a.response is null and a.created_at <= now() - interval '12 hours')
    for update of t skip locked
  ), accepted as (
    update public.task_assignees a set response = 'accepted', responded_at = now()
    from due_tasks where a.task_id = due_tasks.id and a.response is null and a.created_at <= now() - interval '12 hours'
    returning a.task_id, a.user_id
  ), started as (
    update public.tasks t set status = 'in_progress'
    where t.status = 'todo' and exists (select 1 from accepted a where a.task_id = t.id)
  )
  insert into public.activity_logs(workspace_id, actor_id, action, entity_type, entity_id, entity_name)
    select p.workspace_id, a.user_id, 'đã tự nhận nhiệm vụ sau 12 giờ', 'task', t.id::text, t.title
    from accepted a join due_tasks t on t.id = a.task_id join public.projects p on p.id = t.project_id;
$$;
revoke execute on function public.nexus_accept_overdue_tasks() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('nexus-accept-overdue-tasks', '* * * * *', 'select public.nexus_accept_overdue_tasks()');
