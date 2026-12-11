-- ClassPulse Phase 2: 100-Member Teacher Cap, Supabase Auth Profiles, Admin RPCs, and Feedback Reports
create table if not exists public.teacher_settings (
  id integer primary key default 1 check (id = 1),
  max_teachers integer not null default 100 check (max_teachers between 1 and 10000),
  signups_open boolean not null default true,
  admin_email text not null default 'facutsciam@gmail.com'
);
insert into public.teacher_settings (id) values (1) on conflict (id) do nothing;
alter table public.teacher_settings enable row level security;

create table if not exists public.teacher_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'teacher' check (role in ('teacher', 'admin')),
  owner_hash text check (owner_hash is null or owner_hash ~ '^[0-9a-f]{64}$'),
  newsletter_verified boolean not null default false,
  newsletter_consented_at timestamptz,
  plan_tier text not null default 'beta_free' check (plan_tier in ('beta_free', 'pro', 'campus')),
  subscription_status text not null default 'active' check (subscription_status in ('active', 'trialing', 'past_due', 'canceled')),
  billing_customer_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);
alter table public.teacher_profiles enable row level security;
drop policy if exists teacher_profiles_select_own on public.teacher_profiles;
create policy teacher_profiles_select_own on public.teacher_profiles
  for select to authenticated using (auth.uid() = id);

insert into public.teacher_profiles (id, email, role, newsletter_verified)
select
  u.id,
  coalesce(u.email, ''),
  case when lower(btrim(coalesce(u.email, ''))) = 'facutsciam@gmail.com' then 'admin' else 'teacher' end,
  case when lower(btrim(coalesce(u.email, ''))) = 'facutsciam@gmail.com' then true else false end
from auth.users u
on conflict (id) do nothing;

create or replace function public.enforce_teacher_signup_cap()
returns trigger language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_max integer;
  v_open boolean;
  v_admin_email text;
  v_cnt bigint;
begin
  perform pg_advisory_xact_lock(948201);
  select max_teachers, signups_open, admin_email
    into v_max, v_open, v_admin_email
    from public.teacher_settings where id = 1;
  if lower(btrim(coalesce(new.email, ''))) <> lower(coalesce(v_admin_email, 'facutsciam@gmail.com')) then
    if not coalesce(v_open, true) then
      raise exception 'Teacher signups are currently paused';
    end if;
    select count(*) into v_cnt from public.teacher_profiles;
    if v_cnt >= coalesce(v_max, 100) then
      raise exception 'Teacher Beta is full (maximum % members reached)', coalesce(v_max, 100);
    end if;
  end if;
  return new;
end; $$;

create or replace function public.handle_new_teacher_user()
returns trigger language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_admin_email text;
  v_is_admin boolean;
begin
  select admin_email into v_admin_email from public.teacher_settings where id = 1;
  v_is_admin := lower(btrim(coalesce(new.email, ''))) = lower(coalesce(v_admin_email, 'facutsciam@gmail.com'));
  insert into public.teacher_profiles (id, email, role, newsletter_verified)
  values (new.id, coalesce(new.email, ''), case when v_is_admin then 'admin' else 'teacher' end, v_is_admin)
  on conflict (id) do update set email = excluded.email;
  return new;
end; $$;

drop trigger if exists trg_enforce_teacher_signup_cap on auth.users;
create trigger trg_enforce_teacher_signup_cap
  before insert on auth.users for each row execute function public.enforce_teacher_signup_cap();

drop trigger if exists trg_handle_new_teacher_user on auth.users;
create trigger trg_handle_new_teacher_user
  after insert on auth.users for each row execute function public.handle_new_teacher_user();

create or replace function public._assert_active_teacher(p_uid uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_uid is null or not exists (
    select 1 from public.teacher_profiles where id = p_uid and subscription_status in ('active', 'trialing')
  ) then
    raise exception 'Active teacher profile required';
  end if;
end; $$;
revoke all on function public._assert_active_teacher(uuid) from public, anon, authenticated;

create or replace function public.get_classroom_seat_status()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_max integer;
  v_open boolean;
  v_cnt bigint;
begin
  select max_teachers, signups_open into v_max, v_open from public.teacher_settings where id = 1;
  select count(*) into v_cnt from public.teacher_profiles;
  v_max := coalesce(v_max, 100);
  v_open := coalesce(v_open, true);
  return jsonb_build_object(
    'seats_taken', v_cnt,
    'seats_max', v_max,
    'signups_open', v_open,
    'is_full', (not v_open or v_cnt >= v_max)
  );
end; $$;

create or replace function public.register_my_teacher_workspace(p_owner_hash text)
returns public.teacher_profiles language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text := btrim(coalesce(p_owner_hash, ''));
  v_row public.teacher_profiles;
begin
  perform public._assert_active_teacher(auth.uid());
  if v_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid owner hash format'; end if;
  update public.teacher_profiles
    set owner_hash = v_hash,
        newsletter_verified = true,
        newsletter_consented_at = coalesce(newsletter_consented_at, now())
    where id = auth.uid()
    returning * into v_row;
  return v_row;
end; $$;

create table if not exists public.feedback_reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('bug', 'feature')),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  contact_email text not null default '' check (char_length(contact_email) <= 254),
  page_path text not null default '' check (char_length(page_path) <= 200),
  reporter_user_id uuid references auth.users(id) on delete set null,
  client_key_hash text not null check (client_key_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);
alter table public.feedback_reports enable row level security;

