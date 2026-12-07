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
  name text not null check (char_length(btrim(name)) between 1 and 18),
  avatar text not null check (char_length(btrim(avatar)) between 1 and 16),
  kicked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.participant_secrets (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  client_token_hash text not null,
  unique (session_id, client_token_hash)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  mode text not null check (mode in ('2d', 'mcq')),
  prompt text not null check (char_length(btrim(prompt)) between 1 and 500),
  config jsonb not null default '{}'::jsonb,
  order_index integer not null default 0 check (order_index >= 0 and order_index <= 1000),
  created_at timestamptz not null default now()
);

do $$ begin
  alter table public.sessions add constraint sessions_current_question_fkey
    foreign key (current_question_id) references public.questions(id) on delete set null;
exception when duplicate_object then null; end $$;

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

-- Realtime publication (public tables only; never session_secrets or participant_secrets)
do $$ begin alter publication supabase_realtime add table public.sessions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.participants; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.questions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.votes; exception when duplicate_object then null; end $$;
-- Row-Level Security (secret tables have zero client policies; public tables allow SELECT only)
alter table public.sessions enable row level security; alter table public.participants enable row level security;
alter table public.participant_secrets enable row level security; alter table public.questions enable row level security;
alter table public.votes enable row level security; alter table public.session_secrets enable row level security;
drop policy if exists sessions_read_all on public.sessions;
create policy sessions_read_all on public.sessions for select to anon, authenticated using (true);
drop policy if exists participants_read_all on public.participants;
create policy participants_read_all on public.participants for select to anon, authenticated using (true);
drop policy if exists questions_read_all on public.questions;
create policy questions_read_all on public.questions for select to anon, authenticated using (true);
drop policy if exists votes_read_all on public.votes;
create policy votes_read_all on public.votes for select to anon, authenticated using (true);

