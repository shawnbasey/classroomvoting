-- ClassPulse Classroom Voting Schema, RLS, Realtime, and Hardened RPCs
create extension if not exists pgcrypto;

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  room_code text unique not null check (room_code ~ '^[A-Z2-9]{4,8}$'),
  status text not null default 'LOBBY' check (status in ('LOBBY', 'VOTING', 'REVEAL')),
  current_question_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  client_token text not null check (char_length(btrim(client_token)) >= 8),
  name text not null check (char_length(name) between 1 and 18),
  avatar text not null check (char_length(btrim(avatar)) >= 1),
  kicked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (session_id, client_token)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  mode text not null check (mode in ('2d', 'mcq')),
  prompt text not null check (char_length(btrim(prompt)) > 0),
  config jsonb not null default '{}'::jsonb,
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

do $$
begin
  alter table public.sessions
    add constraint sessions_current_question_fkey
    foreign key (current_question_id) references public.questions(id) on delete set null;
exception
  when duplicate_object then null;
end $$;

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  unique (question_id, participant_id)
);

create table if not exists public.session_secrets (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  host_token_hash text not null
);

-- Realtime publication (idempotent)
do $$ begin alter publication supabase_realtime add table public.sessions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.participants; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.questions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.votes; exception when duplicate_object then null; end $$;

-- Row-Level Security
alter table public.sessions enable row level security;
alter table public.participants enable row level security;
alter table public.questions enable row level security;
alter table public.votes enable row level security;
alter table public.session_secrets enable row level security;

drop policy if exists sessions_read_all on public.sessions;
create policy sessions_read_all on public.sessions for select to anon, authenticated using (true);

drop policy if exists participants_read_all on public.participants;
create policy participants_read_all on public.participants for select to anon, authenticated using (true);

drop policy if exists questions_read_all on public.questions;
create policy questions_read_all on public.questions for select to anon, authenticated using (true);

drop policy if exists votes_read_all on public.votes;
create policy votes_read_all on public.votes for select to anon, authenticated using (true);

-- Private host-token verification helper (never granted to anon/authenticated)
create or replace function public._assert_host_token(p_session_id uuid, p_host_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ok boolean;
begin
  select exists (
    select 1
    from public.session_secrets ss
    where ss.session_id = p_session_id
      and ss.host_token_hash = encode(digest(coalesce(btrim(p_host_token), ''), 'sha256'), 'hex')
  ) into v_ok;

  if not v_ok then
    raise exception 'Invalid instructor PIN or session';
  end if;
end;
$$;

revoke all on function public._assert_host_token(uuid, text) from public, anon, authenticated;

create or replace function public.create_class_session(p_room_code text, p_host_token text)
returns public.sessions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_token text := btrim(coalesce(p_host_token, ''));
  v_session public.sessions;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then
    raise exception 'Invalid room code format';
  end if;
  if char_length(v_token) < 16 then
    raise exception 'Host token must be at least 16 characters';
  end if;

  insert into public.sessions (room_code, status)
  values (v_code, 'LOBBY')
  returning * into v_session;

  insert into public.session_secrets (session_id, host_token_hash)
  values (v_session.id, encode(digest(v_token, 'sha256'), 'hex'));

  return v_session;
end;
$$;

create or replace function public.verify_host_session(p_room_code text, p_host_token text)
returns public.sessions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_token text := btrim(coalesce(p_host_token, ''));
  v_session public.sessions;
begin
  select s.* into v_session
  from public.sessions s
  join public.session_secrets ss on ss.session_id = s.id
  where s.room_code = v_code
    and ss.host_token_hash = encode(digest(v_token, 'sha256'), 'hex');

  if not found then
    raise exception 'Invalid instructor PIN or room code';
  end if;

  return v_session;
end;
$$;

create or replace function public.set_session_state(
  p_session_id uuid,
  p_host_token text,
  p_status text,
  p_current_question_id uuid default null
)
returns public.sessions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.sessions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);

  if p_status not in ('LOBBY', 'VOTING', 'REVEAL') then
    raise exception 'Invalid session status';
  end if;

  if p_current_question_id is not null and not exists (
    select 1 from public.questions q where q.id = p_current_question_id and q.session_id = p_session_id
  ) then
    raise exception 'Question does not belong to session';
  end if;

  update public.sessions
  set status = p_status,
      current_question_id = p_current_question_id
  where id = p_session_id
  returning * into v_session;

  return v_session;
