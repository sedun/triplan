-- Triplan schema (idempotent). 실행: npm run db:migrate
create table if not exists trips (
  id uuid primary key default gen_random_uuid(),
  share_token text not null unique,
  owner_key_hash text not null,
  title text not null,
  theme text not null,
  plan jsonb not null,
  checklist_meta jsonb,
  enrich_status text not null default 'idle',
  enrich_error text,
  enrich_started_at timestamptz,
  checklist_status text not null default 'idle',
  checklist_error text,
  checklist_started_at timestamptz,
  rev bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists travelers (
  id uuid primary key,
  trip_id uuid not null references trips(id) on delete cascade,
  name text not null,
  age_group text not null,
  note text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists travelers_trip_idx on travelers(trip_id);

create table if not exists checklist_items (
  id uuid primary key,
  trip_id uuid not null references trips(id) on delete cascade,
  traveler_id uuid references travelers(id) on delete cascade,
  category text not null,
  label text not null,
  reason text,
  priority text not null default 'recommended',
  source text not null default 'ai',
  checked boolean not null default false,
  checked_at timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists checklist_trip_idx on checklist_items(trip_id);

create table if not exists memos (
  id uuid primary key,
  trip_id uuid not null references trips(id) on delete cascade,
  day_number int not null,
  after_item_id text,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists memos_trip_idx on memos(trip_id);

-- v2: 여행별로 사용할 AI (anthropic | gemini)
alter table trips add column if not exists ai_provider text;

-- v3: AI 일정 생성 작업 상태
alter table trips add column if not exists plan_status text not null default 'idle';
alter table trips add column if not exists plan_error text;
alter table trips add column if not exists plan_started_at timestamptz;

-- v3: 예약 연계(여행사·액티비티) 클릭 기록 — 제휴 정산·추천 품질 개선용
create table if not exists partner_clicks (
  id bigserial primary key,
  trip_id uuid references trips(id) on delete set null,
  partner_id text not null,
  kind text not null,
  query text not null,
  created_at timestamptz not null default now()
);
create index if not exists partner_clicks_partner_idx on partner_clicks(partner_id, created_at);
