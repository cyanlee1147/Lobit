-- 兔寶即時檢查：每次檢查的時間與張數限制。在 Supabase SQL Editor 執行一次（重複執行也安全）。
-- 只存裝置識別碼的雜湊、時間與張數，不存照片或 AI 回覆。
create table if not exists public.bot_live_sessions (
  id uuid primary key default gen_random_uuid(),
  device_hash text not null,
  created_at timestamptz not null default now(),
  last_frame_at timestamptz not null default now(),
  frames integer not null default 1,
  summaries integer not null default 0
);
create index if not exists bot_live_sessions_created on public.bot_live_sessions (created_at);
alter table public.bot_live_sessions enable row level security;
revoke all on public.bot_live_sessions from anon, authenticated;
grant select, insert, update, delete on public.bot_live_sessions to service_role;

-- 第一張看到兔寶時開始一次檢查；順便清掉超過一天的紀錄
create or replace function public.bot_live_open(p_device_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  delete from public.bot_live_sessions where created_at < now() - interval '1 day';
  insert into public.bot_live_sessions (device_hash) values (p_device_hash) returning id into v_id;
  return jsonb_build_object('ok', true, 'session_id', v_id);
end $$;

-- 每張畫面或總結送出前先取得許可。條件都在同一個 update 內檢查，同時送出也不會超量。
create or replace function public.bot_live_take(p_device_hash text, p_session_id uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_kind = 'summary' then
    update public.bot_live_sessions set summaries = summaries + 1
      where id = p_session_id and device_hash = p_device_hash
        and summaries < 2 and created_at > now() - interval '5 minutes'
      returning id into v_id;
  elsif p_kind = 'frame' then
    -- 全站每小時最多 600 張，避免 API 用量失控
    if (select coalesce(sum(frames), 0) from public.bot_live_sessions where created_at > now() - interval '1 hour') >= 600 then
      return jsonb_build_object('ok', false, 'reason', 'busy');
    end if;
    update public.bot_live_sessions set frames = frames + 1, last_frame_at = now()
      where id = p_session_id and device_hash = p_device_hash
        and frames < 14 and created_at > now() - interval '90 seconds'
        and last_frame_at < now() - interval '3 seconds'
      returning id into v_id;
  end if;
  return jsonb_build_object('ok', v_id is not null, 'reason', case when v_id is null then 'limit' end);
end $$;

revoke all on function public.bot_live_open(text) from public, anon, authenticated;
revoke all on function public.bot_live_take(text, uuid, text) from public, anon, authenticated;
grant execute on function public.bot_live_open(text) to service_role;
grant execute on function public.bot_live_take(text, uuid, text) to service_role;