end;
$$;

create or replace function public.save_question(
  p_session_id uuid,
  p_host_token text,
  p_mode text,
  p_prompt text,
  p_config jsonb,
  p_launch_now boolean default false
)
returns public.questions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_prompt text := btrim(coalesce(p_prompt, ''));
  v_order integer;
  v_question public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);

  if p_mode not in ('2d', 'mcq') then
    raise exception 'Invalid question mode';
  end if;
  if char_length(v_prompt) = 0 then
    raise exception 'Question prompt cannot be empty';
  end if;

  select coalesce(max(order_index) + 1, 0) into v_order
  from public.questions
  where session_id = p_session_id;

  insert into public.questions (session_id, mode, prompt, config, order_index)
  values (p_session_id, p_mode, v_prompt, coalesce(p_config, '{}'::jsonb), v_order)
  returning * into v_question;

  if coalesce(p_launch_now, false) then
    update public.sessions
    set status = 'VOTING',
        current_question_id = v_question.id
    where id = p_session_id;
  end if;

  return v_question;
end;
$$;

create or replace function public.import_questions_bulk(
  p_session_id uuid,
  p_host_token text,
  p_items jsonb
)
returns setof public.questions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_item jsonb;
  v_mode text;
  v_prompt text;
  v_order integer;
  v_question public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 200 then
    raise exception 'Import batch must contain 1 to 200 items';
  end if;

  select coalesce(max(order_index) + 1, 0) into v_order
  from public.questions
  where session_id = p_session_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_mode := coalesce(v_item->>'mode', '');
    v_prompt := btrim(coalesce(v_item->>'prompt', ''));
    if v_mode not in ('2d', 'mcq') then
      raise exception 'Invalid question mode in bulk import';
    end if;
    if char_length(v_prompt) = 0 then
      raise exception 'Empty prompt in bulk import';
    end if;

    insert into public.questions (session_id, mode, prompt, config, order_index)
    values (p_session_id, v_mode, v_prompt, coalesce(v_item->'config', '{}'::jsonb), v_order)
    returning * into v_question;

    v_order := v_order + 1;
    return next v_question;
  end loop;
end;
$$;

