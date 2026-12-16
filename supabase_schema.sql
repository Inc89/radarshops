-- Таблица отслеживаемых сообществ VK
create table if not exists public.groups (
  id text primary key,
  name text default '',
  members int default 0,
  chart int default 0,
  chart_stage text default '',
  updated_at bigint default 0
);

-- Таблица шопсов (постов с товарами Ozon)
create table if not exists public.shops (
  url text primary key,
  img text default '',
  pot int default 0,
  hot int default 0,
  sn int default 0,
  sd int default 0,
  boost real default 1,
  views int default 0,
  likes int default 0,
  comments int default 0,
  reposts int default 0,
  viral real default 0,
  age_h real default 0,
  date bigint default 0,
  title text default '',
  typ text default '',
  head text default '',
  price int default 0,
  old_price int default 0,
  rating real default 0,
  reviews int default 0,
  n_auth int default 1,
  akey text default '',
  sku text default '',
  grp text default '',
  members int default 0,
  chart int default 0,
  chart_stage text default '',
  measures int default 1,
  last_ts bigint default 0,
  stock integer,
  stock_updated_at bigint default 0
);

create index if not exists idx_shops_pot on public.shops (pot desc);
create index if not exists idx_shops_sn on public.shops (sn desc);
create index if not exists idx_shops_date on public.shops (date desc);
create index if not exists idx_shops_age on public.shops (age_h asc);
create index if not exists idx_shops_sku on public.shops (sku);
create index if not exists idx_shops_stock on public.shops (stock);
create index if not exists idx_shops_price on public.shops (price);

-- API-ключи для внешнего софта
create table if not exists public.api_keys (id bigserial primary key, name text not null default '', api_key text not null unique, created_at timestamptz not null default now(), last_used_at timestamptz);
-- RLS нужно включить без публичных политик (доступ только через service key):
-- alter table public.api_keys enable row level security;
