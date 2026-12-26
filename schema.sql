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