create or replace function public.kick_participant(
  p_session_id uuid,
  p_host_token text,
  p_participant_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._assert_host_token(p_session_id, p_host_token);

  update public.participants
  set kicked = true
  where id = p_participant_id
    and session_id = p_session_id;
end;
$$;

create or replace function public.join_session(
  p_room_code text,
  p_client_token text,
  p_name text,
  p_avatar text
)
returns public.participants
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_token text := btrim(coalesce(p_client_token, ''));
  v_name text := left(btrim(coalesce(p_name, '')), 18);
  v_avatar text := btrim(coalesce(p_avatar, ''));
  v_session_id uuid;
  v_participant public.participants;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then
    raise exception 'Invalid room code';
  end if;
  if char_length(v_token) < 8 then
    raise exception 'Invalid client token';
  end if;
  if char_length(v_name) < 1 then
    raise exception 'Display name is required';
  end if;
  if char_length(v_avatar) < 1 then
    raise exception 'Avatar is required';
  end if;

  select id into v_session_id
  from public.sessions
  where room_code = v_code;

  if not found then
    raise exception 'Class room not found';
  end if;

  select * into v_participant
  from public.participants
  where session_id = v_session_id
    and client_token = v_token;

  if found then
    if v_participant.kicked then
      return v_participant;
    end if;

    update public.participants
    set name = v_name,
        avatar = v_avatar
    where id = v_participant.id
    returning * into v_participant;

    return v_participant;
  end if;

  insert into public.participants (session_id, client_token, name, avatar)
  values (v_session_id, v_token, v_name, v_avatar)
  returning * into v_participant;

  return v_participant;
end;
$$;

create or replace function public.cast_vote(
  p_question_id uuid,
  p_participant_id uuid,
  p_client_token text,
  p_payload jsonb
)
returns public.votes
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_participant public.participants;
  v_question public.questions;
  v_session public.sessions;
  v_x integer;
  v_y integer;
  v_idx integer;
  v_label text;
  v_payload jsonb;
  v_vote public.votes;
begin
  select * into v_participant
  from public.participants
  where id = p_participant_id
    and client_token = btrim(coalesce(p_client_token, ''));

  if not found then
    raise exception 'Participant not found';
  end if;
  if v_participant.kicked then
    raise exception 'Participant was removed from session';
  end if;

  select * into v_question
  from public.questions
  where id = p_question_id;

  if not found then
    raise exception 'Question not found';
  end if;

  select * into v_session
  from public.sessions
  where id = v_question.session_id;

  if v_session.id <> v_participant.session_id
     or v_session.status <> 'VOTING'
     or v_session.current_question_id <> p_question_id then
    raise exception 'Voting is not currently open for this question';
  end if;

  if v_question.mode = '2d' then
    if not (p_payload ? 'x' and p_payload ? 'y')
       or jsonb_typeof(p_payload->'x') <> 'number'
       or jsonb_typeof(p_payload->'y') <> 'number' then
      raise exception 'Invalid 2D vote coordinates';
    end if;
    if (p_payload->>'x')::numeric <> floor((p_payload->>'x')::numeric)
       or (p_payload->>'y')::numeric <> floor((p_payload->>'y')::numeric) then
      raise exception '2D coordinates must be integers';
    end if;
    v_x := (p_payload->>'x')::integer;
    v_y := (p_payload->>'y')::integer;
    if v_x < -100 or v_x > 100 or v_y < -100 or v_y > 100 then
      raise exception '2D coordinates must be between -100 and 100';
    end if;
    v_payload := jsonb_build_object('x', v_x, 'y', v_y);
  elsif v_question.mode = 'mcq' then
    if not (p_payload ? 'choiceIndex' and p_payload ? 'choiceLabel')
       or jsonb_typeof(p_payload->'choiceIndex') <> 'number'
       or jsonb_typeof(p_payload->'choiceLabel') <> 'string' then
      raise exception 'Invalid MCQ vote payload';
    end if;
    if (p_payload->>'choiceIndex')::numeric <> floor((p_payload->>'choiceIndex')::numeric) then
      raise exception 'MCQ choiceIndex must be an integer';
    end if;
    v_idx := (p_payload->>'choiceIndex')::integer;
    v_label := btrim(p_payload->>'choiceLabel');
    if v_idx < 0 or char_length(v_label) = 0 then
      raise exception 'Invalid MCQ choice';
    end if;
    if jsonb_typeof(v_question.config->'options') = 'array'
       and v_idx >= jsonb_array_length(v_question.config->'options') then
      raise exception 'MCQ choiceIndex out of bounds';
    end if;
    v_payload := jsonb_build_object('choiceIndex', v_idx, 'choiceLabel', v_label);
  else
    raise exception 'Unsupported question mode';
  end if;

  insert into public.votes (question_id, participant_id, payload, updated_at)
  values (p_question_id, p_participant_id, v_payload, now())
  on conflict (question_id, participant_id)
  do update set payload = excluded.payload, updated_at = now()
  returning * into v_vote;

  return v_vote;
end;
$$;

revoke all on function public.create_class_session(text, text) from public;
revoke all on function public.verify_host_session(text, text) from public;
revoke all on function public.set_session_state(uuid, text, text, uuid) from public;
revoke all on function public.save_question(uuid, text, text, text, jsonb, boolean) from public;
revoke all on function public.import_questions_bulk(uuid, text, jsonb) from public;
revoke all on function public.kick_participant(uuid, text, uuid) from public;
revoke all on function public.join_session(text, text, text, text) from public;
revoke all on function public.cast_vote(uuid, uuid, text, jsonb) from public;

grant execute on function public.create_class_session(text, text) to anon, authenticated;
grant execute on function public.verify_host_session(text, text) to anon, authenticated;
grant execute on function public.set_session_state(uuid, text, text, uuid) to anon, authenticated;
grant execute on function public.save_question(uuid, text, text, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.import_questions_bulk(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.kick_participant(uuid, text, uuid) to anon, authenticated;
grant execute on function public.join_session(text, text, text, text) to anon, authenticated;
grant execute on function public.cast_vote(uuid, uuid, text, jsonb) to anon, authenticated;
