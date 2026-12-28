-- Таблица отслеживаемых сообществ VK
create table if not exists public.groups (
  id text primary key,
  name text default '',
  members int default 0,
  chart int default 0,
  chart_stage text default '',
  updated_at bigint default 0
);

-- Таблица шопсов (посты и клипы с товарами Ozon и VK Shops)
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
  stock_updated_at bigint default 0,
  kind text default 'post',
  source text default 'ozon',
  category text default 'Другое',
  frames int default 1,
  media jsonb default '[]'::jsonb,
  full_text text default '',
  err real default 0,
  reaction text default 'слабая',
  power int default 0,
  deleted boolean default false,
  vk_deleted_at bigint
);

-- Миграция для уже существующей таблицы shops
alter table public.shops add column if not exists kind text default 'post';
alter table public.shops add column if not exists source text default 'ozon';
alter table public.shops add column if not exists category text default 'Другое';
alter table public.shops add column if not exists frames int default 1;
alter table public.shops add column if not exists media jsonb default '[]'::jsonb;
alter table public.shops add column if not exists full_text text default '';
alter table public.shops add column if not exists err real default 0;
alter table public.shops add column if not exists reaction text default 'слабая';
alter table public.shops add column if not exists power int default 0;
alter table public.shops add column if not exists deleted boolean default false;
alter table public.shops add column if not exists vk_deleted_at bigint;

create index if not exists idx_shops_pot on public.shops (pot desc);
create index if not exists idx_shops_sn on public.shops (sn desc);
create index if not exists idx_shops_date on public.shops (date desc);
create index if not exists idx_shops_age on public.shops (age_h asc);
create index if not exists idx_shops_sku on public.shops (sku);
create index if not exists idx_shops_stock on public.shops (stock);
create index if not exists idx_shops_price on public.shops (price);
create index if not exists idx_shops_kind on public.shops (kind);
create index if not exists idx_shops_source on public.shops (source);
create index if not exists idx_shops_category on public.shops (category);
create index if not exists idx_shops_deleted on public.shops (deleted);
create index if not exists idx_shops_power on public.shops (power desc);

-- Почасовые снимки просмотров и реакций для графиков (как в SEOGANT)
create table if not exists public.shop_snapshots (
  id bigserial primary key,
  shop_url text not null,
  ts bigint not null,
  views int default 0,
  likes int default 0,
  comments int default 0,
  reposts int default 0,
  unique (shop_url, ts)
);

create index if not exists idx_snapshots_url_ts on public.shop_snapshots (shop_url, ts asc);

-- Избранное пользователя (шопсы и товары)
create table if not exists public.favorites (
  id bigserial primary key,
  uid text not null default 'default',
  kind text not null,
  item_key text not null,
  created_at timestamptz not null default now(),
  unique (uid, kind, item_key)
);

create index if not exists idx_favorites_uid_kind on public.favorites (uid, kind);

-- API-ключи для внешнего софта
create table if not exists public.api_keys (
  id bigserial primary key,
  name text not null default '',
  api_key text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
