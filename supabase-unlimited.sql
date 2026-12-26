-- 不限 AI 次數的裝置名單。在 Supabase SQL Editor 執行；要加更多裝置就換代碼再執行一次。
-- 裝置代碼：用那台裝置開啟 https://cyanlee1147.github.io/Lobit/#device 後複製。
create table if not exists public.bot_unlimited_devices (
  device_hash text primary key check (device_hash ~ '^[0-9a-f]{64}$'),
  note text,
  created_at timestamptz not null default now()
);
alter table public.bot_unlimited_devices enable row level security;
revoke all on public.bot_unlimited_devices from anon, authenticated;
grant select on public.bot_unlimited_devices to service_role;

insert into public.bot_unlimited_devices (device_hash, note)
values ('把裝置代碼貼在這裡', '我的手機')
on conflict (device_hash) do nothing;

-- 移除時執行：delete from public.bot_unlimited_devices where note = '我的手機';