create or replace function public.submit_feedback_report(
  p_kind text, p_description text, p_contact_email text default '',
  p_page_path text default '', p_client_key text default '', p_honeypot text default ''
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_desc text := btrim(coalesce(p_description, ''));
  v_email text := btrim(coalesce(p_contact_email, ''));
  v_path text := btrim(coalesce(p_page_path, ''));
  v_key text := btrim(coalesce(p_client_key, ''));
  v_hash text;
  v_recent bigint;
  v_id uuid;
begin
  if btrim(coalesce(p_honeypot, '')) <> '' then return gen_random_uuid(); end if;
  if v_kind not in ('bug', 'feature') then raise exception 'Invalid report kind'; end if;
  if char_length(v_desc) not between 10 and 2000 then raise exception 'Description must be 10 to 2000 characters'; end if;
  if char_length(v_email) > 254 then raise exception 'Contact email too long'; end if;
  if char_length(v_path) > 200 then raise exception 'Page path too long'; end if;
  if char_length(v_key) not between 8 and 128 then raise exception 'Invalid client key'; end if;
  v_hash := encode(digest(v_key, 'sha256'), 'hex');
  select count(*) into v_recent from public.feedback_reports
    where client_key_hash = v_hash and created_at >= now() - interval '15 minutes';
  if v_recent >= 5 then raise exception 'Rate limit exceeded. Please try again later.'; end if;
  insert into public.feedback_reports (kind, description, contact_email, page_path, reporter_user_id, client_key_hash)
  values (v_kind, v_desc, v_email, v_path, auth.uid(), v_hash) returning id into v_id;
  return v_id;
end; $$;

create or replace function public._assert_classroom_admin()
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.teacher_profiles tp
    join public.teacher_settings ts on ts.id = 1
    where tp.id = auth.uid() and tp.role = 'admin' and lower(tp.email) = lower(ts.admin_email)
  ) then
    raise exception 'Admin access required';
  end if;
end; $$;
revoke all on function public._assert_classroom_admin() from public, anon, authenticated;

create or replace function public.admin_list_teachers()
returns table(
  id uuid, email text, role text, newsletter_verified boolean,
  plan_tier text, subscription_status text, room_count bigint, set_count bigint, created_at timestamptz
) language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_classroom_admin();
  return query
    select tp.id, tp.email, tp.role, tp.newsletter_verified, tp.plan_tier, tp.subscription_status,
      coalesce((select count(*) from public.session_secrets ss where tp.owner_hash is not null and ss.owner_pin_hash = tp.owner_hash), 0)::bigint,
      coalesce((select count(*) from public.question_sets qs where tp.owner_hash is not null and qs.owner_pin_hash = tp.owner_hash), 0)::bigint,
      tp.created_at
    from public.teacher_profiles tp
    order by tp.created_at desc;
end; $$;

create or replace function public.admin_set_signups_open(p_open boolean)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_classroom_admin();
  update public.teacher_settings set signups_open = coalesce(p_open, true) where id = 1;
  return public.get_classroom_seat_status();
end; $$;

create or replace function public.admin_delete_teacher(p_target_user_id uuid)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_role text;
  v_owner_hash text;
begin
  perform public._assert_classroom_admin();
  if p_target_user_id is null or p_target_user_id = auth.uid() then
    raise exception 'Cannot delete own admin account';
  end if;
  select role, owner_hash into v_role, v_owner_hash from public.teacher_profiles where id = p_target_user_id;
  if not found then raise exception 'Teacher not found'; end if;
  if v_role = 'admin' then raise exception 'Cannot delete owner admin account'; end if;
  if v_owner_hash is not null then
    delete from public.question_sets where owner_pin_hash = v_owner_hash;
    delete from public.sessions s using public.session_secrets ss
      where ss.session_id = s.id and ss.owner_pin_hash = v_owner_hash;
  end if;
  delete from auth.users where id = p_target_user_id;
end; $$;

create or replace function public.admin_list_feedback()
returns table(
  id uuid, kind text, description text, contact_email text,
  page_path text, status text, created_at timestamptz
) language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_classroom_admin();
  return query
    select fr.id, fr.kind, fr.description, fr.contact_email, fr.page_path, fr.status, fr.created_at
    from public.feedback_reports fr
    order by fr.created_at desc;
end; $$;

create or replace function public.admin_set_feedback_status(p_report_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_classroom_admin();
  if p_status not in ('open', 'resolved') then raise exception 'Invalid feedback status'; end if;
  update public.feedback_reports set status = p_status where id = p_report_id;
end; $$;

create or replace function public.admin_delete_feedback(p_report_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_classroom_admin();
  delete from public.feedback_reports where id = p_report_id;
end; $$;

revoke all on function public.get_classroom_seat_status() from public;
revoke all on function public.register_my_teacher_workspace(text) from public;
revoke all on function public.submit_feedback_report(text, text, text, text, text, text) from public;
revoke all on function public.admin_list_teachers() from public;
revoke all on function public.admin_set_signups_open(boolean) from public;
revoke all on function public.admin_delete_teacher(uuid) from public;
revoke all on function public.admin_list_feedback() from public;
revoke all on function public.admin_set_feedback_status(uuid, text) from public;
revoke all on function public.admin_delete_feedback(uuid) from public;

grant execute on function public.get_classroom_seat_status() to anon, authenticated;
grant execute on function public.register_my_teacher_workspace(text) to authenticated;
grant execute on function public.submit_feedback_report(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_list_teachers() to authenticated;
grant execute on function public.admin_set_signups_open(boolean) to authenticated;
grant execute on function public.admin_delete_teacher(uuid) to authenticated;
grant execute on function public.admin_list_feedback() to authenticated;
grant execute on function public.admin_set_feedback_status(uuid, text) to authenticated;
grant execute on function public.admin_delete_feedback(uuid) to authenticated;

notify pgrst, 'reload schema';
