create table profiles(id uuid primary key references auth.users on delete cascade, name text, cycle_day int default 1);
create table categories(id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade, name text not null, unique(user_id,name));
create table transactions(id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade, type text not null check (type in ('expense','income')), amount numeric(12,2) not null, category text not null, mode text default 'Cash', note text, date date default current_date, created_at timestamptz default now());
create table budgets(id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade, category text not null, amount numeric(12,2) not null, unique(user_id,category));
create table udhar(id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade, person text not null, amount numeric(12,2) not null, direction text not null check (direction in ('gave','took')), note text, settled boolean default false, created_at timestamptz default now());
create table recurring(id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade, title text not null, amount numeric(12,2) not null, type text default 'expense', category text default 'Bills', mode text default 'Bank', day int default 1, active boolean default true);
create table telegram_links(user_id uuid primary key references auth.users on delete cascade, code text, chat_id bigint unique);

alter table profiles enable row level security;
create policy own on profiles for all using (auth.uid()=id) with check (auth.uid()=id);
do $$ declare t text; begin
 foreach t in array array['categories','transactions','budgets','udhar','recurring','telegram_links'] loop
  execute format('alter table %I enable row level security', t);
  execute format('create policy own on %I for all using (auth.uid()=user_id) with check (auth.uid()=user_id)', t);
 end loop; end $$;

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1))) on conflict do nothing; return new; end $$;
create trigger on_signup after insert on auth.users for each row execute function handle_new_user();

alter publication supabase_realtime add table transactions;


-- Daily Telegram reminders (9 AM, 2 PM, 9 PM IST)
create table if not exists notification_settings(
  user_id uuid primary key references auth.users on delete cascade,
  enabled boolean not null default true,
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists notification_log(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  slot text not null check (slot in ('morning','afternoon','evening')),
  reminder_date date not null,
  created_at timestamptz default now(),
  unique(user_id, slot, reminder_date)
);
alter table notification_settings enable row level security;
alter table notification_log enable row level security;
do $$ begin
  create policy own on notification_settings for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy own on notification_log for all using (auth.uid()=user_id) with check (auth.uid()=user_id);
exception when duplicate_object then null; end $$;


create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists notification_settings(
  user_id uuid primary key references auth.users on delete cascade,
  enabled boolean not null default true,
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists notification_log(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  slot text not null check (slot in ('morning','afternoon','evening')),
  reminder_date date not null,
  created_at timestamptz default now(),
  unique(user_id, slot, reminder_date)
);

create table if not exists reminder_jobs(
  id bigint generated always as identity primary key,
  user_id uuid not null unique references auth.users on delete cascade,
  last_transaction_id bigint references transactions(id) on delete set null,
  due_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending','sending','sent','skipped','failed')),
  attempts int not null default 0,
  sent_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists reminder_jobs_due_idx
  on reminder_jobs(status, due_at);

alter table notification_settings enable row level security;
alter table notification_log enable row level security;
alter table reminder_jobs enable row level security;

do $$ begin
  create policy own on notification_settings
  for all using (auth.uid()=user_id)
  with check (auth.uid()=user_id);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy own on notification_log
  for all using (auth.uid()=user_id)
  with check (auth.uid()=user_id);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy own on reminder_jobs
  for all using (auth.uid()=user_id)
  with check (auth.uid()=user_id);
exception when duplicate_object then null; end $$;

-- Every new entry (website or Telegram) resets the follow-up to 1 hour later.
-- If that falls between 11 PM and 7 AM IST, send it at 7 AM instead.
create or replace function schedule_entry_followup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  due timestamptz := now() + interval '1 hour';
  local_due timestamp := due at time zone 'Asia/Kolkata';
begin
  if extract(hour from local_due) >= 23 then
    due := ((date_trunc('day', local_due) + interval '1 day 7 hours')
            at time zone 'Asia/Kolkata');
  elsif extract(hour from local_due) < 7 then
    due := ((date_trunc('day', local_due) + interval '7 hours')
            at time zone 'Asia/Kolkata');
  end if;

  insert into reminder_jobs(user_id, last_transaction_id, due_at, status, attempts, sent_at)
  values (new.user_id, new.id, due, 'pending', 0, null)
  on conflict (user_id) do update set
    last_transaction_id = excluded.last_transaction_id,
    due_at = excluded.due_at,
    status = 'pending',
    attempts = 0,
    sent_at = null,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists transactions_entry_followup on transactions;
create trigger transactions_entry_followup
after insert on transactions
for each row execute function schedule_entry_followup();

-- Check every minute whether a 1-hour follow-up is due.
do $$ begin
  perform cron.unschedule('kharcho-entry-followups');
exception when others then null; end $$;

select cron.schedule(
  'kharcho-entry-followups',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://hmexpance1610-five.vercel.app/api/notify?mode=followups',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
