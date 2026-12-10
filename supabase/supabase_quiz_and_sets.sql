-- ClassPulse Quiz Grading, Answer Isolation, Instructor Owner PIN, and Question Sets
create table if not exists public.question_answers (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct_index integer not null check (correct_index between 0 and 25)
);
alter table public.question_answers enable row level security;

alter table public.session_secrets add column if not exists owner_pin_hash text;

create table if not exists public.question_sets (
  id uuid primary key default gen_random_uuid(),
  owner_pin_hash text not null check (owner_pin_hash ~ '^[0-9a-f]{64}$'),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 200),
  updated_at timestamptz not null default now(),
  unique (owner_pin_hash, title)
);
alter table public.question_sets enable row level security;

create or replace function public._assert_owner_hash(p_owner_hash text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text := btrim(coalesce(p_owner_hash, ''));
begin
  if v_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid instructor owner PIN hash'; end if;
  return v_hash;
end; $$;
revoke all on function public._assert_owner_hash(text) from public, anon, authenticated;

create or replace function public.save_graded_question(
  p_session_id uuid, p_host_token text, p_mode text, p_prompt text,
  p_config jsonb, p_correct_index integer default null, p_launch_now boolean default false
) returns public.questions language plpgsql security definer set search_path = public, extensions as $$
declare
  v_prompt text := btrim(coalesce(p_prompt, ''));
  v_cfg jsonb; v_order integer; v_q public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  if char_length(v_prompt) not between 1 and 500 then raise exception 'Question prompt must be 1 to 500 characters'; end if;
  perform public._validate_question_config(p_mode, p_config);
  v_cfg := p_config - 'correctIndex' - 'correct_index';
  if p_mode = '2d' then
    if p_correct_index is not null then raise exception '2D questions cannot have a correct answer'; end if;
    v_cfg := v_cfg - 'isGraded';
  elsif p_correct_index is not null then
    if p_correct_index < 0 or p_correct_index >= jsonb_array_length(v_cfg->'options') then
      raise exception 'Correct option index out of bounds';
    end if;
    v_cfg := v_cfg || jsonb_build_object('isGraded', true);
  else
    v_cfg := v_cfg - 'isGraded';
  end if;
  select coalesce(max(order_index) + 1, 0) into v_order from public.questions where session_id = p_session_id;
  if v_order > 1000 then raise exception 'Question limit exceeded'; end if;
  insert into public.questions (session_id, mode, prompt, config, order_index)
  values (p_session_id, p_mode, v_prompt, v_cfg, v_order) returning * into v_q;
  if p_correct_index is not null then
    insert into public.question_answers (question_id, correct_index) values (v_q.id, p_correct_index)
    on conflict (question_id) do update set correct_index = excluded.correct_index;
  end if;
  if coalesce(p_launch_now, false) then
    update public.sessions set status = 'VOTING', current_question_id = v_q.id where id = p_session_id;
  end if;
  return v_q;
end; $$;

create or replace function public.import_graded_questions_bulk(
  p_session_id uuid, p_host_token text, p_items jsonb
) returns setof public.questions language plpgsql security definer set search_path = public, extensions as $$
declare
  v_item jsonb; v_mode text; v_prompt text; v_cfg jsonb;
  v_idx integer; v_order integer; v_q public.questions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'Import batch must contain 1 to 200 items';
  end if;
  select coalesce(max(order_index) + 1, 0) into v_order from public.questions where session_id = p_session_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then raise exception 'Each import item must be a JSON object'; end if;
    v_mode := coalesce(v_item->>'mode', '');
    v_prompt := btrim(coalesce(v_item->>'prompt', ''));
    v_cfg := v_item->'config';
    if char_length(v_prompt) not between 1 and 500 then raise exception 'Import prompt must be 1 to 500 characters'; end if;
    perform public._validate_question_config(v_mode, v_cfg);
    v_cfg := v_cfg - 'correctIndex' - 'correct_index';
    v_idx := null;
    if v_item ? 'correctIndex' and jsonb_typeof(v_item->'correctIndex') <> 'null' then
      if v_mode <> 'mcq' then raise exception '2D questions cannot have a correct answer'; end if;
      if jsonb_typeof(v_item->'correctIndex') <> 'number'
         or (v_item->>'correctIndex')::numeric <> floor((v_item->>'correctIndex')::numeric) then
        raise exception 'correctIndex must be an integer';
      end if;
      v_idx := (v_item->>'correctIndex')::integer;
      if v_idx < 0 or v_idx >= jsonb_array_length(v_cfg->'options') then
        raise exception 'correctIndex out of bounds';
      end if;
      v_cfg := v_cfg || jsonb_build_object('isGraded', true);
    else
      v_cfg := v_cfg - 'isGraded';
    end if;
    if v_order > 1000 then raise exception 'Question limit exceeded'; end if;
    insert into public.questions (session_id, mode, prompt, config, order_index)
    values (p_session_id, v_mode, v_prompt, v_cfg, v_order) returning * into v_q;
    if v_idx is not null then
      insert into public.question_answers (question_id, correct_index) values (v_q.id, v_idx)
      on conflict (question_id) do update set correct_index = excluded.correct_index;
    end if;
    v_order := v_order + 1;
    return next v_q;
  end loop;
end; $$;

create or replace function public.get_revealed_correct_index(p_question_id uuid)
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare v_idx integer;
begin
  select qa.correct_index into v_idx
  from public.questions q
  join public.sessions s on s.id = q.session_id
  join public.question_answers qa on qa.question_id = q.id
  where q.id = p_question_id and s.status = 'REVEAL' and s.current_question_id = p_question_id;
  return v_idx;
end; $$;

create or replace function public.get_host_correct_answers(p_session_id uuid, p_host_token text)
returns table(question_id uuid, correct_index integer)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  return query select qa.question_id, qa.correct_index
    from public.question_answers qa
    join public.questions q on q.id = qa.question_id
    where q.session_id = p_session_id
    order by q.order_index asc, q.created_at asc;
end; $$;

create or replace function public.attach_session_owner(p_session_id uuid, p_host_token text, p_owner_hash text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  v_hash := public._assert_owner_hash(p_owner_hash);
  update public.session_secrets set owner_pin_hash = v_hash where session_id = p_session_id;
end; $$;

create or replace function public.list_owner_sessions(p_owner_hash text)
returns table(room_code text, status text, question_count bigint, participant_count bigint, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text := public._assert_owner_hash(p_owner_hash);
begin
  return query select s.room_code, s.status,
    (select count(*) from public.questions q where q.session_id = s.id),
    (select count(*) from public.participants p where p.session_id = s.id and not p.kicked),
    s.created_at
  from public.sessions s
  join public.session_secrets ss on ss.session_id = s.id
  where ss.owner_pin_hash = v_hash
  order by s.created_at desc limit 25;
end; $$;

create or replace function public.save_session_question_set(
  p_session_id uuid, p_host_token text, p_owner_hash text, p_title text
) returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text; v_title text := btrim(coalesce(p_title, ''));
  v_items jsonb; v_cnt integer; v_id uuid;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  v_hash := public._assert_owner_hash(p_owner_hash);
  if char_length(v_title) not between 1 and 80 then raise exception 'Question set title must be 1 to 80 characters'; end if;
  select count(*), coalesce(jsonb_agg(
    case when qa.correct_index is not null then
      jsonb_build_object('mode', q.mode, 'prompt', q.prompt, 'config', q.config - 'correctIndex' - 'correct_index', 'correctIndex', qa.correct_index)
    else
      jsonb_build_object('mode', q.mode, 'prompt', q.prompt, 'config', q.config - 'correctIndex' - 'correct_index')
    end order by q.order_index asc, q.created_at asc
  ), '[]'::jsonb) into v_cnt, v_items
  from public.questions q left join public.question_answers qa on qa.question_id = q.id
  where q.session_id = p_session_id;
  if v_cnt not between 1 and 200 then raise exception 'Question set must contain 1 to 200 questions'; end if;
  insert into public.question_sets (owner_pin_hash, title, items, updated_at)
  values (v_hash, v_title, v_items, now())
  on conflict (owner_pin_hash, title) do update set items = excluded.items, updated_at = now()
  returning id into v_id;
  return v_id;
end; $$;

create or replace function public.list_question_sets(p_owner_hash text)
returns table(id uuid, title text, question_count integer, updated_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text := public._assert_owner_hash(p_owner_hash);
begin
  return query select qs.id, qs.title, jsonb_array_length(qs.items), qs.updated_at
    from public.question_sets qs where qs.owner_pin_hash = v_hash order by qs.updated_at desc;
end; $$;

create or replace function public.load_question_set_into_session(
  p_session_id uuid, p_host_token text, p_owner_hash text, p_set_id uuid
) returns setof public.questions language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text; v_items jsonb;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  v_hash := public._assert_owner_hash(p_owner_hash);
  select qs.items into v_items from public.question_sets qs where qs.id = p_set_id and qs.owner_pin_hash = v_hash;
  if not found then raise exception 'Question set not found'; end if;
  return query select * from public.import_graded_questions_bulk(p_session_id, p_host_token, v_items);
end; $$;

create or replace function public.delete_question_set(p_owner_hash text, p_set_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text := public._assert_owner_hash(p_owner_hash);
begin
  delete from public.question_sets where id = p_set_id and owner_pin_hash = v_hash;
end; $$;

create or replace function public.reset_session_quiz(p_session_id uuid, p_host_token text)
returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare v_s public.sessions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  delete from public.votes v using public.questions q where v.question_id = q.id and q.session_id = p_session_id;
  update public.sessions set status = 'LOBBY', current_question_id = null where id = p_session_id returning * into v_s;
  return v_s;
end; $$;

revoke all on function public.save_graded_question(uuid, text, text, text, jsonb, integer, boolean) from public;
revoke all on function public.import_graded_questions_bulk(uuid, text, jsonb) from public;
revoke all on function public.get_revealed_correct_index(uuid) from public;
revoke all on function public.get_host_correct_answers(uuid, text) from public;
revoke all on function public.attach_session_owner(uuid, text, text) from public;
revoke all on function public.list_owner_sessions(text) from public;
revoke all on function public.save_session_question_set(uuid, text, text, text) from public;
revoke all on function public.list_question_sets(text) from public;
revoke all on function public.load_question_set_into_session(uuid, text, text, uuid) from public;
revoke all on function public.delete_question_set(text, uuid) from public;
revoke all on function public.reset_session_quiz(uuid, text) from public;
grant execute on function public.save_graded_question(uuid, text, text, text, jsonb, integer, boolean) to anon, authenticated;
grant execute on function public.import_graded_questions_bulk(uuid, text, jsonb) to anon, authenticated;
grant execute on function public.get_revealed_correct_index(uuid) to anon, authenticated;
grant execute on function public.get_host_correct_answers(uuid, text) to anon, authenticated;
grant execute on function public.attach_session_owner(uuid, text, text) to anon, authenticated;
grant execute on function public.list_owner_sessions(text) to anon, authenticated;
grant execute on function public.save_session_question_set(uuid, text, text, text) to anon, authenticated;
grant execute on function public.list_question_sets(text) to anon, authenticated;
grant execute on function public.load_question_set_into_session(uuid, text, text, uuid) to anon, authenticated;
grant execute on function public.delete_question_set(text, uuid) to anon, authenticated;
grant execute on function public.reset_session_quiz(uuid, text) to anon, authenticated;