create or replace function public._assert_host_token(p_session_id uuid, p_host_token text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_tok text := btrim(coalesce(p_host_token, '')); v_ok boolean;
begin
  if char_length(v_tok) not between 16 and 256 then raise exception 'Invalid instructor PIN or session'; end if;
  select exists (select 1 from public.session_secrets ss where ss.session_id = p_session_id and ss.host_token_hash = encode(digest(v_tok, 'sha256'), 'hex')) into v_ok;
  if not v_ok then raise exception 'Invalid instructor PIN or session'; end if;
end; $$;
revoke all on function public._assert_host_token(uuid, text) from public, anon, authenticated;
create or replace function public._validate_question_config(p_mode text, p_config jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_elem jsonb; v_k text;
begin
  if p_mode not in ('2d', 'mcq') then raise exception 'Invalid question mode'; end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' then raise exception 'Question config must be a JSON object'; end if;
  if p_mode = 'mcq' then
    if jsonb_typeof(p_config->'options') <> 'array' or jsonb_array_length(p_config->'options') not between 2 and 26 then
      raise exception 'MCQ config options must be an array of 2 to 26 choices';
    end if;
    for v_elem in select * from jsonb_array_elements(p_config->'options') loop
      if jsonb_typeof(v_elem) <> 'string' or char_length(btrim(v_elem #>> '{}')) not between 1 and 200 then
        raise exception 'Each MCQ option must be a string of 1 to 200 characters';
      end if;
    end loop;
  else
    foreach v_k in array array['xMin','xMax','yMin','yMax','xMinLabel','xMaxLabel','yMinLabel','yMaxLabel'] loop
      if p_config ? v_k and (jsonb_typeof(p_config->v_k) <> 'string' or char_length(p_config->>v_k) > 80) then
        raise exception '2D axis label must be a string up to 80 characters';
      end if;
    end loop;
  end if;
end; $$;
revoke all on function public._validate_question_config(text, jsonb) from public, anon, authenticated;

create or replace function public.create_class_session(p_room_code text, p_host_token text)
returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare v_code text := upper(btrim(coalesce(p_room_code, ''))); v_tok text := btrim(coalesce(p_host_token, '')); v_s public.sessions;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then raise exception 'Invalid room code format'; end if;
  if char_length(v_tok) not between 16 and 256 then raise exception 'Host token must be 16 to 256 characters'; end if;
  insert into public.sessions (room_code, status) values (v_code, 'LOBBY') returning * into v_s;
  insert into public.session_secrets (session_id, host_token_hash) values (v_s.id, encode(digest(v_tok, 'sha256'), 'hex'));
  return v_s;
end; $$;

create or replace function public.verify_host_session(p_room_code text, p_host_token text)
returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare v_code text := upper(btrim(coalesce(p_room_code, ''))); v_tok text := btrim(coalesce(p_host_token, '')); v_s public.sessions;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' or char_length(v_tok) not between 16 and 256 then
    raise exception 'Invalid instructor PIN or room code';
  end if;
  select s.* into v_s from public.sessions s join public.session_secrets ss on ss.session_id = s.id
  where s.room_code = v_code and ss.host_token_hash = encode(digest(v_tok, 'sha256'), 'hex');
  if not found then raise exception 'Invalid instructor PIN or room code'; end if;
  return v_s;
end; $$;

create or replace function public.set_session_state(p_session_id uuid, p_host_token text, p_status text, p_current_question_id uuid default null)
returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare v_s public.sessions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  if p_status not in ('LOBBY', 'VOTING', 'REVEAL') then raise exception 'Invalid session status'; end if;
  if p_current_question_id is not null and not exists (
    select 1 from public.questions q where q.id = p_current_question_id and q.session_id = p_session_id
  ) then raise exception 'Question does not belong to session'; end if;
  update public.sessions set status = p_status, current_question_id = p_current_question_id where id = p_session_id returning * into v_s;
  return v_s;
end; $$;

create or replace function public.save_question(p_session_id uuid, p_host_token text, p_mode text, p_prompt text, p_config jsonb, p_launch_now boolean default false)
returns public.questions language plpgsql security definer set search_path = public, extensions as $$
declare v_prompt text := btrim(coalesce(p_prompt, '')); v_order integer; v_q public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  if char_length(v_prompt) not between 1 and 500 then raise exception 'Question prompt must be 1 to 500 characters'; end if;
  perform public._validate_question_config(p_mode, p_config);
  select coalesce(max(order_index) + 1, 0) into v_order from public.questions where session_id = p_session_id;
  if v_order > 1000 then raise exception 'Question limit exceeded'; end if;
  insert into public.questions (session_id, mode, prompt, config, order_index)
  values (p_session_id, p_mode, v_prompt, p_config, v_order) returning * into v_q;
  if coalesce(p_launch_now, false) then
    update public.sessions set status = 'VOTING', current_question_id = v_q.id where id = p_session_id;
  end if;
  return v_q;
end; $$;

create or replace function public.import_questions_bulk(p_session_id uuid, p_host_token text, p_items jsonb)
returns setof public.questions language plpgsql security definer set search_path = public, extensions as $$
declare v_item jsonb; v_mode text; v_prompt text; v_cfg jsonb; v_order integer; v_q public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'Import batch must contain 1 to 200 items';
  end if;
  select coalesce(max(order_index) + 1, 0) into v_order from public.questions where session_id = p_session_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then raise exception 'Each import item must be a JSON object'; end if;
    v_mode := coalesce(v_item->>'mode', ''); v_prompt := btrim(coalesce(v_item->>'prompt', '')); v_cfg := v_item->'config';
    if char_length(v_prompt) not between 1 and 500 then raise exception 'Import prompt must be 1 to 500 characters'; end if;
    perform public._validate_question_config(v_mode, v_cfg);
    if v_order > 1000 then raise exception 'Question limit exceeded'; end if;
    insert into public.questions (session_id, mode, prompt, config, order_index)
    values (p_session_id, v_mode, v_prompt, v_cfg, v_order) returning * into v_q;
    v_order := v_order + 1;
    return next v_q;
  end loop;
end; $$;

create or replace function public.kick_participant(p_session_id uuid, p_host_token text, p_participant_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  update public.participants set kicked = true where id = p_participant_id and session_id = p_session_id;
end; $$;

create or replace function public.get_my_participant(p_room_code text, p_client_token text)
returns setof public.participants language plpgsql security definer set search_path = public, extensions as $$
declare v_code text := upper(btrim(coalesce(p_room_code, ''))); v_tok text := btrim(coalesce(p_client_token, '')); v_hash text;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then raise exception 'Invalid room code'; end if;
  if char_length(v_tok) not between 16 and 128 then raise exception 'Invalid client token'; end if;
  v_hash := encode(digest(v_tok, 'sha256'), 'hex');
  return query select p.* from public.sessions s
    join public.participant_secrets ps on ps.session_id = s.id
    join public.participants p on p.id = ps.participant_id
    where s.room_code = v_code and ps.client_token_hash = v_hash limit 1;
end; $$;

create or replace function public.join_session(p_room_code text, p_client_token text, p_name text, p_avatar text)
returns public.participants language plpgsql security definer set search_path = public, extensions as $$
declare
  v_code text := upper(btrim(coalesce(p_room_code, ''))); v_tok text := btrim(coalesce(p_client_token, ''));
  v_name text := left(btrim(coalesce(p_name, '')), 18); v_av text := btrim(coalesce(p_avatar, ''));
  v_sid uuid; v_hash text; v_participant public.participants;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then raise exception 'Invalid room code'; end if;
  if char_length(v_tok) not between 16 and 128 then raise exception 'Invalid client token'; end if;
  if char_length(v_name) not between 1 and 18 then raise exception 'Display name must be 1 to 18 characters'; end if;
  if char_length(v_av) not between 1 and 16 then raise exception 'Avatar must be 1 to 16 characters'; end if;
  select id into v_sid from public.sessions where room_code = v_code;
  if not found then raise exception 'Class room not found'; end if;
  v_hash := encode(digest(v_tok, 'sha256'), 'hex');
  select p.* into v_participant from public.participant_secrets ps
    join public.participants p on p.id = ps.participant_id
    where ps.session_id = v_sid and ps.client_token_hash = v_hash;
  if found then
    if v_participant.kicked then return v_participant; end if;
    update public.participants set name = v_name, avatar = v_av where id = v_participant.id returning * into v_participant;
    return v_participant;
  end if;
  insert into public.participants (session_id, name, avatar) values (v_sid, v_name, v_av) returning * into v_participant;
  insert into public.participant_secrets (participant_id, session_id, client_token_hash) values (v_participant.id, v_sid, v_hash);
  return v_participant;
end; $$;

create or replace function public.cast_vote(p_question_id uuid, p_participant_id uuid, p_client_token text, p_payload jsonb)
returns public.votes language plpgsql security definer set search_path = public, extensions as $$
declare
  v_tok text := btrim(coalesce(p_client_token, '')); v_p public.participants; v_q public.questions; v_s public.sessions;
  v_x integer; v_y integer; v_idx integer; v_label text; v_payload jsonb; v_vote public.votes;
begin
  if char_length(v_tok) not between 16 and 128 then raise exception 'Invalid client token'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'Vote payload must be a JSON object'; end if;
  select * into v_q from public.questions where id = p_question_id;
  if not found then raise exception 'Question not found'; end if;
  select p.* into v_p from public.participants p join public.participant_secrets ps on ps.participant_id = p.id
  where p.id = p_participant_id and ps.session_id = v_q.session_id
    and ps.client_token_hash = encode(digest(v_tok, 'sha256'), 'hex');
  if not found then raise exception 'Participant not found'; end if;
  if v_p.kicked then raise exception 'Participant was removed from session'; end if;
  select * into v_s from public.sessions where id = v_q.session_id;
  if v_s.id <> v_p.session_id or v_s.status <> 'VOTING' or v_s.current_question_id <> p_question_id then
    raise exception 'Voting is not currently open for this question';
  end if;
  if v_q.mode = '2d' then
    if jsonb_typeof(p_payload->'x') <> 'number' or jsonb_typeof(p_payload->'y') <> 'number' then raise exception 'Invalid 2D vote coordinates'; end if;
    if (p_payload->>'x')::numeric <> floor((p_payload->>'x')::numeric) or (p_payload->>'y')::numeric <> floor((p_payload->>'y')::numeric) then
      raise exception '2D coordinates must be integers';
    end if;
    v_x := (p_payload->>'x')::integer; v_y := (p_payload->>'y')::integer;
    if v_x not between -100 and 100 or v_y not between -100 and 100 then raise exception '2D coordinates must be between -100 and 100'; end if;
    v_payload := jsonb_build_object('x', v_x, 'y', v_y);
  elsif v_q.mode = 'mcq' then
    if jsonb_typeof(v_q.config->'options') <> 'array' then raise exception 'Question MCQ options must be an array'; end if;
    if jsonb_typeof(p_payload->'choiceIndex') <> 'number' then raise exception 'Invalid MCQ vote payload'; end if;
    if (p_payload->>'choiceIndex')::numeric <> floor((p_payload->>'choiceIndex')::numeric) then raise exception 'MCQ choiceIndex must be an integer'; end if;
    v_idx := (p_payload->>'choiceIndex')::integer;
    if v_idx < 0 or v_idx >= jsonb_array_length(v_q.config->'options') then raise exception 'MCQ choiceIndex out of bounds'; end if;
    v_label := v_q.config->'options'->>v_idx;
    v_payload := jsonb_build_object('choiceIndex', v_idx, 'choiceLabel', v_label);
  else raise exception 'Unsupported question mode'; end if;
  insert into public.votes (question_id, participant_id, payload, updated_at) values (p_question_id, p_participant_id, v_payload, now())
  on conflict (question_id, participant_id) do update set payload = excluded.payload, updated_at = now() returning * into v_vote;
  return v_vote;
end; $$;

revoke all on function public.create_class_session(text, text) from public;
revoke all on function public.verify_host_session(text, text) from public;
revoke all on function public.set_session_state(uuid, text, text, uuid) from public;
revoke all on function public.save_question(uuid, text, text, text, jsonb, boolean) from public;
revoke all on function public.import_questions_bulk(uuid, text, jsonb) from public;
revoke all on function public.kick_participant(uuid, text, uuid) from public;
revoke all on function public.get_my_participant(text, text) from public;
revoke all on function public.join_session(text, text, text, text) from public;
revoke all on function public.cast_vote(uuid, uuid, text, jsonb) from public;
grant execute on function public.create_class_session(text, text) to anon, authenticated;
grant execute on function public.verify_host_session(text, text) to anon, authenticated;
grant execute on function public.set_session_state(uuid, text, text, uuid) to anon, authenticated;
grant execute on function public.save_question(uuid, text, text, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.import_questions_bulk(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.kick_participant(uuid, text, uuid) to anon, authenticated;
grant execute on function public.get_my_participant(text, text) to anon, authenticated;
grant execute on function public.join_session(text, text, text, text) to anon, authenticated;
grant execute on function public.cast_vote(uuid, uuid, text, jsonb) to anon, authenticated;
