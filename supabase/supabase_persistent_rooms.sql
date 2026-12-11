-- ClassPulse Persistent Named Class Rooms, Replace-on-Load Sets, and Clear Queue RPCs
alter table public.sessions
  add column if not exists title text not null default '' check (char_length(title) <= 80);

drop function if exists public.create_class_session(text, text);
drop function if exists public.create_class_session(text, text, text);
create or replace function public.create_class_session(
  p_room_code text, p_host_token text, p_title text default ''
) returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare
  v_code text := upper(btrim(coalesce(p_room_code, '')));
  v_tok text := btrim(coalesce(p_host_token, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_s public.sessions;
begin
  if v_code !~ '^[A-Z2-9]{4,8}$' then raise exception 'Invalid room code format'; end if;
  if char_length(v_tok) not between 16 and 256 then raise exception 'Host token must be 16 to 256 characters'; end if;
  if char_length(v_title) > 80 then raise exception 'Class title must be up to 80 characters'; end if;
  insert into public.sessions (room_code, status, title) values (v_code, 'LOBBY', v_title) returning * into v_s;
  insert into public.session_secrets (session_id, host_token_hash) values (v_s.id, encode(digest(v_tok, 'sha256'), 'hex'));
  return v_s;
end; $$;

drop function if exists public.list_owner_sessions(text);
create or replace function public.list_owner_sessions(p_owner_hash text)
returns table(room_code text, title text, status text, question_count bigint, participant_count bigint, created_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text := public._assert_owner_hash(p_owner_hash);
begin
  return query select s.room_code, s.title, s.status,
    (select count(*) from public.questions q where q.session_id = s.id),
    (select count(*) from public.participants p where p.session_id = s.id and not p.kicked),
    s.created_at
  from public.sessions s
  join public.session_secrets ss on ss.session_id = s.id
  where ss.owner_pin_hash = v_hash
  order by s.created_at desc limit 50;
end; $$;

drop function if exists public.load_question_set_into_session(uuid, text, text, uuid);
drop function if exists public.load_question_set_into_session(uuid, text, text, uuid, boolean);
create or replace function public.load_question_set_into_session(
  p_session_id uuid, p_host_token text, p_owner_hash text, p_set_id uuid, p_replace boolean default true
) returns setof public.questions language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text; v_items jsonb;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  v_hash := public._assert_owner_hash(p_owner_hash);
  select qs.items into v_items from public.question_sets qs where qs.id = p_set_id and qs.owner_pin_hash = v_hash;
  if not found then raise exception 'Question set not found'; end if;
  if coalesce(p_replace, true) then
    update public.sessions set status = 'LOBBY', current_question_id = null where id = p_session_id;
    delete from public.questions where session_id = p_session_id;
  end if;
  return query select * from public.import_graded_questions_bulk(p_session_id, p_host_token, v_items);
end; $$;

create or replace function public.clear_session_questions(p_session_id uuid, p_host_token text)
returns public.sessions language plpgsql security definer set search_path = public, extensions as $$
declare v_s public.sessions;
begin
  perform public._assert_host_token(p_session_id, p_host_token);
  update public.sessions set status = 'LOBBY', current_question_id = null where id = p_session_id returning * into v_s;
  delete from public.questions where session_id = p_session_id;
  return v_s;
end; $$;

revoke all on function public.create_class_session(text, text, text) from public;
revoke all on function public.list_owner_sessions(text) from public;
revoke all on function public.load_question_set_into_session(uuid, text, text, uuid, boolean) from public;
revoke all on function public.clear_session_questions(uuid, text) from public;
grant execute on function public.create_class_session(text, text, text) to anon, authenticated;
grant execute on function public.list_owner_sessions(text) to anon, authenticated;
grant execute on function public.load_question_set_into_session(uuid, text, text, uuid, boolean) to anon, authenticated;
grant execute on function public.clear_session_questions(uuid, text) to anon, authenticated;
