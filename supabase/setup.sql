-- ============================================================================
--  PeopleHub - Setup Database Supabase                            Versi skema 2
-- ----------------------------------------------------------------------------
--  CARA PAKAI
--   1. Buat project Supabase BARU khusus untuk PeopleHub.
--   2. Buka SQL Editor, tempel SELURUH isi file ini, klik Run.
--   3. Bila muncul kotak "Potential issue detected", klik "Run query".
--      Peringatan itu muncul karena file ini memperbarui aturan akses miliknya
--      sendiri. Tidak ada data yang dihapus.
--   4. Catat KODE SETUP yang tampil di hasil, lalu buka aplikasinya.
--
--  Aman dijalankan ulang kapan saja: tabel dan data yang sudah ada tetap utuh.
--  Cara memperbarui database dari versi lama juga sama: tempel seluruh isi file
--  ini, lalu klik Run.
-- ============================================================================


-- ----------------------------------------------------------------------------
--  0. PENGAMAN: jangan bercampur dengan aplikasi lain
-- ----------------------------------------------------------------------------
do $guard$
begin
  if to_regclass('app.meta') is null then
    if to_regclass('public.employees') is not null
       or to_regclass('public.attendance') is not null
       or to_regclass('public.payslips') is not null then
      raise exception 'Project Supabase ini sudah berisi tabel aplikasi lain. Buat project baru khusus PeopleHub, lalu jalankan file ini di sana.';
    end if;
    if exists (select 1 from auth.users) then
      raise exception 'Project Supabase ini sudah punya akun dari aplikasi lain. Buat project baru khusus PeopleHub, lalu jalankan file ini di sana.';
    end if;
  end if;
end
$guard$;


-- ----------------------------------------------------------------------------
--  1. SKEMA PRIVAT: fungsi bantu dan data yang tidak pernah terbuka ke internet
-- ----------------------------------------------------------------------------
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

create table if not exists app.meta (
  id              boolean primary key default true check (id),
  schema_version  integer not null,
  setup_code_hash text,
  installed_at    timestamptz not null default now()
);
alter table app.meta enable row level security;


-- ----------------------------------------------------------------------------
--  2. TABEL
-- ----------------------------------------------------------------------------

-- Pengaturan perusahaan (selalu satu baris) ----------------------------------
create table if not exists public.company_settings (
  id                       smallint primary key default 1 check (id = 1),
  company_name             text not null default 'PT Dynamic Design Indonesia' check (length(trim(company_name)) > 0),
  company_address          text not null default '',
  timezone                 text not null default 'Asia/Jakarta' check (timezone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  late_tolerance_minutes   smallint not null default 0 check (late_tolerance_minutes between 0 and 120),
  geofence_enabled         boolean not null default false,
  office_lat               double precision check (office_lat between -90 and 90),
  office_lng               double precision check (office_lng between -180 and 180),
  geofence_radius_m        integer not null default 150 check (geofence_radius_m between 30 and 5000),
  annual_leave_quota       smallint not null default 12 check (annual_leave_quota between 0 and 60),
  leave_min_service_months smallint not null default 12 check (leave_min_service_months between 0 and 60),
  manager_can_approve      boolean not null default true,
  auto_mark_absent         boolean not null default false,
  auto_mark_since          date,
  payroll_policy           jsonb not null default '{}'::jsonb check (jsonb_typeof(payroll_policy) = 'object'),
  updated_at               timestamptz not null default now(),
  constraint titik_kantor_terisi check (not geofence_enabled or (office_lat is not null and office_lng is not null))
);
comment on table public.company_settings is 'Pengaturan perusahaan: lokasi absen, cuti, dan kebijakan payroll. Jam kerja ada di work_schedules.';
-- Hari yang boleh dipinjam karyawan yang belum punya hak cuti. 0 berarti pinjam cuti ditutup.
alter table public.company_settings add column if not exists leave_advance_max smallint not null default 12 check (leave_advance_max between 0 and 60);

-- Jadwal kerja ----------------------------------------------------------------
--  Jadwal biasa  : end_date kosong. Berlaku sejak start_date sampai ada jadwal
--                  biasa yang lebih baru, jadi absensi lama tetap memakai jam lama.
--  Jadwal khusus : punya end_date, misalnya bulan puasa. Pada rentang tanggalnya
--                  jadwal ini menggantikan jadwal biasa.
create table if not exists public.work_schedules (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (length(trim(name)) between 1 and 60),
  start_date          date not null,
  end_date            date check (end_date >= start_date),
  water_breaks        time[] not null default '{}',
  water_break_minutes smallint not null default 15 check (water_break_minutes between 0 and 60),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint jadwal_khusus_tidak_bertabrakan exclude using gist (daterange(start_date, end_date, '[]') with &&) where (end_date is not null)
);
create unique index if not exists work_schedules_biasa_key on public.work_schedules (start_date) where end_date is null;

-- Satu baris per hari kerja (1 Senin sampai 7 Minggu). Hari tanpa baris berarti libur.
create table if not exists public.work_hours (
  schedule_id uuid not null references public.work_schedules (id) on delete cascade,
  weekday     smallint not null check (weekday between 1 and 7),
  work_start  time not null,
  lunch_start time,
  lunch_end   time,
  work_end    time not null,
  primary key (schedule_id, weekday),
  constraint jam_kerja_berurutan check (work_start < work_end),
  constraint istirahat_di_dalam_jam_kerja check (
    (lunch_start is null and lunch_end is null)
    or (lunch_start is not null and lunch_end is not null and work_start < lunch_start and lunch_start < lunch_end and lunch_end < work_end)
  )
);

-- Departemen -----------------------------------------------------------------
create table if not exists public.departments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
create unique index if not exists departments_name_key on public.departments (lower(name));

-- Karyawan: data kerja -------------------------------------------------------
create table if not exists public.employees (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid unique references auth.users (id) on delete set null,
  employee_no       text not null check (length(trim(employee_no)) > 0),
  full_name         text not null check (length(trim(full_name)) > 0),
  email             text check (email = lower(email) and email like '%_@_%._%'),
  phone             text not null default '',
  role              text not null default 'employee' check (role in ('admin', 'manager', 'employee')),
  department_id     uuid references public.departments (id) on delete set null,
  position          text not null default '',
  employment_type   text not null default 'tetap' check (employment_type in ('tetap', 'kontrak', 'magang', 'harian')),
  join_date         date not null default current_date,
  contract_end_date date,
  status            text not null default 'active' check (status in ('active', 'inactive')),
  resign_date       date,
  leave_quota       smallint not null default 12 check (leave_quota between 0 and 60),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists employees_no_key on public.employees (lower(employee_no));
create unique index if not exists employees_email_key on public.employees (email) where email is not null;
create index if not exists employees_department_idx on public.employees (department_id);
comment on table public.employees is 'Data kerja karyawan. Data pribadi ada di employee_details, gaji ada di employee_salaries.';

-- Karyawan: data pribadi (hanya HR dan karyawan yang bersangkutan) -----------
create table if not exists public.employee_details (
  employee_id          uuid primary key references public.employees (id) on delete cascade,
  gender               text check (gender in ('L', 'P')),
  birth_place          text not null default '',
  birth_date           date,
  address              text not null default '',
  nik                  text not null default '',
  npwp                 text not null default '',
  ptkp_status          text not null default 'TK/0' check (ptkp_status in ('TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3')),
  bpjs_health_no       text not null default '',
  bpjs_employment_no   text not null default '',
  bpjs_health_enrolled boolean not null default true,
  bpjs_jht_enrolled    boolean not null default true,
  bpjs_jp_enrolled     boolean not null default true,
  bank_name            text not null default '',
  bank_account_no      text not null default '',
  bank_account_name    text not null default '',
  emergency_name       text not null default '',
  emergency_phone      text not null default '',
  updated_at           timestamptz not null default now()
);

-- Karyawan: komponen gaji tetap ----------------------------------------------
create table if not exists public.employee_salaries (
  employee_id        uuid primary key references public.employees (id) on delete cascade,
  basic_salary       numeric(14, 0) not null default 0 check (basic_salary >= 0),
  position_allowance numeric(14, 0) not null default 0 check (position_allowance >= 0),
  performance        numeric(14, 0) not null default 0 check (performance >= 0),
  housing            numeric(14, 0) not null default 0 check (housing >= 0),
  meal               numeric(14, 0) not null default 0 check (meal >= 0),
  attendance_premium numeric(14, 0) not null default 0 check (attendance_premium >= 0),
  service            numeric(14, 0) not null default 0 check (service >= 0),
  updated_at         timestamptz not null default now()
);

-- Dokumen karyawan: kontrak, KTP, ijazah (filenya di Storage) ------------------
create table if not exists public.employee_documents (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  path        text not null,
  size_bytes  integer not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists employee_documents_employee_idx on public.employee_documents (employee_id);

-- Kode aktivasi akun (disimpan sebagai hash) ---------------------------------
create table if not exists app.activations (
  employee_id     uuid primary key references public.employees (id) on delete cascade,
  code_hash       text not null,
  expires_at      timestamptz not null,
  failed_attempts smallint not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now()
);
alter table app.activations enable row level security;

-- Kalender libur --------------------------------------------------------------
create table if not exists public.holidays (
  holiday_date date primary key,
  name         text not null check (length(trim(name)) > 0),
  kind         text not null default 'nasional' check (kind in ('nasional', 'cuti_bersama', 'perusahaan'))
);
-- Cuti bersama belum tentu libur. HR memilih per tanggal: tetap masuk, libur, atau
-- libur dan memotong saldo cuti. Jenis lain selalu libur dan tidak memotong cuti.
alter table public.holidays add column if not exists is_off boolean not null default true
  constraint tetap_masuk_hanya_cuti_bersama check (is_off or kind = 'cuti_bersama');
alter table public.holidays add column if not exists uses_quota boolean not null default false
  constraint potong_cuti_hanya_cuti_bersama check (not uses_quota or (is_off and kind = 'cuti_bersama'));

-- Jenis cuti & izin -----------------------------------------------------------
create table if not exists public.leave_types (
  code                 text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name                 text not null check (length(trim(name)) > 0),
  description          text not null default '',
  attendance_status    text not null check (attendance_status in ('izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti', 'setengah_hari', 'dinas', 'training')),
  max_days             smallint check (max_days > 0),
  count_calendar_days  boolean not null default false,
  uses_quota           boolean not null default false,
  deduct_salary        boolean not null default false,
  voids_premium        boolean not null default false,
  attachment_required  boolean not null default false,
  employee_can_request boolean not null default true,
  is_active            boolean not null default true,
  sort_order           smallint not null default 100
);

-- Hak cuti per tahun (diisi hanya bila berbeda dari jatah bawaan karyawan) -----
create table if not exists public.leave_quotas (
  employee_id uuid not null references public.employees (id) on delete cascade,
  year        smallint not null check (year between 2020 and 2100),
  quota       smallint not null check (quota between 0 and 60),
  adjustment  smallint not null default 0 check (adjustment between -60 and 60),
  note        text not null default '',
  primary key (employee_id, year)
);

-- Pengajuan cuti, izin, sakit, dinas, dan lainnya ------------------------------
create table if not exists public.leave_requests (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees (id) on delete cascade,
  leave_type      text not null references public.leave_types (code) on update cascade,
  start_date      date not null,
  end_date        date not null,
  half_day_off    text check (half_day_off in ('pagi', 'siang')),
  days            numeric(5, 1) not null check (days > 0),
  reason          text not null,
  attachment_path text,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by      uuid references public.employees (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text not null default '',
  created_by      uuid references public.employees (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (end_date >= start_date)
);
-- Pinjam cuti: diajukan sebelum hak cutinya terbit, jadi hanya HR yang boleh memutuskan
alter table public.leave_requests add column if not exists is_advance boolean not null default false;
create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id, start_date desc);
create index if not exists leave_requests_pending_idx on public.leave_requests (created_at) where status = 'pending';

-- Absensi harian: satu baris per karyawan per tanggal --------------------------
create table if not exists public.attendance (
  id                  uuid primary key default gen_random_uuid(),
  employee_id         uuid not null references public.employees (id) on delete cascade,
  work_date           date not null,
  status              text not null check (status in ('hadir', 'setengah_hari', 'izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti', 'dinas', 'training', 'alfa')),
  leave_type          text references public.leave_types (code) on update cascade,
  request_id          uuid references public.leave_requests (id) on delete set null,
  half_day_off        text check (half_day_off in ('pagi', 'siang')),
  clock_in            timestamptz,
  clock_out           timestamptz,
  clock_in_lat        double precision,
  clock_in_lng        double precision,
  clock_in_distance   integer,
  clock_out_lat       double precision,
  clock_out_lng       double precision,
  clock_out_distance  integer,
  is_workday          boolean not null default true,
  late_minutes        smallint not null default 0,
  early_leave_minutes smallint not null default 0,
  work_minutes        smallint not null default 0,
  source              text not null default 'app' check (source in ('app', 'hr', 'pengajuan', 'koreksi', 'sistem')),
  notes               text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (employee_id, work_date),
  constraint jam_pulang_setelah_masuk check (clock_out is null or (clock_in is not null and clock_out > clock_in))
);
create index if not exists attendance_date_idx on public.attendance (work_date);
create index if not exists attendance_request_idx on public.attendance (request_id) where request_id is not null;

-- Pengajuan koreksi absen (lupa absen, salah jam) -------------------------------
create table if not exists public.attendance_corrections (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees (id) on delete cascade,
  work_date     date not null,
  clock_in      time,
  clock_out     time,
  reason        text not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid references public.employees (id) on delete set null,
  decided_at    timestamptz,
  decision_note text not null default '',
  created_at    timestamptz not null default now(),
  check (clock_in is not null or clock_out is not null)
);
create index if not exists corrections_employee_idx on public.attendance_corrections (employee_id, work_date desc);
create index if not exists corrections_pending_idx on public.attendance_corrections (created_at) where status = 'pending';

-- Periode gaji ------------------------------------------------------------------
create table if not exists public.payroll_periods (
  id            uuid primary key default gen_random_uuid(),
  period_month  date not null unique check (extract(day from period_month) = 1),
  start_date    date not null,
  end_date      date not null,
  pay_date      date,
  status        text not null default 'draft' check (status in ('draft', 'final', 'paid')),
  calculated_at timestamptz,
  finalized_at  timestamptz,
  finalized_by  uuid references public.employees (id) on delete set null,
  paid_at       timestamptz,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date)
);

-- Pengajuan lembur --------------------------------------------------------------
create table if not exists public.overtime_requests (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees (id) on delete cascade,
  work_date     date not null,
  start_time    time not null,
  end_time      time not null,
  break_minutes smallint not null default 0 check (break_minutes between 0 and 240),
  hours         numeric(4, 2) not null check (hours > 0),
  day_type      text not null check (day_type in ('weekday', 'holiday')),
  reason        text not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  period_id     uuid references public.payroll_periods (id) on delete set null,
  decided_by    uuid references public.employees (id) on delete set null,
  decided_at    timestamptz,
  decision_note text not null default '',
  created_by    uuid references public.employees (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists overtime_employee_idx on public.overtime_requests (employee_id, work_date desc);
create index if not exists overtime_date_idx on public.overtime_requests (work_date);
create index if not exists overtime_period_idx on public.overtime_requests (period_id) where period_id is not null;
create index if not exists overtime_pending_idx on public.overtime_requests (created_at) where status = 'pending';

-- Slip gaji -----------------------------------------------------------------------
create table if not exists public.payslips (
  id               uuid primary key default gen_random_uuid(),
  period_id        uuid not null references public.payroll_periods (id) on delete cascade,
  employee_id      uuid not null references public.employees (id) on delete restrict,
  employee         jsonb not null,
  attendance       jsonb not null default '{}'::jsonb,
  overtime         jsonb not null default '[]'::jsonb,
  income           jsonb not null,
  deductions       jsonb not null,
  employer         jsonb not null default '{}'::jsonb,
  tax              jsonb not null default '{}'::jsonb,
  overrides        jsonb not null default '{}'::jsonb,
  notes            text not null default '',
  gross            numeric(14, 0) not null default 0,
  total_deductions numeric(14, 0) not null default 0,
  net              numeric(14, 0) not null default 0,
  updated_at       timestamptz not null default now(),
  unique (period_id, employee_id)
);
create index if not exists payslips_employee_idx on public.payslips (employee_id);

-- Notifikasi dalam aplikasi ----------------------------------------------------------
create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  employee_id uuid not null references public.employees (id) on delete cascade,
  title       text not null,
  body        text not null default '',
  link        text not null default '',
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_employee_idx on public.notifications (employee_id, created_at desc);

-- Informasi: pengumuman dan forum karyawan ---------------------------------------------
create table if not exists public.posts (
  id              uuid primary key default gen_random_uuid(),
  author_id       uuid not null references public.employees (id) on delete cascade,
  category        text not null default 'umum' check (category in ('libur', 'peraturan', 'acara', 'umum')),
  title           text not null check (length(trim(title)) between 3 and 120),
  body            text not null check (length(trim(body)) between 3 and 5000),
  -- Foto dan PDF: [{ "path": ..., "name": ..., "size": ... }]
  files           jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5),
  status          text not null default 'pending' check (status in ('pending', 'published', 'rejected')),
  pinned          boolean not null default false,
  comments_open   boolean not null default true,
  decided_by      uuid references public.employees (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text not null default '',
  published_at    timestamptz,
  edited_at       timestamptz,
  created_at      timestamptz not null default now(),
  constraint yang_tampil_punya_tanggal check (status <> 'published' or published_at is not null)
);
create index if not exists posts_feed_idx on public.posts (pinned desc, published_at desc) where status = 'published';
create index if not exists posts_pending_idx on public.posts (created_at) where status = 'pending';
create index if not exists posts_author_idx on public.posts (author_id);
create index if not exists posts_files_idx on public.posts using gin (files jsonb_path_ops);

create table if not exists public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  author_id  uuid not null references public.employees (id) on delete cascade,
  body       text not null default '' check (length(body) <= 1000),
  files      jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5),
  created_at timestamptz not null default now(),
  constraint komentar_tidak_kosong check (length(trim(body)) > 0 or jsonb_array_length(files) > 0)
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);
create index if not exists post_comments_author_idx on public.post_comments (author_id);
create index if not exists post_comments_files_idx on public.post_comments using gin (files jsonb_path_ops);

create table if not exists public.post_reads (
  post_id     uuid not null references public.posts (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  read_at     timestamptz not null default now(),
  primary key (post_id, employee_id)
);
create index if not exists post_reads_employee_idx on public.post_reads (employee_id);

-- Jejak perubahan data ------------------------------------------------------------------
create table if not exists public.audit_logs (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id   uuid references public.employees (id) on delete set null,
  actor_name text not null default 'Sistem',
  action     text not null check (action in ('insert', 'update', 'delete')),
  entity     text not null,
  label      text not null default '',
  changes    jsonb not null default '{}'::jsonb
);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);


-- ----------------------------------------------------------------------------
--  3. FUNGSI BANTU (skema app, tidak bisa dipanggil dari internet)
-- ----------------------------------------------------------------------------
create or replace function app.today()
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone s.timezone)::date from public.company_settings s where s.id = 1
$$;

-- Jadwal yang berlaku pada suatu tanggal: jadwal khusus didahulukan, lalu jadwal biasa terbaru
create or replace function app.schedule_on(p_date date)
returns uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.work_schedules s
  where s.start_date <= p_date and (s.end_date is null or s.end_date >= p_date)
  order by s.end_date is null, s.start_date desc
  limit 1
$$;

-- Jam kerja pada suatu tanggal. Pada hari libur dikembalikan jam hari kerja pertama
-- di jadwal itu, supaya jam istirahatnya tetap diketahui.
create or replace function app.hours_on(p_date date)
returns public.work_hours language sql stable security definer set search_path = '' as $$
  select h.* from public.work_hours h
  where h.schedule_id = app.schedule_on(p_date)
  order by h.weekday <> extract(isodow from p_date), h.weekday
  limit 1
$$;

create or replace function app.is_workday(p_date date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.work_hours h where h.schedule_id = app.schedule_on(p_date) and h.weekday = extract(isodow from p_date))
     and not exists (select 1 from public.holidays x where x.holiday_date = p_date and x.is_off)
$$;

create or replace function app.workdays(p_from date, p_to date)
returns setof date language sql stable security definer set search_path = '' as $$
  select d::date
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  cross join lateral (
    select s.id from public.work_schedules s
    where s.start_date <= d::date and (s.end_date is null or s.end_date >= d::date)
    order by s.end_date is null, s.start_date desc
    limit 1
  ) s
  where exists (select 1 from public.work_hours h where h.schedule_id = s.id and h.weekday = extract(isodow from d))
    and not exists (select 1 from public.holidays x where x.holiday_date = d::date and x.is_off)
$$;

-- Cuti bersama yang memotong saldo cuti, hanya yang jatuh di hari kerja menurut jadwal
create or replace function app.joint_leave(p_from date, p_to date)
returns setof date language sql stable security definer set search_path = '' as $$
  select x.holiday_date from public.holidays x
  where x.uses_quota and x.holiday_date between p_from and p_to
    and exists (select 1 from public.work_hours h where h.schedule_id = app.schedule_on(x.holiday_date) and h.weekday = extract(isodow from x.holiday_date))
$$;

-- Siapa yang sedang memakai aplikasi. Karyawan nonaktif dianggap tidak dikenal.
create or replace function app.me()
returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.employees e where e.user_id = (select auth.uid()) and e.status = 'active'
$$;

create or replace function app.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees e
    where e.user_id = (select auth.uid()) and e.status = 'active' and e.role = 'admin'
  )
$$;

create or replace function app.team_ids()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e.id), '{}'::uuid[])
  from public.employees m
  join public.employees e on e.department_id = m.department_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role = 'manager'
$$;

create or replace function app.current_employee()
returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees;
begin
  select * into v_me from public.employees where user_id = (select auth.uid()) and status = 'active';
  if v_me.id is null then
    raise exception 'Akun ini tidak aktif atau belum terhubung ke data karyawan. Hubungi HR.' using errcode = '42501';
  end if;
  return v_me;
end
$$;

create or replace function app.require_admin()
returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  if v_me.role <> 'admin' then
    raise exception 'Hanya HR yang bisa melakukan ini.' using errcode = '42501';
  end if;
  return v_me;
end
$$;

-- Boleh memutuskan pengajuan karyawan ini? HR: semua. Atasan: anggota departemennya.
-- Pengajuan milik HR sendiri harus diputuskan HR lain, kecuali ia satu-satunya HR.
create or replace function app.can_decide(p_employee uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_target public.employees;
begin
  if v_me.role = 'admin' then
    return p_employee <> v_me.id or not exists (
      select 1 from public.employees e
      where e.role = 'admin' and e.status = 'active' and e.user_id is not null and e.id <> v_me.id
    );
  end if;
  if v_me.role <> 'manager' or p_employee = v_me.id then
    return false;
  end if;
  select * into v_target from public.employees where id = p_employee;
  return v_target.role = 'employee'
     and v_target.department_id is not null
     and v_target.department_id = v_me.department_id
     and (select s.manager_can_approve from public.company_settings s where s.id = 1);
end
$$;

-- Tanggal ringkas berbahasa Indonesia: 5 Jan 2027
create or replace function app.fmt_date(p_date date)
returns text language sql immutable set search_path = '' as $$
  select extract(day from p_date)::int || ' '
      || (array['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])[extract(month from p_date)::int]
      || ' ' || extract(year from p_date)::int
$$;

create or replace function app.fmt_range(p_from date, p_to date)
returns text language sql immutable set search_path = '' as $$
  select case when p_from = p_to then app.fmt_date(p_from) else app.fmt_date(p_from) || ' - ' || app.fmt_date(p_to) end
$$;

create or replace function app.fmt_month(p_date date)
returns text language sql immutable set search_path = '' as $$
  select (array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'])[extract(month from p_date)::int]
      || ' ' || extract(year from p_date)::int
$$;

-- Lama irisan dua rentang waktu, dalam menit
create or replace function app.overlap_minutes(a1 timestamp, a2 timestamp, b1 timestamp, b2 timestamp)
returns integer language sql immutable set search_path = '' as $$
  select greatest(0, floor(extract(epoch from least(a2, b2) - greatest(a1, b1)) / 60))::int
$$;

-- Jarak dua titik koordinat, dalam meter
create or replace function app.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns integer language sql immutable set search_path = '' as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))::int
$$;

-- Kode acak 8 karakter tanpa huruf yang mudah tertukar (I, O, 0, 1): ABCD-2345
create or replace function app.random_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  c_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  v_code text := '';
begin
  -- Byte ke-0..5 dan 10..11 dari UUID v4 seluruhnya acak.
  for i in 0..7 loop
    v_code := v_code || substr(c_alphabet, (get_byte(v_bytes, case when i < 6 then i else i + 4 end) % 32) + 1, 1);
  end loop;
  return substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);
end
$$;

create or replace function app.hash_code(p_salt text, p_code text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_salt || ':' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

create or replace function app.notify(p_employee uuid, p_title text, p_body text, p_link text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (employee_id, title, body, link) values (p_employee, p_title, p_body, p_link)
$$;

-- Beri tahu semua HR selain orang yang bersangkutan
create or replace function app.notify_hr(p_except uuid, p_title text, p_body text, p_link text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (employee_id, title, body, link)
  select e.id, p_title, p_body, p_link
  from public.employees e
  where e.role = 'admin' and e.status = 'active' and e.user_id is not null and e.id <> p_except
$$;

-- Beri tahu semua yang berhak memutuskan pengajuan karyawan ini
create or replace function app.notify_approvers(p_requester public.employees, p_title text, p_body text, p_link text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (employee_id, title, body, link)
  select e.id, p_title, p_body, p_link
  from public.employees e
  cross join public.company_settings s
  where s.id = 1 and e.status = 'active' and e.user_id is not null and e.id <> p_requester.id
    and (
      e.role = 'admin'
      or (s.manager_can_approve and e.role = 'manager' and p_requester.role = 'employee' and e.department_id = p_requester.department_id)
    )
$$;


-- ----------------------------------------------------------------------------
--  4. TRIGGER
-- ----------------------------------------------------------------------------

-- Hitung telat, pulang cepat, dan jam kerja setiap kali baris absensi berubah
create or replace function app.attendance_compute()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.company_settings;
  h public.work_hours;
  v_in timestamp; v_out timestamp; v_start timestamp; v_end timestamp; v_lunch1 timestamp; v_lunch2 timestamp;
begin
  select * into s from public.company_settings where id = 1;
  h := app.hours_on(new.work_date);
  new.updated_at := now();
  new.is_workday := app.is_workday(new.work_date);
  new.late_minutes := 0;
  new.early_leave_minutes := 0;
  new.work_minutes := 0;
  if new.status <> 'setengah_hari' then
    new.half_day_off := null;
  end if;
  if new.clock_in is null then
    return new;
  end if;

  v_in     := date_trunc('minute', new.clock_in at time zone s.timezone);
  v_out    := date_trunc('minute', new.clock_out at time zone s.timezone);
  -- Hari tanpa jam istirahat: setengah hari dibagi di tengah jam kerja
  v_lunch1 := new.work_date + coalesce(h.lunch_start, h.work_start + (h.work_end - h.work_start) / 2);
  v_lunch2 := coalesce(new.work_date + h.lunch_end, v_lunch1);
  v_start  := case when new.half_day_off = 'pagi' then v_lunch2 else new.work_date + h.work_start end;
  v_end    := case when new.half_day_off = 'siang' then v_lunch1 else new.work_date + h.work_end end;

  if new.is_workday and new.status in ('hadir', 'setengah_hari') and v_in > v_start then
    new.late_minutes := least(1440, extract(epoch from v_in - v_start) / 60 - app.overlap_minutes(v_start, v_in, v_lunch1, v_lunch2));
    if new.late_minutes <= s.late_tolerance_minutes then
      new.late_minutes := 0;
    end if;
  end if;

  if v_out is not null then
    if new.is_workday and new.status in ('hadir', 'setengah_hari') then
      new.work_minutes := app.overlap_minutes(v_in, v_out, v_start, v_end)
                        - app.overlap_minutes(greatest(v_in, v_start), least(v_out, v_end), v_lunch1, v_lunch2);
      if v_out < v_end then
        new.early_leave_minutes := least(1440, extract(epoch from v_end - v_out) / 60 - app.overlap_minutes(v_out, v_end, v_lunch1, v_lunch2));
      end if;
    else
      new.work_minutes := least(1440, extract(epoch from v_out - v_in) / 60 - app.overlap_minutes(v_in, v_out, v_lunch1, v_lunch2));
    end if;
  end if;
  return new;
end
$$;
create or replace trigger attendance_compute before insert or update on public.attendance
  for each row execute function app.attendance_compute();

-- Kalender libur berubah: absensi, lembur, dan cuti pada tanggal itu ikut menyesuaikan
create or replace function app.holiday_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_date date;
  v_workday boolean;
begin
  if tg_op = 'UPDATE' and (new.holiday_date, new.is_off) is not distinct from (old.holiday_date, old.is_off) then
    return null;
  end if;
  for v_date in select distinct d from unnest(array[
    case when tg_op <> 'DELETE' then new.holiday_date end, case when tg_op <> 'INSERT' then old.holiday_date end
  ]) d where d is not null loop
    v_workday := app.is_workday(v_date);
    if v_workday then
      -- Cuti yang disetujui sebelumnya melewati tanggal ini, sekarang tanggalnya dihitung cuti juga
      insert into public.attendance (employee_id, work_date, status, leave_type, request_id, half_day_off, source, notes)
      select r.employee_id, v_date, t.attendance_status, r.leave_type, r.id, r.half_day_off, 'pengajuan', r.reason
      from public.leave_requests r join public.leave_types t on t.code = r.leave_type
      where r.status = 'approved' and v_date between r.start_date and r.end_date
      on conflict (employee_id, work_date) do nothing;
    else
      delete from public.attendance where work_date = v_date and status = 'alfa' and clock_in is null;
    end if;
    update public.attendance set updated_at = now() where work_date = v_date;
    update public.overtime_requests set day_type = case when v_workday then 'weekday' else 'holiday' end
    where work_date = v_date and period_id is null and status in ('pending', 'approved');
    update public.leave_requests r set days = w.days
    from (
      select x.id, (select count(*) from app.workdays(x.start_date, x.end_date)) as days
      from public.leave_requests x join public.leave_types t on t.code = x.leave_type
      where x.status in ('pending', 'approved') and v_date between x.start_date and x.end_date and x.half_day_off is null and not t.count_calendar_days
    ) w
    where r.id = w.id and w.days > 0 and r.days <> w.days;
  end loop;
  return null;
end
$$;
create or replace trigger holiday_changed after insert or update or delete on public.holidays
  for each row execute function app.holiday_changed();

-- Total slip gaji selalu dihitung server dari rinciannya
create or replace function app.payslip_totals()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select coalesce(sum(value::numeric), 0) into new.gross from jsonb_each_text(new.income);
  select coalesce(sum(value::numeric), 0) into new.total_deductions from jsonb_each_text(new.deductions);
  new.net := new.gross - new.total_deductions;
  new.updated_at := now();
  return new;
end
$$;
create or replace trigger payslip_totals before insert or update on public.payslips
  for each row execute function app.payslip_totals();

-- updated_at dipakai untuk mengetahui apakah payroll perlu dihitung ulang, jadi
-- perubahan kolom yang tidak memengaruhi gaji (disebut di argumen) diabaikan.
create or replace function app.touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- tg_argv bernilai null bila trigger dibuat tanpa argumen
  if (to_jsonb(new) - coalesce(tg_argv, '{}') - 'updated_at') is distinct from (to_jsonb(old) - coalesce(tg_argv, '{}') - 'updated_at') then
    new.updated_at := now();
  end if;
  return new;
end
$$;
create or replace trigger touch before update on public.employees for each row execute function app.touch('user_id', 'phone', 'email', 'role');
create or replace trigger touch before update on public.employee_details for each row execute function app.touch('address', 'emergency_name', 'emergency_phone');
create or replace trigger touch before update on public.employee_salaries for each row execute function app.touch();

create or replace function app.settings_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.auto_mark_absent and not old.auto_mark_absent then
    new.auto_mark_since := (now() at time zone new.timezone)::date;
  end if;
  return new;
end
$$;
create or replace trigger settings_changed before update on public.company_settings
  for each row execute function app.settings_changed();

-- Jejak perubahan: siapa mengubah apa, dari nilai berapa ke berapa
create or replace function app.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_row jsonb := v_old || v_new;
  v_changes jsonb;
  v_actor public.employees;
  v_name text;
begin
  select jsonb_object_agg(k, jsonb_build_array(v_old -> k, v_new -> k)) into v_changes
  from jsonb_object_keys(v_row) k
  where v_old -> k is distinct from v_new -> k
    and k not in ('id', 'created_at', 'updated_at', 'user_id', 'employee', 'attendance', 'overtime', 'employer', 'tax', 'calculated_at',
                  'author_id', 'body', 'files', 'decided_by', 'decided_at', 'published_at', 'edited_at');
  if v_changes is null then
    return null;
  end if;

  select * into v_actor from public.employees where user_id = (select auth.uid());
  if v_actor.id is null and tg_op = 'INSERT' then
    return null; -- data awal dari file setup
  end if;
  if v_row ? 'employee_id' then
    select e.full_name into v_name from public.employees e where e.id = (v_row ->> 'employee_id')::uuid;
  end if;
  -- Mengisi data yang induknya baru dibuat di transaksi yang sama bukan perubahan
  if tg_op = 'UPDATE' and tg_table_name in ('employees', 'employee_details', 'employee_salaries') and exists (
    select 1 from public.employees e where e.id = coalesce(v_row ->> 'employee_id', v_row ->> 'id')::uuid and e.created_at = now()
  ) then
    return null;
  end if;
  if tg_table_name = 'work_hours' then
    select w.name || ', ' || (array['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'])[(v_row ->> 'weekday')::int] into v_name
    from public.work_schedules w where w.id = (v_row ->> 'schedule_id')::uuid and w.created_at < now();
    if v_name is null then
      return null; -- jadwalnya sendiri baru dibuat atau sedang dihapus
    end if;
  end if;

  insert into public.audit_logs (actor_id, actor_name, action, entity, label, changes)
  values (
    v_actor.id, coalesce(v_actor.full_name, 'Sistem'), lower(tg_op), tg_table_name,
    concat_ws(', ', coalesce(v_name, v_row ->> 'full_name', v_row ->> 'name', v_row ->> 'title'),
      v_row ->> 'work_date', v_row ->> 'holiday_date', v_row ->> 'period_month', v_row ->> 'year'),
    v_changes - '{employee_id,schedule_id,weekday}'::text[]
  );
  return null;
end
$$;
create or replace trigger audit after insert or update or delete on public.employees for each row execute function app.audit();
create or replace trigger audit after update on public.employee_details for each row execute function app.audit();
create or replace trigger audit after update on public.employee_salaries for each row execute function app.audit();
create or replace trigger audit after update on public.company_settings for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.leave_types for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.leave_quotas for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.holidays for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.work_schedules for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.work_hours for each row execute function app.audit();
create or replace trigger audit after insert or update on public.payroll_periods for each row execute function app.audit();
create or replace trigger audit after update on public.payslips for each row when (old.overrides is distinct from new.overrides) execute function app.audit();
create or replace trigger audit after update or delete on public.posts for each row execute function app.audit();
create or replace trigger audit_insert after insert on public.attendance for each row when (new.source = 'hr') execute function app.audit();
create or replace trigger audit_update after update on public.attendance for each row when (new.source = 'hr') execute function app.audit();
create or replace trigger audit_delete after delete on public.attendance for each row execute function app.audit();


-- ----------------------------------------------------------------------------
--  5. AKUN: aktivasi, admin pertama, dan reset akses
-- ----------------------------------------------------------------------------
--  Pendaftaran bebas DITUTUP. Akun hanya bisa dibuat dengan kode aktivasi dari
--  HR (atau kode setup untuk admin pertama). Karyawan memilih password sendiri,
--  HR tidak pernah mengetahuinya, dan tidak ada email yang perlu dikirim. Kode
--  hangus begitu dipakai.

create or replace function app.activation_match(p_email text, p_code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select e.id
  from public.employees e
  join app.activations a on a.employee_id = e.id
  where e.email = lower(trim(p_email)) and e.status = 'active' and e.user_id is null
    and a.expires_at > now()
    and (a.locked_until is null or a.locked_until < now())
    and a.code_hash = app.hash_code(e.id::text, p_code)
$$;

create or replace function app.before_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_setup text := new.raw_user_meta_data ->> 'setup_code';
begin
  if v_setup is not null then
    perform 1 from app.meta where setup_code_hash = app.hash_code('setup', v_setup) for update;
    if not found or exists (select 1 from public.employees where role = 'admin') then
      raise exception 'KODE_SETUP_SALAH';
    end if;
  elsif app.activation_match(new.email, new.raw_user_meta_data ->> 'activation_code') is null then
    raise exception 'KODE_AKTIVASI_SALAH';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end
$$;
create or replace trigger peoplehub_before_user_created before insert on auth.users
  for each row execute function app.before_user_created();

create or replace function app.after_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.employees set user_id = new.id
  where email = lower(new.email) and user_id is null and status = 'active'
  returning id into v_id;
  if v_id is not null then
    delete from app.activations where employee_id = v_id;
    return null;
  end if;

  insert into public.employees (user_id, employee_no, full_name, email, role, position)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'employee_no'), ''), 'HR001'),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Admin HR'),
    lower(new.email), 'admin', 'HR'
  )
  returning id into v_id;
  insert into public.employee_details (employee_id) values (v_id);
  insert into public.employee_salaries (employee_id) values (v_id);
  update app.meta set setup_code_hash = null where id;
  return null;
end
$$;
create or replace trigger peoplehub_after_user_created after insert on auth.users
  for each row execute function app.after_user_created();

create or replace function app.new_activation(p_employee uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_code text := app.random_code();
begin
  select * into v_emp from public.employees where id = p_employee;
  if v_emp.id is null or v_emp.status <> 'active' then
    raise exception 'Karyawan tidak ditemukan atau sudah nonaktif.';
  elsif v_emp.email is null then
    raise exception 'Isi email % dulu. Email dipakai untuk masuk ke aplikasi.', v_emp.full_name;
  elsif v_emp.user_id is not null then
    raise exception 'Akun % sudah aktif.', v_emp.full_name;
  end if;
  insert into app.activations (employee_id, code_hash, expires_at)
  values (p_employee, app.hash_code(p_employee::text, v_code), now() + interval '14 days')
  on conflict (employee_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, failed_attempts = 0, locked_until = null, created_at = now();
  return v_code;
end
$$;

create or replace function app.remove_login(p_employee uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  select user_id into v_user from public.employees where id = p_employee;
  if v_user is not null then
    delete from auth.users where id = v_user;
  end if;
end
$$;

-- DARURAT, hanya dari SQL Editor: admin lupa password dan tidak ada admin lain.
--   select app.kode_darurat('email-admin@perusahaan.com');
create or replace function app.kode_darurat(p_email text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from public.employees where email = lower(trim(p_email));
  if v_id is null then
    raise exception 'Tidak ada karyawan dengan email %.', p_email;
  end if;
  perform app.remove_login(v_id);
  return app.new_activation(v_id);
end
$$;

-- Satu jadwal beserta jam tiap harinya: { ..., "days": { "1": { "work_start": ... }, ... } }
create or replace function app.schedule_json(w public.work_schedules)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(w) - 'created_at' - 'updated_at' || jsonb_build_object('days', (
    select jsonb_object_agg(h.weekday, to_jsonb(h) - 'schedule_id' - 'weekday') from public.work_hours h where h.schedule_id = w.id
  ))
$$;

-- Status pemasangan, dibaca halaman masuk sebelum login
create or replace function public.app_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'schema_version', (select m.schema_version from app.meta m),
    'has_admin', exists (select 1 from public.employees e where e.role = 'admin'),
    'server_time', now(),
    'settings', (
      select jsonb_build_object(
        'company_name', s.company_name, 'timezone', s.timezone
      )
      from public.company_settings s where s.id = 1
    ),
    'schedule', (select app.schedule_json(w) from public.work_schedules w where w.id = app.schedule_on(app.today())),
    'holiday', (select h.name from public.holidays h where h.holiday_date = app.today() and h.is_off)
  )
$$;

-- Periksa kode aktivasi sebelum mendaftar, dengan batas percobaan
create or replace function public.check_activation(p_email text, p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_emp public.employees;
  v_act app.activations;
begin
  select * into v_emp from public.employees where email = lower(trim(p_email)) and status = 'active';
  if v_emp.user_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'sudah_aktif');
  end if;
  select * into v_act from app.activations where employee_id = v_emp.id for update;
  if v_act.employee_id is null then
    return jsonb_build_object('ok', false, 'reason', 'salah');
  elsif v_act.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'terkunci');
  elsif v_act.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'kedaluwarsa');
  elsif v_act.code_hash <> app.hash_code(v_emp.id::text, p_code) then
    update app.activations
    set failed_attempts = case when failed_attempts >= 4 then 0 else failed_attempts + 1 end,
        locked_until = case when failed_attempts >= 4 then now() + interval '15 minutes' end
    where employee_id = v_emp.id;
    return jsonb_build_object('ok', false, 'reason', 'salah');
  end if;
  return jsonb_build_object('ok', true, 'name', v_emp.full_name);
end
$$;

create or replace function public.issue_activation_codes(p_employees uuid[])
returns table (employee_id uuid, code text) language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return query select x, app.new_activation(x) from unnest(p_employees) x;
end
$$;

create or replace function public.reset_access(p_employee uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.require_admin();
begin
  if p_employee = v_me.id then
    raise exception 'Akses Anda sendiri tidak bisa direset dari sini. Ganti password lewat Profil Saya.';
  end if;
  perform app.remove_login(p_employee);
  return app.new_activation(p_employee);
end
$$;


-- ----------------------------------------------------------------------------
--  6. FUNGSI APLIKASI
-- ----------------------------------------------------------------------------

-- Semua yang dibutuhkan kerangka aplikasi dalam satu panggilan -------------------
create or replace function app.pending_count(p_me public.employees)
returns integer language sql stable security definer set search_path = '' as $$
  select case when p_me.role = 'employee' then 0 else (
    select count(*)::int from (
      select r.employee_id, r.is_advance as hr_only from public.leave_requests r where r.status = 'pending'
      union all select r.employee_id, false from public.overtime_requests r where r.status = 'pending'
      union all select r.employee_id, false from public.attendance_corrections r where r.status = 'pending'
    ) q
    join public.employees e on e.id = q.employee_id
    where p_me.role = 'admin'
       or (not q.hr_only and e.department_id = p_me.department_id and e.role = 'employee'
           and (select s.manager_can_approve from public.company_settings s where s.id = 1))
  ) end
$$;

create or replace function public.bootstrap()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  return jsonb_build_object(
    'me', to_jsonb(v_me) || jsonb_build_object('department', (select d.name from public.departments d where d.id = v_me.department_id)),
    'settings', (select to_jsonb(s) from public.company_settings s where s.id = 1),
    'schedules', (select jsonb_agg(app.schedule_json(w) order by w.end_date is null, w.start_date desc) from public.work_schedules w),
    'leave_types', (select coalesce(jsonb_agg(t order by t.sort_order, t.name), '[]'::jsonb) from public.leave_types t),
    'holidays', (select coalesce(jsonb_agg(h order by h.holiday_date), '[]'::jsonb) from public.holidays h
                 where h.holiday_date between app.today() - 400 and app.today() + 800),
    'unread', (select count(*) from public.notifications n where n.employee_id = v_me.id and n.read_at is null),
    'pending', app.pending_count(v_me),
    'unread_posts', (select count(*) from public.posts p
                     where p.status = 'published' and p.author_id <> v_me.id and p.published_at > v_me.created_at
                       and not exists (select 1 from public.post_reads r where r.post_id = p.id and r.employee_id = v_me.id)),
    'pending_posts', (select count(*) from public.posts p where p.status = 'pending' and v_me.role = 'admin'),
    'schema_version', (select m.schema_version from app.meta m),
    'server_time', now()
  );
end
$$;

create or replace function public.update_my_profile(p_phone text, p_address text, p_emergency_name text, p_emergency_phone text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  update public.employees set phone = trim(coalesce(p_phone, '')) where id = v_me.id;
  update public.employee_details
  set address = trim(coalesce(p_address, '')), emergency_name = trim(coalesce(p_emergency_name, '')), emergency_phone = trim(coalesce(p_emergency_phone, ''))
  where employee_id = v_me.id;
end
$$;

-- Absen masuk dan pulang: jam selalu dari server ----------------------------------
create or replace function app.check_location(s public.company_settings, p_lat double precision, p_lng double precision, p_exempt boolean)
returns integer language plpgsql stable set search_path = '' as $$
declare
  v_distance integer;
begin
  if s.office_lat is not null and p_lat is not null and p_lng is not null then
    v_distance := app.distance_m(s.office_lat, s.office_lng, p_lat, p_lng);
  end if;
  if s.geofence_enabled and not p_exempt then
    if v_distance is null then
      raise exception 'Lokasi belum terbaca. Aktifkan GPS dan izinkan akses lokasi, lalu coba lagi.';
    elsif v_distance > s.geofence_radius_m then
      raise exception 'Anda berada sekitar % dari kantor. Absen hanya bisa dalam jarak % m.',
        case when v_distance < 1000 then v_distance || ' m' else replace(round(v_distance / 1000.0, 1)::text, '.', ',') || ' km' end, s.geofence_radius_m;
    end if;
  end if;
  return v_distance;
end
$$;

create or replace function public.clock_in(p_lat double precision default null, p_lng double precision default null)
returns public.attendance language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  s public.company_settings;
  v_today date := app.today();
  v_row public.attendance;
  v_distance integer;
begin
  select * into s from public.company_settings where id = 1;
  perform pg_advisory_xact_lock(hashtextextended('absen:' || v_me.id, 0));
  select * into v_row from public.attendance where employee_id = v_me.id and work_date = v_today;

  if v_row.clock_in is not null then
    raise exception 'Anda sudah absen masuk hari ini pukul %.', to_char(v_row.clock_in at time zone s.timezone, 'HH24.MI');
  elsif v_row.status in ('izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti') then
    raise exception 'Hari ini Anda tercatat %. Batalkan pengajuannya dulu bila tetap masuk kerja.',
      (select t.name from public.leave_types t where t.code = v_row.leave_type);
  end if;

  v_distance := app.check_location(s, p_lat, p_lng, coalesce(v_row.status in ('dinas', 'training'), false));
  insert into public.attendance as a (employee_id, work_date, status, clock_in, clock_in_lat, clock_in_lng, clock_in_distance, source)
  values (v_me.id, v_today, 'hadir', now(), p_lat, p_lng, v_distance, 'app')
  on conflict (employee_id, work_date) do update
    set clock_in = excluded.clock_in, clock_in_lat = excluded.clock_in_lat, clock_in_lng = excluded.clock_in_lng,
        clock_in_distance = excluded.clock_in_distance, source = 'app',
        status = case when a.status = 'alfa' then 'hadir' else a.status end
  returning * into v_row;
  return v_row;
end
$$;

-- Absen pulang boleh diulang di hari yang sama; yang dipakai jam terakhir.
create or replace function public.clock_out(p_lat double precision default null, p_lng double precision default null)
returns public.attendance language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  s public.company_settings;
  v_row public.attendance;
  v_distance integer;
begin
  select * into s from public.company_settings where id = 1;
  perform pg_advisory_xact_lock(hashtextextended('absen:' || v_me.id, 0));
  -- Lembur lewat tengah malam: cari absen masuk terakhir dalam 20 jam.
  select * into v_row from public.attendance
  where employee_id = v_me.id and clock_in > now() - interval '20 hours'
    and (clock_out is null or work_date = app.today())
  order by work_date desc limit 1;

  if v_row.id is null then
    raise exception 'Belum ada absen masuk hari ini. Bila lupa, ajukan Koreksi Absen.';
  elsif now() - v_row.clock_in < interval '1 minute' then
    raise exception 'Anda baru saja absen masuk. Tunggu sebentar sebelum absen pulang.';
  end if;

  v_distance := app.check_location(s, p_lat, p_lng, v_row.status in ('dinas', 'training'));
  update public.attendance
  set clock_out = now(), clock_out_lat = p_lat, clock_out_lng = p_lng, clock_out_distance = v_distance
  where id = v_row.id
  returning * into v_row;
  return v_row;
end
$$;

-- Saldo cuti tahunan ------------------------------------------------------------------
--  used     : cuti yang disetujui ditambah cuti bersama yang memotong saldo (joint)
--  borrowed : hari sebelum eligible_from, yaitu cuti yang dipinjam. Hari itu dibebankan
--             ke tahun hak cutinya terbit, jadi saldo tahun itu langsung berkurang.
--             borrow_joint adalah bagiannya yang berasal dari cuti bersama.
drop function if exists public.leave_balances(integer, uuid);
create function public.leave_balances(p_year integer, p_employee uuid default null)
returns table (
  employee_id uuid, quota integer, adjustment integer, used numeric, pending numeric, remaining numeric,
  joint numeric, eligible_from date, borrowed numeric, borrow_joint numeric, borrow_pending numeric
)
language sql stable security invoker set search_path = '' as $$
  with who as (
    select e.id, e.leave_quota, x.eligible,
      case when x.eligible >= make_date(p_year, 1, 1) then e.join_date else make_date(p_year, 1, 1) end as since,
      greatest(make_date(p_year, 12, 31), x.eligible) as until
    from public.employees e
    join public.company_settings s on s.id = 1
    cross join lateral (select (e.join_date + make_interval(months => s.leave_min_service_months))::date as eligible) x
    where e.status = 'active' and (p_employee is null or e.id = p_employee)
  ), items as (
    select w.id, a.work_date as day, case when a.status = 'setengah_hari' then 0.5 else 1 end as days, 'cuti' as kind
    from who w
    join public.attendance a on a.employee_id = w.id and a.work_date between w.since and w.until and a.is_workday
    join public.leave_types t on t.code = a.leave_type and t.uses_quota
    union all
    -- Yang tetap masuk saat cuti bersama tidak dipotong
    select w.id, j.day, 1, 'bersama'
    from who w
    join app.joint_leave((select min(since) from who), (select max(until) from who)) j (day) on j.day between w.since and w.until
    where not exists (select 1 from public.attendance a where a.employee_id = w.id and a.work_date = j.day and a.clock_in is not null)
    union all
    select w.id, r.start_date, r.days, 'tunggu'
    from who w
    join public.leave_requests r on r.employee_id = w.id and r.status = 'pending' and r.start_date between w.since and w.until
    join public.leave_types t on t.code = r.leave_type and t.uses_quota
  ), total as (
    select w.id,
      coalesce(sum(i.days) filter (where c.charged and i.kind <> 'tunggu'), 0) as used,
      coalesce(sum(i.days) filter (where c.charged and i.kind = 'tunggu'), 0) as pending,
      coalesce(sum(i.days) filter (where c.charged and i.kind = 'bersama'), 0) as joint,
      coalesce(sum(i.days) filter (where i.day < w.eligible and i.kind <> 'tunggu'), 0) as borrowed,
      coalesce(sum(i.days) filter (where i.day < w.eligible and i.kind = 'bersama'), 0) as borrow_joint,
      coalesce(sum(i.days) filter (where i.day < w.eligible and i.kind = 'tunggu'), 0) as borrow_pending
    from who w
    left join items i on i.id = w.id
    cross join lateral (select extract(year from greatest(i.day, w.eligible)) = p_year as charged) c
    group by 1
  )
  select w.id, h.quota, h.adjustment, trim_scale(t.used), trim_scale(t.pending), trim_scale(h.quota + h.adjustment - t.used),
         trim_scale(t.joint), w.eligible, trim_scale(t.borrowed), trim_scale(t.borrow_joint), trim_scale(t.borrow_pending)
  from who w
  join total t on t.id = w.id
  left join public.leave_quotas q on q.employee_id = w.id and q.year = p_year
  cross join lateral (
    select case when extract(year from w.eligible) > p_year then 0 else coalesce(q.quota, w.leave_quota) end::int as quota, coalesce(q.adjustment, 0)::int as adjustment
  ) h
$$;

-- Pengajuan yang disetujui dicatat ke absensi; yang dibatalkan dicabut lagi --------------
create or replace function app.apply_leave(p_request uuid)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.attendance (employee_id, work_date, status, leave_type, request_id, half_day_off, source, notes)
  select r.employee_id, d, t.attendance_status, r.leave_type, r.id, r.half_day_off, 'pengajuan', r.reason
  from public.leave_requests r
  join public.leave_types t on t.code = r.leave_type
  cross join lateral app.workdays(r.start_date, r.end_date) d
  where r.id = p_request
  on conflict (employee_id, work_date) do update
    set status = excluded.status, leave_type = excluded.leave_type, request_id = excluded.request_id,
        half_day_off = excluded.half_day_off, notes = excluded.notes, source = excluded.source
$$;

create or replace function app.revert_leave(p_request uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.attendance where request_id = p_request and clock_in is null;
  update public.attendance set status = 'hadir', leave_type = null, request_id = null, half_day_off = null, notes = ''
  where request_id = p_request;
end
$$;

create or replace function app.apply_correction(p_correction uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  c public.attendance_corrections;
  a public.attendance;
  v_tz text := (select s.timezone from public.company_settings s where s.id = 1);
  v_in timestamptz; v_out timestamptz;
begin
  select * into c from public.attendance_corrections where id = p_correction;
  select * into a from public.attendance where employee_id = c.employee_id and work_date = c.work_date;
  v_in := coalesce((c.work_date + c.clock_in) at time zone v_tz, a.clock_in);
  v_out := coalesce((c.work_date + c.clock_out) at time zone v_tz, a.clock_out);
  if v_in is null then
    raise exception 'Jam masuk tanggal % belum ada. Isi jam masuk pada koreksi ini.', app.fmt_date(c.work_date);
  end if;
  if v_out is not null and v_out <= v_in then
    v_out := v_out + interval '1 day';
  end if;
  insert into public.attendance as x (employee_id, work_date, status, clock_in, clock_out, source, notes)
  values (c.employee_id, c.work_date, 'hadir', v_in, v_out, 'koreksi', c.reason)
  on conflict (employee_id, work_date) do update
    set clock_in = excluded.clock_in, clock_out = excluded.clock_out, source = 'koreksi', notes = excluded.notes,
        status = case when x.status in ('setengah_hari', 'dinas', 'training') then x.status else 'hadir' end,
        leave_type = case when x.status in ('setengah_hari', 'dinas', 'training') then x.leave_type end,
        request_id = case when x.status in ('setengah_hari', 'dinas', 'training') then x.request_id end;
end
$$;

-- Karyawan sasaran pengajuan: diri sendiri, atau siapa pun bila yang mengisi HR
create or replace function app.request_target(p_me public.employees, p_employee uuid)
returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp public.employees := p_me;
begin
  if p_employee is not null and p_employee <> p_me.id then
    if p_me.role <> 'admin' then
      raise exception 'Hanya HR yang bisa mengajukan untuk karyawan lain.' using errcode = '42501';
    end if;
    select * into v_emp from public.employees where id = p_employee and status = 'active';
    if v_emp.id is null then
      raise exception 'Karyawan tidak ditemukan atau sudah nonaktif.';
    end if;
  end if;
  return v_emp;
end
$$;

-- Form: cuti, izin, sakit, setengah hari, dinas, training, cuti khusus ---------------------
create or replace function public.submit_leave(
  p_type text, p_start date, p_end date, p_reason text,
  p_half_day_off text default null, p_attachment text default null,
  p_employee uuid default null, p_approve boolean default false
)
returns public.leave_requests language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_emp public.employees := app.request_target(v_me, p_employee);
  v_type public.leave_types;
  v_set public.company_settings;
  v_row public.leave_requests;
  v_days numeric;
  v_available numeric;
  v_saldo record;
  v_advance boolean := false;
begin
  select * into v_set from public.company_settings where id = 1;
  select * into v_type from public.leave_types where code = p_type and is_active;
  if v_type.code is null or (not v_type.employee_can_request and v_me.role <> 'admin') then
    raise exception 'Jenis pengajuan ini tidak tersedia.';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Tulis alasan pengajuan.';
  end if;
  if v_me.role <> 'admin' and p_start < app.today() - 31 then
    raise exception 'Pengajuan untuk tanggal lebih dari 31 hari lalu harus dicatat oleh HR.';
  end if;
  if p_end > p_start + 200 then
    raise exception 'Rentang tanggal terlalu panjang.';
  end if;

  if v_type.attendance_status = 'setengah_hari' then
    if p_start <> p_end or p_half_day_off is null then
      raise exception 'Setengah hari hanya untuk satu tanggal. Pilih tidak masuk pagi atau siang.';
    end if;
    if not app.is_workday(p_start) then
      raise exception 'Tanggal yang dipilih bukan hari kerja.';
    end if;
    v_days := 0.5;
  elsif v_type.count_calendar_days then
    v_days := p_end - p_start + 1;
  else
    select count(*) into v_days from app.workdays(p_start, p_end);
  end if;
  if v_days = 0 then
    raise exception 'Tanggal yang dipilih bukan hari kerja.';
  end if;
  if v_type.max_days is not null and v_days > v_type.max_days then
    raise exception '% paling lama % hari. Yang diajukan % hari.', v_type.name, v_type.max_days, trim_scale(v_days);
  end if;

  if v_type.attachment_required and coalesce(p_attachment, '') = '' then
    raise exception '% wajib disertai lampiran.', v_type.name;
  end if;
  if p_attachment is not null and p_attachment not like v_emp.id::text || '/%' then
    raise exception 'Lampiran tidak sesuai.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pengajuan:' || v_emp.id, 0));
  if exists (
    select 1 from public.leave_requests r
    where r.employee_id = v_emp.id and r.status in ('pending', 'approved')
      and r.start_date <= p_end and r.end_date >= p_start
  ) then
    raise exception 'Sudah ada pengajuan lain pada tanggal tersebut.';
  end if;

  if v_type.uses_quota then
    if extract(year from p_start) <> extract(year from p_end) then
      raise exception 'Cuti yang melewati pergantian tahun diajukan terpisah per tahun.';
    end if;
    select * into v_saldo from public.leave_balances(extract(year from p_start)::int, v_emp.id);
    v_advance := p_start < v_saldo.eligible_from;
    if v_advance and v_set.leave_advance_max = 0 then
      raise exception '% baru bisa diambil mulai %, setelah masa kerja % bulan.', v_type.name, app.fmt_date(v_saldo.eligible_from), v_set.leave_min_service_months;
    end if;
    v_available := case when v_advance then v_set.leave_advance_max - v_saldo.borrowed - v_saldo.borrow_pending else v_saldo.remaining - v_saldo.pending end;
    if v_days > v_available then
      raise exception '% tidak cukup. Diajukan % hari, tersedia % hari.', case when v_advance then 'Batas pinjam cuti' else 'Sisa cuti' end,
        replace(trim_scale(v_days)::text, '.', ','), replace(greatest(0, trim_scale(v_available))::text, '.', ',');
    end if;
  end if;

  insert into public.leave_requests (employee_id, leave_type, start_date, end_date, half_day_off, days, reason, attachment_path, is_advance, created_by)
  values (v_emp.id, v_type.code, p_start, p_end, case when v_type.attendance_status = 'setengah_hari' then p_half_day_off end,
          v_days, trim(p_reason), nullif(p_attachment, ''), v_advance, v_me.id)
  returning * into v_row;

  if p_approve and v_me.role = 'admin' and app.can_decide(v_emp.id) then
    perform public.decide_request('leave', v_row.id, true, '');
    select * into v_row from public.leave_requests where id = v_row.id;
  elsif v_advance then
    perform app.notify_hr(v_emp.id, 'Pengajuan Pinjam Cuti', v_emp.full_name || ', ' || app.fmt_range(p_start, p_end), '#/persetujuan');
  else
    perform app.notify_approvers(v_emp, 'Pengajuan ' || v_type.name, v_emp.full_name || ', ' || app.fmt_range(p_start, p_end), '#/persetujuan');
  end if;
  return v_row;
end
$$;

-- Form: lembur --------------------------------------------------------------------------------
create or replace function public.submit_overtime(
  p_date date, p_start time, p_end time, p_reason text, p_break_minutes integer default 0,
  p_employee uuid default null, p_approve boolean default false
)
returns public.overtime_requests language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_emp public.employees := app.request_target(v_me, p_employee);
  v_hours public.work_hours := app.hours_on(p_date);
  v_row public.overtime_requests;
  v_workday boolean;
  v_from timestamp; v_to timestamp; v_minutes integer;
begin
  if p_date is null or p_start is null or p_end is null then
    raise exception 'Isi tanggal, jam mulai, dan jam selesai lembur.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Tulis pekerjaan yang dilemburkan.';
  end if;
  if v_me.role <> 'admin' and (p_date < app.today() - 31 or p_date > app.today() + 31) then
    raise exception 'Lembur hanya bisa diajukan untuk 31 hari ke belakang atau ke depan.';
  end if;
  v_from := p_date + p_start;
  v_to := p_date + p_end + case when p_end <= p_start then interval '1 day' else interval '0' end;
  v_workday := app.is_workday(p_date);
  if v_workday and app.overlap_minutes(v_from, v_to, p_date + v_hours.work_start, p_date + v_hours.work_end) > 0 then
    raise exception 'Jam lembur bertabrakan dengan jam kerja % - %.', to_char(v_hours.work_start, 'HH24.MI'), to_char(v_hours.work_end, 'HH24.MI');
  end if;
  v_minutes := extract(epoch from v_to - v_from) / 60 - coalesce(p_break_minutes, 0);
  if v_minutes < 15 then
    raise exception 'Durasi lembur minimal 15 menit setelah dikurangi istirahat.';
  elsif v_minutes > 16 * 60 then
    raise exception 'Durasi lembur lebih dari 16 jam. Periksa lagi jam mulai dan selesai.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lembur:' || v_emp.id, 0));
  if exists (
    select 1 from public.overtime_requests r
    where r.employee_id = v_emp.id and r.status in ('pending', 'approved') and r.work_date between p_date - 1 and p_date + 1
      and app.overlap_minutes(v_from, v_to, r.work_date + r.start_time,
            r.work_date + r.end_time + case when r.end_time <= r.start_time then interval '1 day' else interval '0' end) > 0
  ) then
    raise exception 'Sudah ada pengajuan lembur pada jam tersebut.';
  end if;

  insert into public.overtime_requests (employee_id, work_date, start_time, end_time, break_minutes, hours, day_type, reason, created_by)
  values (v_emp.id, p_date, p_start, p_end, coalesce(p_break_minutes, 0), round(v_minutes / 60.0, 2),
          case when v_workday then 'weekday' else 'holiday' end, trim(p_reason), v_me.id)
  returning * into v_row;

  if p_approve and v_me.role = 'admin' and app.can_decide(v_emp.id) then
    perform public.decide_request('overtime', v_row.id, true, '');
    select * into v_row from public.overtime_requests where id = v_row.id;
  else
    perform app.notify_approvers(v_emp, 'Pengajuan Lembur',
      v_emp.full_name || ', ' || app.fmt_date(p_date) || ' (' || replace(trim_scale(v_row.hours)::text, '.', ',') || ' jam)', '#/persetujuan');
  end if;
  return v_row;
end
$$;

-- Form: koreksi absen ---------------------------------------------------------------------------
create or replace function public.submit_correction(p_date date, p_clock_in time, p_clock_out time, p_reason text)
returns public.attendance_corrections language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_row public.attendance_corrections;
  v_att public.attendance;
begin
  if p_date is null or p_date > app.today() then
    raise exception 'Koreksi hanya untuk hari ini atau hari yang sudah lewat.';
  elsif p_date < app.today() - 31 then
    raise exception 'Koreksi untuk tanggal lebih dari 31 hari lalu harus dicatat oleh HR.';
  elsif p_clock_in is null and p_clock_out is null then
    raise exception 'Isi jam masuk, jam pulang, atau keduanya.';
  elsif length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Tulis alasan koreksi.';
  end if;
  select * into v_att from public.attendance where employee_id = v_me.id and work_date = p_date;
  if p_clock_in is null and v_att.clock_in is null then
    raise exception 'Belum ada jam masuk pada tanggal itu. Isi jam masuknya juga.';
  end if;
  if exists (select 1 from public.attendance_corrections where employee_id = v_me.id and work_date = p_date and status = 'pending') then
    raise exception 'Koreksi untuk tanggal ini masih menunggu keputusan.';
  end if;
  insert into public.attendance_corrections (employee_id, work_date, clock_in, clock_out, reason)
  values (v_me.id, p_date, p_clock_in, p_clock_out, trim(p_reason))
  returning * into v_row;
  perform app.notify_approvers(v_me, 'Koreksi Absen', v_me.full_name || ', ' || app.fmt_date(p_date), '#/persetujuan');
  return v_row;
end
$$;

-- Setujui atau tolak ----------------------------------------------------------------------------------
create or replace function public.decide_request(p_kind text, p_id uuid, p_approve boolean, p_note text default '')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_status text := case when p_approve then 'approved' else 'rejected' end;
  v_note text := trim(coalesce(p_note, ''));
  v_employee uuid;
  v_title text;
  v_body text;
  v_advance boolean := false;
begin
  if not p_approve and length(v_note) < 3 then
    raise exception 'Tulis alasan penolakan supaya karyawan tahu.';
  end if;

  if p_kind = 'leave' then
    select r.employee_id, case when r.is_advance then 'Pinjam Cuti' else t.name end, app.fmt_range(r.start_date, r.end_date), r.is_advance
    into v_employee, v_title, v_body, v_advance
    from public.leave_requests r join public.leave_types t on t.code = r.leave_type
    where r.id = p_id and r.status = 'pending' for update of r;
  elsif p_kind = 'overtime' then
    select r.employee_id, 'Lembur', app.fmt_date(r.work_date) into v_employee, v_title, v_body
    from public.overtime_requests r where r.id = p_id and r.status = 'pending' for update;
  elsif p_kind = 'correction' then
    select r.employee_id, 'Koreksi Absen', app.fmt_date(r.work_date) into v_employee, v_title, v_body
    from public.attendance_corrections r where r.id = p_id and r.status = 'pending' for update;
  end if;
  if v_employee is null then
    raise exception 'Pengajuan ini sudah diputuskan atau dibatalkan.';
  elsif v_advance and v_me.role <> 'admin' then
    raise exception 'Pinjam cuti hanya bisa diputuskan oleh HR.' using errcode = '42501';
  elsif not app.can_decide(v_employee) then
    raise exception 'Anda tidak berhak memutuskan pengajuan ini.' using errcode = '42501';
  end if;

  if p_kind = 'leave' then
    update public.leave_requests set status = v_status, decided_by = v_me.id, decided_at = now(), decision_note = v_note where id = p_id;
    if p_approve then perform app.apply_leave(p_id); end if;
  elsif p_kind = 'overtime' then
    update public.overtime_requests set status = v_status, decided_by = v_me.id, decided_at = now(), decision_note = v_note where id = p_id;
  else
    update public.attendance_corrections set status = v_status, decided_by = v_me.id, decided_at = now(), decision_note = v_note where id = p_id;
    if p_approve then perform app.apply_correction(p_id); end if;
  end if;

  if v_employee <> v_me.id then
    perform app.notify(v_employee, v_title || case when p_approve then ' Disetujui' else ' Ditolak' end,
      v_body || case when v_note <> '' then '. ' || v_note else '' end, '#/pengajuan/' || p_kind || '/' || p_id);
  end if;
end
$$;

-- Batalkan: karyawan untuk yang masih menunggu atau yang belum dimulai; HR kapan saja -------------------
create or replace function public.cancel_request(p_kind text, p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_employee uuid; v_status text; v_date date; v_period uuid;
begin
  if p_kind = 'leave' then
    select employee_id, status, start_date into v_employee, v_status, v_date from public.leave_requests where id = p_id for update;
  elsif p_kind = 'overtime' then
    select employee_id, status, work_date, period_id into v_employee, v_status, v_date, v_period from public.overtime_requests where id = p_id for update;
  elsif p_kind = 'correction' then
    select employee_id, status, work_date into v_employee, v_status, v_date from public.attendance_corrections where id = p_id for update;
  end if;

  if v_employee is null or (v_employee <> v_me.id and v_me.role <> 'admin') then
    raise exception 'Pengajuan tidak ditemukan.' using errcode = '42501';
  elsif v_status not in ('pending', 'approved') then
    raise exception 'Pengajuan ini sudah ditolak atau dibatalkan.';
  elsif v_status = 'approved' and p_kind = 'correction' then
    raise exception 'Koreksi yang sudah disetujui tidak bisa dibatalkan. Ajukan koreksi baru.';
  elsif v_status = 'approved' and v_me.role <> 'admin' and v_date <= app.today() then
    raise exception 'Pengajuan yang sudah berjalan hanya bisa dibatalkan oleh HR.';
  elsif v_period is not null then
    raise exception 'Lembur ini sudah masuk slip gaji yang ditutup.';
  end if;

  if p_kind = 'leave' then
    if v_status = 'approved' then perform app.revert_leave(p_id); end if;
    update public.leave_requests set status = 'cancelled' where id = p_id;
  elsif p_kind = 'overtime' then
    update public.overtime_requests set status = 'cancelled' where id = p_id;
  else
    update public.attendance_corrections set status = 'cancelled' where id = p_id;
  end if;

  if v_employee <> v_me.id then
    perform app.notify(v_employee, 'Pengajuan Dibatalkan HR', app.fmt_date(v_date), '#/pengajuan/' || p_kind || '/' || p_id);
  elsif v_status = 'approved' then
    perform app.notify_approvers(v_me, 'Pengajuan Dibatalkan', v_me.full_name || ', ' || app.fmt_date(v_date), '#/pengajuan/' || p_kind || '/' || p_id);
  end if;
end
$$;

-- HR mencatat kehadiran, termasuk Alfa, untuk satu atau banyak karyawan --------------------------------------
create or replace function public.save_attendance(
  p_employees uuid[], p_from date, p_to date, p_kind text,
  p_clock_in time default null, p_clock_out time default null, p_half_day_off text default null, p_notes text default '',
  p_by_schedule boolean default false
)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_type public.leave_types;
  v_status text := p_kind;
  v_with_clock boolean;
  v_tz text := (select s.timezone from public.company_settings s where s.id = 1);
  v_count integer;
begin
  perform app.require_admin();
  if coalesce(cardinality(p_employees), 0) = 0 then
    raise exception 'Pilih minimal satu karyawan.';
  elsif p_from is null or p_to is null or p_to < p_from then
    raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  elsif p_to > p_from + 100 then
    raise exception 'Rentang tanggal paling panjang 100 hari.';
  end if;
  if p_kind not in ('hadir', 'alfa') then
    select * into v_type from public.leave_types where code = p_kind;
    if v_type.code is null then
      raise exception 'Status kehadiran tidak dikenal.';
    end if;
    v_status := v_type.attendance_status;
  end if;
  if p_kind = 'hadir' and p_clock_in is null and not p_by_schedule then
    raise exception 'Isi jam masuk untuk status Hadir.';
  elsif p_kind = 'hadir' and p_from > app.today() then
    raise exception 'Status Hadir tidak bisa dicatat untuk tanggal yang belum lewat.';
  elsif v_status = 'setengah_hari' and p_half_day_off is null then
    raise exception 'Pilih tidak masuk pagi atau siang.';
  end if;
  v_with_clock := v_status in ('hadir', 'setengah_hari', 'dinas', 'training');

  insert into public.attendance (employee_id, work_date, status, leave_type, request_id, half_day_off, clock_in, clock_out, source, notes)
  select e.id, d.work_date, v_status, v_type.code, null, case when v_status = 'setengah_hari' then p_half_day_off end,
         case when v_with_clock then (d.work_date + c.time_in) at time zone v_tz end,
         case when v_with_clock and c.time_in is not null then
           (d.work_date + c.time_out + case when c.time_out <= c.time_in then interval '1 day' else interval '0' end) at time zone v_tz
         end,
         'hr', trim(coalesce(p_notes, ''))
  from public.employees e
  cross join lateral (
    select w as work_date from app.workdays(p_from, p_to) w
    union
    select p_from where p_from = p_to and p_kind = 'hadir'
  ) d
  cross join lateral app.hours_on(d.work_date) h
  cross join lateral (
    select case when not p_by_schedule then p_clock_in
                when v_status = 'setengah_hari' and p_half_day_off = 'pagi' then coalesce(h.lunch_end, h.work_start + (h.work_end - h.work_start) / 2)
                else h.work_start end as time_in,
           case when not p_by_schedule then p_clock_out
                when v_status = 'setengah_hari' and p_half_day_off = 'siang' then coalesce(h.lunch_start, h.work_start + (h.work_end - h.work_start) / 2)
                else h.work_end end as time_out
  ) c
  where e.id = any (p_employees) and d.work_date >= e.join_date
  on conflict (employee_id, work_date) do update
    set status = excluded.status, leave_type = excluded.leave_type, request_id = null, half_day_off = excluded.half_day_off,
        clock_in = excluded.clock_in, clock_out = excluded.clock_out, source = 'hr', notes = excluded.notes;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Tidak ada yang dicatat. Tanggal yang dipilih bukan hari kerja atau sebelum tanggal masuk karyawan.';
  end if;
  return v_count;
end
$$;

-- Hari kerja tanpa catatan apa pun (calon Alfa) ------------------------------------------------------------------
create or replace function app.missing_days(p_from date, p_to date)
returns table (employee_id uuid, work_date date) language sql stable security definer set search_path = '' as $$
  select e.id, d
  from app.workdays(p_from, p_to) d
  join public.employees e on d between e.join_date and coalesce(e.resign_date, d)
  where (e.status = 'active' or e.resign_date >= p_from)
    and not exists (select 1 from public.attendance a where a.employee_id = e.id and a.work_date = d)
    and not exists (select 1 from public.leave_requests r where r.employee_id = e.id and r.status = 'pending' and d between r.start_date and r.end_date)
    and not exists (select 1 from public.attendance_corrections c where c.employee_id = e.id and c.status = 'pending' and c.work_date = d)
$$;

create or replace function public.missing_attendance(p_from date, p_to date)
returns table (employee_id uuid, dates date[]) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return query
    select m.employee_id, array_agg(m.work_date order by m.work_date)
    from app.missing_days(p_from, least(p_to, app.today() - 1)) m
    group by 1;
end
$$;

create or replace function public.mark_absent(p_from date, p_to date, p_employees uuid[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform app.require_admin();
  insert into public.attendance (employee_id, work_date, status, source, notes)
  select m.employee_id, m.work_date, 'alfa', 'hr', 'Tanpa keterangan'
  from app.missing_days(p_from, least(p_to, app.today() - 1)) m
  where m.employee_id = any (p_employees)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- Tugas malam (opsional, dinyalakan di Pengaturan): tandai Alfa untuk yang punya akun aktif
create or replace function app.nightly()
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.attendance (employee_id, work_date, status, source, notes)
  select m.employee_id, m.work_date, 'alfa', 'sistem', 'Tanpa keterangan'
  from public.company_settings s
  cross join lateral app.missing_days(
    greatest(s.auto_mark_since, app.today() - 7),
    app.today() - case when (now() at time zone s.timezone)::time > (app.hours_on(app.today())).work_end + interval '3 hours' then 0 else 1 end
  ) m
  join public.employees e on e.id = m.employee_id and e.user_id is not null
  where s.id = 1 and s.auto_mark_absent
  on conflict do nothing
$$;

-- Rekap kehadiran per karyawan ------------------------------------------------------------------------------------------
create or replace function public.attendance_summary(p_from date, p_to date)
returns table (
  employee_id uuid, workdays integer, period_workdays integer, hadir integer, setengah_hari integer, izin integer, sakit integer,
  cuti integer, cuti_khusus integer, cuti_pengganti integer, dinas integer, training integer, alfa integer, cuti_bersama integer,
  late_count integer, late_minutes integer, early_count integer, early_minutes integer, work_minutes integer,
  missing_days integer, open_days integer, unpaid_days integer, premium_void text[]
)
language sql stable security invoker set search_path = '' as $$
  with cal as (select w as work_date from app.workdays(p_from, p_to) w),
  agg as (
    select a.employee_id,
      count(*) filter (where a.status = 'hadir')::int as hadir,
      count(*) filter (where a.status = 'setengah_hari')::int as setengah_hari,
      count(*) filter (where a.status = 'izin')::int as izin,
      count(*) filter (where a.status = 'sakit')::int as sakit,
      count(*) filter (where a.status = 'cuti')::int as cuti,
      count(*) filter (where a.status = 'cuti_khusus')::int as cuti_khusus,
      count(*) filter (where a.status = 'cuti_pengganti')::int as cuti_pengganti,
      count(*) filter (where a.status = 'dinas')::int as dinas,
      count(*) filter (where a.status = 'training')::int as training,
      count(*) filter (where a.status = 'alfa')::int as alfa,
      count(*) filter (where a.late_minutes > 0)::int as late_count,
      coalesce(sum(a.late_minutes), 0)::int as late_minutes,
      count(*) filter (where a.early_leave_minutes > 0)::int as early_count,
      coalesce(sum(a.early_leave_minutes), 0)::int as early_minutes,
      coalesce(sum(a.work_minutes), 0)::int as work_minutes,
      count(*) filter (where a.is_workday)::int as recorded,
      count(*) filter (where a.clock_in is not null and a.clock_out is null and a.work_date < app.today())::int as open_days,
      count(*) filter (where a.is_workday and (a.status = 'alfa' or t.deduct_salary))::int as unpaid_days,
      array_remove(array_agg(distinct t.name) filter (where t.voids_premium), null) as premium_void
    from public.attendance a
    left join public.leave_types t on t.code = a.leave_type
    where a.work_date between p_from and p_to
    group by 1
  )
  select e.id, w.total, (select count(*)::int from cal), coalesce(a.hadir, 0), coalesce(a.setengah_hari, 0), coalesce(a.izin, 0), coalesce(a.sakit, 0),
    coalesce(a.cuti, 0), coalesce(a.cuti_khusus, 0), coalesce(a.cuti_pengganti, 0), coalesce(a.dinas, 0), coalesce(a.training, 0), coalesce(a.alfa, 0),
    (select count(*)::int from public.holidays h where h.kind = 'cuti_bersama' and h.is_off and h.holiday_date between greatest(p_from, e.join_date) and p_to),
    coalesce(a.late_count, 0), coalesce(a.late_minutes, 0), coalesce(a.early_count, 0), coalesce(a.early_minutes, 0), coalesce(a.work_minutes, 0),
    greatest(0, w.elapsed - coalesce(a.recorded, 0)), coalesce(a.open_days, 0), coalesce(a.unpaid_days, 0), coalesce(a.premium_void, '{}')
  from public.employees e
  cross join lateral (
    select count(*)::int as total, count(*) filter (where cal.work_date < app.today())::int as elapsed
    from cal where cal.work_date between e.join_date and coalesce(e.resign_date, p_to)
  ) w
  left join agg a on a.employee_id = e.id
  where e.join_date <= p_to and (e.status = 'active' or e.resign_date >= p_from)
$$;

-- Matriks bulanan: satu baris per karyawan, isi {tanggal: [status, telat, masuk, pulang]}
create or replace function public.attendance_matrix(p_from date, p_to date)
returns table (employee_id uuid, days jsonb) language sql stable security invoker set search_path = '' as $$
  select a.employee_id, jsonb_object_agg(a.work_date, jsonb_build_array(a.status, a.late_minutes, a.clock_in, a.clock_out))
  from public.attendance a
  where a.work_date between p_from and p_to
  group by 1
$$;

-- Ringkasan harian untuk grafik dasbor HR
create or replace function public.daily_stats(p_from date, p_to date)
returns table (work_date date, present integer, late integer, away integer, absent integer)
language sql stable security invoker set search_path = '' as $$
  select d, count(a.id) filter (where a.status in ('hadir', 'setengah_hari', 'dinas', 'training'))::int,
    count(a.id) filter (where a.late_minutes > 0)::int,
    count(a.id) filter (where a.status in ('izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti'))::int,
    count(a.id) filter (where a.status = 'alfa')::int
  from app.workdays(p_from, p_to) d
  left join public.attendance a on a.work_date = d
  group by d order by d
$$;

-- Jadwal kerja: simpan dan hapus ----------------------------------------------------------------------------------------------
--  Absensi pada tanggal yang jadwalnya berubah langsung dihitung ulang.
create or replace function app.recompute_attendance(p_from date, p_to date)
returns void language sql volatile security definer set search_path = '' as $$
  update public.attendance set updated_at = now() where work_date between p_from and coalesce(p_to, 'infinity')
$$;

create or replace function public.save_schedule(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_start date := (p ->> 'start_date')::date;
  v_end date := nullif(p ->> 'end_date', '')::date;
  v_old public.work_schedules;
  v_clash public.work_schedules;
  v_until date;
begin
  perform app.require_admin();
  if v_start is null then
    raise exception 'Isi tanggal mulai berlakunya jadwal.';
  elsif v_end < v_start then
    raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  elsif length(trim(coalesce(p ->> 'name', ''))) = 0 then
    raise exception 'Isi nama jadwalnya.';
  elsif jsonb_typeof(p -> 'days') is distinct from 'object' or p -> 'days' = '{}'::jsonb then
    raise exception 'Pilih minimal satu hari kerja.';
  end if;

  if v_end is null then
    -- Jadwal biasa: tanggal mulai yang sama memperbarui jadwal itu, tanggal lain membuat versi baru
    select * into v_old from public.work_schedules where end_date is null and start_date = v_start;
    v_until := (select min(w.start_date) - 1 from public.work_schedules w where w.end_date is null and w.start_date > v_start);
  else
    select * into v_old from public.work_schedules where id = v_id and end_date is not null;
    select * into v_clash from public.work_schedules w
    where w.end_date is not null and w.id is distinct from v_old.id and w.start_date <= v_end and w.end_date >= v_start limit 1;
    if v_clash.id is not null then
      raise exception 'Tanggalnya bertabrakan dengan jadwal % (%).', v_clash.name, app.fmt_range(v_clash.start_date, v_clash.end_date);
    end if;
    v_until := greatest(v_end, v_old.end_date);
  end if;

  v_id := coalesce(v_old.id, gen_random_uuid());
  insert into public.work_schedules (id, name, start_date, end_date, water_breaks, water_break_minutes)
  values (v_id, trim(p ->> 'name'), v_start, v_end, array(select x::time from jsonb_array_elements_text(coalesce(p -> 'water_breaks', '[]'::jsonb)) x order by 1),
          coalesce((p ->> 'water_break_minutes')::smallint, 15))
  on conflict (id) do update
    set name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date,
        water_breaks = excluded.water_breaks, water_break_minutes = excluded.water_break_minutes, updated_at = now();

  delete from public.work_hours where schedule_id = v_id and not p -> 'days' ? weekday::text;
  insert into public.work_hours (schedule_id, weekday, work_start, lunch_start, lunch_end, work_end)
  select v_id, d.key::smallint, (d.value ->> 'work_start')::time, nullif(d.value ->> 'lunch_start', '')::time, nullif(d.value ->> 'lunch_end', '')::time, (d.value ->> 'work_end')::time
  from jsonb_each(p -> 'days') d
  on conflict (schedule_id, weekday) do update
    set work_start = excluded.work_start, lunch_start = excluded.lunch_start, lunch_end = excluded.lunch_end, work_end = excluded.work_end;

  perform app.recompute_attendance(least(v_start, v_old.start_date), v_until);
  return v_id;
end
$$;

create or replace function public.delete_schedule(p_schedule uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.work_schedules;
begin
  perform app.require_admin();
  select * into v_old from public.work_schedules where id = p_schedule;
  if v_old.id is null then
    return;
  elsif v_old.end_date is null and not exists (select 1 from public.work_schedules w where w.end_date is null and w.start_date < v_old.start_date) then
    raise exception 'Jadwal biasa yang pertama tidak bisa dihapus.';
  end if;
  delete from public.work_schedules where id = p_schedule;
  perform app.recompute_attendance(v_old.start_date, v_old.end_date);
end
$$;

-- Data karyawan: simpan, impor, hapus -----------------------------------------------------------------------------------------
create or replace function app.upsert_employee(p jsonb, p_merge boolean)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.employees;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_dept uuid;
  v_email text;
  v_det jsonb := coalesce(p -> 'details', '{}'::jsonb);
  v_sal jsonb := coalesce(p -> 'salary', '{}'::jsonb);
begin
  if v_id is not null then
    select * into v_old from public.employees where id = v_id for update;
  elsif p_merge then
    select * into v_old from public.employees where lower(employee_no) = lower(trim(p ->> 'employee_no')) for update;
  end if;
  v_id := v_old.id;

  -- Mode gabung (impor): kolom yang dikosongkan mengikuti data lama.
  if p_merge and v_id is not null then
    p := to_jsonb(v_old) || jsonb_build_object('department', (select d.name from public.departments d where d.id = v_old.department_id)) || p;
    v_det := (select to_jsonb(d) from public.employee_details d where d.employee_id = v_id) || v_det;
    v_sal := (select to_jsonb(d) from public.employee_salaries d where d.employee_id = v_id) || v_sal;
  end if;

  if coalesce(trim(p ->> 'employee_no'), '') = '' or coalesce(trim(p ->> 'full_name'), '') = '' then
    raise exception 'ID Karyawan dan nama lengkap wajib diisi.';
  end if;
  v_email := nullif(lower(trim(p ->> 'email')), '');
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Format email % belum benar.', v_email;
  end if;
  if v_old.user_id is not null and v_email is distinct from v_old.email then
    raise exception 'Email % dipakai untuk masuk ke aplikasi. Reset akses karyawan ini dulu sebelum mengganti emailnya.', v_old.email;
  end if;
  if v_old.role = 'admin' and v_old.status = 'active'
     and (coalesce(p ->> 'role', 'employee') <> 'admin' or coalesce(p ->> 'status', 'active') <> 'active')
     and not exists (select 1 from public.employees where role = 'admin' and status = 'active' and user_id is not null and id <> v_old.id) then
    raise exception 'Harus ada minimal satu HR aktif. Jadikan karyawan lain HR dulu.';
  end if;
  if coalesce(p ->> 'status', 'active') = 'inactive' and coalesce(p ->> 'resign_date', '') = '' then
    raise exception 'Isi tanggal keluar untuk karyawan nonaktif.';
  end if;

  if coalesce(trim(p ->> 'department'), '') <> '' then
    insert into public.departments (name) values (trim(p ->> 'department')) on conflict (lower(name)) do nothing;
    select d.id into v_dept from public.departments d where lower(d.name) = lower(trim(p ->> 'department'));
  end if;

  begin
    if v_id is null then
      insert into public.employees (employee_no, full_name) values (trim(p ->> 'employee_no'), trim(p ->> 'full_name')) returning id into v_id;
      insert into public.employee_details (employee_id) values (v_id);
      insert into public.employee_salaries (employee_id) values (v_id);
    end if;
    update public.employees set
      employee_no = trim(p ->> 'employee_no'),
      full_name = trim(p ->> 'full_name'),
      email = v_email,
      phone = trim(coalesce(p ->> 'phone', '')),
      role = coalesce(nullif(p ->> 'role', ''), 'employee'),
      department_id = v_dept,
      position = trim(coalesce(p ->> 'position', '')),
      employment_type = coalesce(nullif(p ->> 'employment_type', ''), 'tetap'),
      join_date = coalesce(nullif(p ->> 'join_date', '')::date, app.today()),
      contract_end_date = nullif(p ->> 'contract_end_date', '')::date,
      status = coalesce(nullif(p ->> 'status', ''), 'active'),
      resign_date = case when p ->> 'status' = 'inactive' then nullif(p ->> 'resign_date', '')::date end,
      leave_quota = coalesce(nullif(p ->> 'leave_quota', '')::smallint, (select s.annual_leave_quota from public.company_settings s where s.id = 1))
    where id = v_id;
  exception when unique_violation then
    if exists (select 1 from public.employees where lower(employee_no) = lower(trim(p ->> 'employee_no')) and id is distinct from v_old.id) then
      raise exception 'ID Karyawan % sudah dipakai.', trim(p ->> 'employee_no');
    end if;
    raise exception 'Email % sudah dipakai karyawan lain.', v_email;
  end;

  update public.employee_details set
    gender = nullif(v_det ->> 'gender', ''),
    birth_place = trim(coalesce(v_det ->> 'birth_place', '')),
    birth_date = nullif(v_det ->> 'birth_date', '')::date,
    address = trim(coalesce(v_det ->> 'address', '')),
    nik = trim(coalesce(v_det ->> 'nik', '')),
    npwp = trim(coalesce(v_det ->> 'npwp', '')),
    ptkp_status = coalesce(nullif(v_det ->> 'ptkp_status', ''), 'TK/0'),
    bpjs_health_no = trim(coalesce(v_det ->> 'bpjs_health_no', '')),
    bpjs_employment_no = trim(coalesce(v_det ->> 'bpjs_employment_no', '')),
    bpjs_health_enrolled = coalesce((v_det ->> 'bpjs_health_enrolled')::boolean, true),
    bpjs_jht_enrolled = coalesce((v_det ->> 'bpjs_jht_enrolled')::boolean, true),
    bpjs_jp_enrolled = coalesce((v_det ->> 'bpjs_jp_enrolled')::boolean, true),
    bank_name = trim(coalesce(v_det ->> 'bank_name', '')),
    bank_account_no = trim(coalesce(v_det ->> 'bank_account_no', '')),
    bank_account_name = trim(coalesce(v_det ->> 'bank_account_name', '')),
    emergency_name = trim(coalesce(v_det ->> 'emergency_name', '')),
    emergency_phone = trim(coalesce(v_det ->> 'emergency_phone', ''))
  where employee_id = v_id;

  update public.employee_salaries set
    basic_salary = coalesce(nullif(v_sal ->> 'basic_salary', '')::numeric, 0),
    position_allowance = coalesce(nullif(v_sal ->> 'position_allowance', '')::numeric, 0),
    performance = coalesce(nullif(v_sal ->> 'performance', '')::numeric, 0),
    housing = coalesce(nullif(v_sal ->> 'housing', '')::numeric, 0),
    meal = coalesce(nullif(v_sal ->> 'meal', '')::numeric, 0),
    attendance_premium = coalesce(nullif(v_sal ->> 'attendance_premium', '')::numeric, 0),
    service = coalesce(nullif(v_sal ->> 'service', '')::numeric, 0)
  where employee_id = v_id;
  return v_id;
end
$$;

create or replace function public.save_employee(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return app.upsert_employee(p, false);
end
$$;

-- Impor massal: semua baris tersimpan, atau tidak sama sekali
create or replace function public.import_employees(p_rows jsonb)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row jsonb;
  v_no bigint;
begin
  perform app.require_admin();
  for v_row, v_no in select value, ordinality from jsonb_array_elements(p_rows) with ordinality loop
    begin
      perform app.upsert_employee(v_row, true);
    exception when others then
      raise exception 'Baris %: %', coalesce(v_row ->> 'row', v_no::text), sqlerrm;
    end;
  end loop;
  return jsonb_array_length(p_rows);
end
$$;

create or replace function public.delete_employee(p_employee uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.require_admin();
begin
  if p_employee = v_me.id then
    raise exception 'Data Anda sendiri tidak bisa dihapus.';
  elsif exists (select 1 from public.attendance where employee_id = p_employee)
     or exists (select 1 from public.payslips where employee_id = p_employee) then
    raise exception 'Karyawan ini sudah punya riwayat absensi atau gaji. Ubah statusnya menjadi Nonaktif supaya riwayatnya tetap tersimpan.';
  end if;
  perform app.remove_login(p_employee);
  delete from public.employees where id = p_employee;
end
$$;

-- Informasi: semua orang boleh menulis, yang bukan HR tampil setelah disetujui HR ------------------------------------------------
-- Nama dan bagian penulis. Lewat fungsi karena karyawan tidak bisa membaca data karyawan lain.
create or replace function app.person_json(p_employee uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'department', d.name, 'position', e.position, 'role', e.role)
  from public.employees e left join public.departments d on d.id = e.department_id
  where e.id = p_employee
$$;

create or replace function app.post_json(p public.posts, p_me uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'category', p.category, 'title', p.title, 'status', p.status, 'pinned', p.pinned, 'comments_open', p.comments_open,
    'excerpt', left(regexp_replace(p.body, '\s+', ' ', 'g'), 260), 'attached', jsonb_array_length(p.files),
    'published_at', p.published_at, 'edited_at', p.edited_at, 'created_at', p.created_at,
    'comments', (select count(*) from public.post_comments c where c.post_id = p.id),
    -- Tulisan sebelum karyawan ini terdaftar tidak dianggap belum dibaca
    'read', p.author_id = p_me or exists (select 1 from public.post_reads r where r.post_id = p.id and r.employee_id = p_me)
            or p.published_at <= (select e.created_at from public.employees e where e.id = p_me),
    'author', app.person_json(p.author_id)
  )
$$;

-- p_scope: 'published' yang sudah tampil, 'pending' yang menunggu HR, 'mine' tulisan sendiri
create or replace function public.post_feed(
  p_scope text default 'published', p_category text default null, p_search text default '', p_limit integer default 20
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_find text := '%' || regexp_replace(trim(coalesce(p_search, '')), '([%_\\])', '\\\1', 'g') || '%';
begin
  if p_scope = 'pending' then
    perform app.require_admin();
  end if;
  return (
    with found as (
      select p.id, case when p_scope = 'published' then p.pinned end as top, coalesce(p.published_at, p.created_at) as at
      from public.posts p
      where case p_scope when 'mine' then p.author_id = v_me.id when 'pending' then p.status = 'pending' else p.status = 'published' end
        and (p_category is null or p.category = p_category)
        and (p.title ilike v_find or p.body ilike v_find)
    ), page as (
      select f.* from found f order by f.top desc, f.at desc limit least(p_limit, 200)
    )
    select jsonb_build_object(
      'total', (select count(*) from found),
      'rows', coalesce((select jsonb_agg(app.post_json(p, v_me.id) order by g.top desc, g.at desc) from page g join public.posts p on p.id = g.id), '[]'::jsonb)
    )
  );
end
$$;

-- Buka satu tulisan beserta komentarnya, sekaligus menandainya sudah dibaca
create or replace function public.open_post(p_post uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  p public.posts;
begin
  select * into p from public.posts where id = p_post;
  if p.id is null or not (p.status = 'published' or p.author_id = v_me.id or v_me.role = 'admin') then
    return null;
  end if;
  if p.status = 'published' and p.author_id <> v_me.id then
    insert into public.post_reads (post_id, employee_id) values (p.id, v_me.id) on conflict do nothing;
  end if;
  update public.notifications set read_at = now() where employee_id = v_me.id and link = '#/informasi/' || p.id and read_at is null;
  return app.post_json(p, v_me.id) || jsonb_build_object(
    'body', p.body, 'files', p.files, 'decision_note', p.decision_note,
    'thread', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'files', c.files, 'created_at', c.created_at, 'author', app.person_json(c.author_id)) order by c.created_at), '[]'::jsonb)
               from public.post_comments c where c.post_id = p.id),
    -- Hanya HR yang melihat siapa saja yang belum membaca
    'readers', case when v_me.role = 'admin' and p.status = 'published' then (
      select jsonb_build_object('total', count(*), 'read', count(*) filter (where x.done), 'missing', coalesce(jsonb_agg(x.full_name order by x.full_name) filter (where not x.done), '[]'::jsonb))
      from (
        select e.full_name, exists (select 1 from public.post_reads r where r.post_id = p.id and r.employee_id = e.id) as done
        from public.employees e where e.status = 'active' and e.user_id is not null and e.id <> p.author_id
      ) x
    ) end
  );
end
$$;

-- Tulisan tampil: beri tahu semua karyawan yang punya akun
create or replace function app.announce_post(p public.posts, p_except uuid)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (employee_id, title, body, link)
  select e.id, 'Informasi Baru', p.title, '#/informasi/' || p.id
  from public.employees e
  where e.status = 'active' and e.user_id is not null and e.id <> p.author_id and e.id <> p_except
$$;

-- Periksa daftar lampiran. File baru harus ada di folder pengirimnya; yang sudah ada di tulisan itu boleh dipertahankan.
create or replace function app.clean_files(p_files jsonb, p_me uuid, p_old jsonb default '[]')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_list jsonb := '[]';
  f jsonb;
begin
  if p_files is null or jsonb_typeof(p_files) = 'null' then
    return v_list;
  elsif jsonb_typeof(p_files) <> 'array' then
    raise exception 'Lampiran tidak sesuai.';
  elsif jsonb_array_length(p_files) > 5 then
    raise exception 'Lampiran paling banyak 5 file.';
  end if;
  for f in select x from jsonb_array_elements(p_files) x loop
    if (f ->> 'path' like 'informasi/' || p_me || '/%' or coalesce(p_old, '[]') @> jsonb_build_array(jsonb_build_object('path', f -> 'path'))) is not true then
      raise exception 'Lampiran tidak sesuai.';
    end if;
    v_list := v_list || jsonb_build_object('path', f ->> 'path', 'name', left(coalesce(nullif(trim(f ->> 'name'), ''), 'Lampiran'), 120), 'size', coalesce((f ->> 'size')::numeric::bigint, 0));
  end loop;
  return v_list;
end
$$;

create or replace function public.save_post(p jsonb)
returns public.posts language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_admin boolean := v_me.role = 'admin';
  v_old public.posts;
  v_row public.posts;
  v_files jsonb;
begin
  if length(trim(coalesce(p ->> 'title', ''))) not between 3 and 120 then
    raise exception 'Tulis judul 3 sampai 120 huruf.';
  elsif length(trim(coalesce(p ->> 'body', ''))) not between 3 and 5000 then
    raise exception 'Tulis isi informasi 3 sampai 5.000 huruf.';
  end if;

  if p ->> 'id' is not null then
    select * into v_old from public.posts where id = (p ->> 'id')::uuid for update;
    if v_old.id is null or not (v_admin or (v_old.author_id = v_me.id and v_old.status <> 'published')) then
      raise exception 'Tulisan ini tidak bisa Anda ubah.' using errcode = '42501';
    end if;
  elsif not v_admin and (select count(*) from public.posts where author_id = v_me.id and status = 'pending') >= 5 then
    raise exception 'Masih ada 5 tulisan Anda yang menunggu persetujuan HR. Tunggu keputusannya dulu.';
  end if;
  v_files := app.clean_files(p -> 'files', v_me.id, v_old.files);

  if v_old.id is null then
    insert into public.posts (author_id, category, title, body, files, comments_open, status, published_at)
    values (v_me.id, coalesce(p ->> 'category', 'umum'), trim(p ->> 'title'), trim(p ->> 'body'), v_files, coalesce((p ->> 'comments_open')::boolean, true),
            case when v_admin then 'published' else 'pending' end, case when v_admin then now() end)
    returning * into v_row;
  else
    update public.posts
    set category = coalesce(p ->> 'category', category), title = trim(p ->> 'title'), body = trim(p ->> 'body'), files = v_files,
        comments_open = coalesce((p ->> 'comments_open')::boolean, comments_open),
        edited_at = case when status = 'published' then now() end,
        -- Penulis memperbaiki tulisan yang ditolak: masuk antrean persetujuan lagi
        status = case when v_admin then status else 'pending' end,
        decision_note = case when v_admin then decision_note else '' end
    where id = v_old.id
    returning * into v_row;
  end if;

  if v_old.id is null and v_admin then
    perform app.announce_post(v_row, v_me.id);
  elsif not v_admin and v_old.status is distinct from 'pending' then
    perform app.notify_hr(v_me.id, 'Informasi Menunggu Persetujuan', v_me.full_name || ', ' || v_row.title, '#/informasi/' || v_row.id);
  end if;
  return v_row;
end
$$;

create or replace function public.decide_post(p_post uuid, p_approve boolean, p_note text default '')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.require_admin();
  v_note text := trim(coalesce(p_note, ''));
  v_row public.posts;
begin
  if not p_approve and length(v_note) < 3 then
    raise exception 'Tulis alasan penolakan supaya penulisnya tahu.';
  end if;
  update public.posts
  set status = case when p_approve then 'published' else 'rejected' end, published_at = case when p_approve then now() end,
      decided_by = v_me.id, decided_at = now(), decision_note = v_note
  where id = p_post and status = 'pending'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Tulisan ini sudah diputuskan atau dihapus.';
  end if;
  update public.notifications set read_at = now() where link = '#/informasi/' || p_post and read_at is null;
  if v_row.author_id <> v_me.id then
    perform app.notify(v_row.author_id, case when p_approve then 'Informasi Anda Sudah Tampil' else 'Informasi Ditolak' end,
      v_row.title || case when v_note <> '' then '. ' || v_note else '' end, '#/informasi/' || p_post);
  end if;
  if p_approve then
    perform app.announce_post(v_row, v_me.id);
  end if;
end
$$;

-- Sematkan di atas, atau tutup komentarnya
create or replace function public.set_post(p_post uuid, p_pinned boolean default null, p_comments_open boolean default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.posts set pinned = coalesce(p_pinned, pinned), comments_open = coalesce(p_comments_open, comments_open) where id = p_post;
end
$$;

create or replace function public.delete_post(p_post uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  delete from public.posts where id = p_post and (v_me.role = 'admin' or (author_id = v_me.id and status <> 'published'));
  if not found then
    raise exception 'Tulisan ini tidak bisa Anda hapus.' using errcode = '42501';
  end if;
  delete from public.notifications where link = '#/informasi/' || p_post;
end
$$;

create or replace function public.add_comment(p_post uuid, p_body text, p_files jsonb default '[]')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_post public.posts;
  v_body text := trim(coalesce(p_body, ''));
  v_files jsonb := app.clean_files(p_files, v_me.id);
  v_link text := '#/informasi/' || p_post;
begin
  if v_body = '' and jsonb_array_length(v_files) = 0 then
    raise exception 'Tulis komentar, atau sertakan foto atau PDF.';
  elsif length(v_body) > 1000 then
    raise exception 'Komentar paling panjang 1.000 huruf.';
  end if;
  select * into v_post from public.posts where id = p_post and status = 'published';
  if v_post.id is null then
    raise exception 'Informasi ini sudah tidak tampil.';
  elsif not v_post.comments_open then
    raise exception 'Komentar untuk informasi ini sudah ditutup.';
  end if;
  insert into public.post_comments (post_id, author_id, body, files) values (p_post, v_me.id, v_body, v_files);
  -- Beberapa komentar beruntun cukup satu pemberitahuan sampai penulisnya membuka
  if v_post.author_id <> v_me.id and not exists (
    select 1 from public.notifications n where n.employee_id = v_post.author_id and n.link = v_link and n.read_at is null
  ) then
    perform app.notify(v_post.author_id, 'Komentar Baru', v_me.full_name || ' di ' || v_post.title, v_link);
  end if;
end
$$;

create or replace function public.delete_comment(p_comment uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  delete from public.post_comments where id = p_comment and (v_me.role = 'admin' or author_id = v_me.id);
  if not found then
    raise exception 'Komentar ini tidak bisa Anda hapus.' using errcode = '42501';
  end if;
end
$$;

-- Lampiran tulisan dan komentarnya terbaca semua karyawan begitu tulisannya tampil
create or replace function app.is_public_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.me() is not null and (
    exists (select 1 from public.posts p where p.files @> jsonb_build_array(jsonb_build_object('path', p_path)) and p.status = 'published')
    or exists (select 1 from public.post_comments c join public.posts p on p.id = c.post_id
               where c.files @> jsonb_build_array(jsonb_build_object('path', p_path)) and p.status = 'published'))
$$;

-- File yang masih dipakai tulisan atau komentar tidak bisa dihapus pengunggahnya
create or replace function app.is_used_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p where p.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
    or exists (select 1 from public.post_comments c where c.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
$$;

-- Payroll -----------------------------------------------------------------------------------------------------------------------
create or replace function public.open_payroll_period(p_month date, p_start date, p_end date, p_pay_date date default null)
returns public.payroll_periods language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row public.payroll_periods;
begin
  perform app.require_admin();
  insert into public.payroll_periods (period_month, start_date, end_date, pay_date)
  values (date_trunc('month', p_month)::date, p_start, p_end, p_pay_date)
  on conflict (period_month) do nothing;
  select * into v_row from public.payroll_periods where period_month = date_trunc('month', p_month)::date;
  return v_row;
end
$$;

-- Lembur yang dibayar di periode ini, termasuk susulan dari periode lalu yang baru disetujui
create or replace function public.payroll_overtime(p_period uuid)
returns setof public.overtime_requests language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return query
    select r.* from public.overtime_requests r
    join public.payroll_periods p on p.id = p_period
    where r.status = 'approved' and r.work_date <= p.end_date and (r.period_id is null or r.period_id = p_period)
    order by r.work_date, r.start_time;
end
$$;

create or replace function public.save_payslips(p_period uuid, p_rows jsonb, p_replace boolean default false)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_period public.payroll_periods;
  v_count integer;
begin
  perform app.require_admin();
  select * into v_period from public.payroll_periods where id = p_period for update;
  if v_period.id is null then
    raise exception 'Periode gaji tidak ditemukan.';
  elsif v_period.status <> 'draft' then
    raise exception 'Periode % sudah ditutup. Buka kembali periodenya untuk mengubah slip gaji.', app.fmt_month(v_period.period_month);
  end if;

  insert into public.payslips (period_id, employee_id, employee, attendance, overtime, income, deductions, employer, tax, overrides, notes)
  select p_period, r.employee_id, r.employee, r.attendance, coalesce(r.overtime, '[]'::jsonb), r.income, r.deductions,
         coalesce(r.employer, '{}'::jsonb), coalesce(r.tax, '{}'::jsonb), coalesce(r.overrides, '{}'::jsonb), coalesce(r.notes, '')
  from jsonb_to_recordset(p_rows) as r (
    employee_id uuid, employee jsonb, attendance jsonb, overtime jsonb, income jsonb, deductions jsonb, employer jsonb, tax jsonb, overrides jsonb, notes text
  )
  on conflict (period_id, employee_id) do update
    set employee = excluded.employee, attendance = excluded.attendance, overtime = excluded.overtime, income = excluded.income,
        deductions = excluded.deductions, employer = excluded.employer, tax = excluded.tax, overrides = excluded.overrides, notes = excluded.notes;
  get diagnostics v_count = row_count;

  if p_replace then
    delete from public.payslips
    where period_id = p_period and employee_id not in (select (x ->> 'employee_id')::uuid from jsonb_array_elements(p_rows) x);
    update public.payroll_periods set calculated_at = now() where id = p_period;
  end if;
  return v_count;
end
$$;

create or replace function public.set_payroll_status(p_period uuid, p_status text, p_pay_date date default null)
returns public.payroll_periods language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.require_admin();
  v_period public.payroll_periods;
begin
  select * into v_period from public.payroll_periods where id = p_period for update;
  if v_period.id is null then
    raise exception 'Periode gaji tidak ditemukan.';
  end if;

  if v_period.status = 'draft' and p_status = 'final' then
    if not exists (select 1 from public.payslips where period_id = p_period) then
      raise exception 'Belum ada slip gaji. Hitung payroll dulu.';
    end if;
    update public.overtime_requests set period_id = p_period
    where id in (
      select (o ->> 'id')::uuid from public.payslips s cross join lateral jsonb_array_elements(s.overtime) o where s.period_id = p_period
    );
    update public.payroll_periods
    set status = 'final', finalized_at = now(), finalized_by = v_me.id, pay_date = coalesce(p_pay_date, pay_date)
    where id = p_period returning * into v_period;
    insert into public.notifications (employee_id, title, body, link)
    select s.employee_id, 'Slip Gaji ' || app.fmt_month(v_period.period_month), 'Slip gaji Anda sudah terbit.', '#/slip/' || s.id
    from public.payslips s join public.employees e on e.id = s.employee_id
    where s.period_id = p_period and e.user_id is not null;
  elsif v_period.status = 'final' and p_status = 'paid' then
    update public.payroll_periods set status = 'paid', paid_at = now(), pay_date = coalesce(p_pay_date, pay_date)
    where id = p_period returning * into v_period;
  elsif v_period.status = 'paid' and p_status = 'final' then
    update public.payroll_periods set status = 'final', paid_at = null where id = p_period returning * into v_period;
  elsif v_period.status = 'final' and p_status = 'draft' then
    update public.overtime_requests set period_id = null where period_id = p_period;
    update public.payroll_periods set status = 'draft', finalized_at = null, finalized_by = null where id = p_period returning * into v_period;
  else
    raise exception 'Perubahan status periode tidak bisa dilakukan.';
  end if;
  return v_period;
end
$$;

create or replace function public.delete_payroll_period(p_period uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  delete from public.payroll_periods where id = p_period and status = 'draft';
  if not found then
    raise exception 'Hanya periode berstatus draf yang bisa dihapus.';
  end if;
end
$$;

-- Hal yang perlu dibereskan sebelum periode ditutup
create or replace function public.payroll_checks(p_period uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.payroll_periods;
begin
  perform app.require_admin();
  select * into p from public.payroll_periods where id = p_period;
  return jsonb_build_object(
    'pending_requests',
      (select count(*) from public.leave_requests r where r.status = 'pending' and r.start_date <= p.end_date and r.end_date >= p.start_date)
      + (select count(*) from public.overtime_requests r where r.status = 'pending' and r.work_date <= p.end_date)
      + (select count(*) from public.attendance_corrections r where r.status = 'pending' and r.work_date between p.start_date and p.end_date),
    'missing_days', (select count(*) from app.missing_days(p.start_date, least(p.end_date, app.today() - 1))),
    'open_days', (select count(*) from public.attendance a where a.work_date between p.start_date and least(p.end_date, app.today() - 1)
                  and a.clock_in is not null and a.clock_out is null),
    'no_bank', (select count(*) from public.payslips s join public.employee_details d on d.employee_id = s.employee_id
                where s.period_id = p.id and d.bank_account_no = ''),
    'no_salary', (select count(*) from public.employees e join public.employee_salaries d on d.employee_id = e.id
                  where e.join_date <= p.end_date and (e.status = 'active' or e.resign_date >= p.start_date)
                    and d.basic_salary + d.position_allowance + d.performance + d.housing + d.meal + d.service = 0),
    -- Keluar sebelum hak cutinya terbit, padahal sudah memakai cuti pinjaman
    'borrowed_leave', (select count(*) from public.employees e cross join public.company_settings c
                       where c.id = 1 and e.resign_date between p.start_date and p.end_date
                         and e.resign_date < e.join_date + make_interval(months => c.leave_min_service_months)
                         and exists (select 1 from public.attendance a join public.leave_types t on t.code = a.leave_type
                                     where a.employee_id = e.id and t.uses_quota and a.is_workday)),
    'earlier_draft', (select count(*) from public.payroll_periods x
                      where x.status = 'draft' and x.period_month < p.period_month and extract(year from x.period_month) = extract(year from p.period_month)),
    'stale', p.calculated_at is not null and (
      exists (select 1 from public.attendance a where a.work_date between p.start_date and p.end_date and a.updated_at > p.calculated_at)
      or exists (select 1 from public.overtime_requests r where r.work_date <= p.end_date and r.decided_at > p.calculated_at)
      or exists (select 1 from public.employees e where e.updated_at > p.calculated_at)
      or exists (select 1 from public.employee_salaries e where e.updated_at > p.calculated_at)
      or exists (select 1 from public.employee_details e where e.updated_at > p.calculated_at)
      or exists (select 1 from public.company_settings c where c.updated_at > p.calculated_at)
      or exists (select 1 from public.work_schedules w where w.updated_at > p.calculated_at and w.start_date <= p.end_date and coalesce(w.end_date, 'infinity') >= p.start_date)
    )
  );
end
$$;


-- ----------------------------------------------------------------------------
--  7. HAK AKSES (Row Level Security)
-- ----------------------------------------------------------------------------
--  Prinsip: karyawan hanya melihat miliknya, atasan melihat kehadiran timnya,
--  HR melihat semuanya. Hampir semua perubahan data lewat fungsi di atas, yang
--  memeriksa hak pemakainya sendiri.

alter table public.company_settings       enable row level security;
alter table public.departments            enable row level security;
alter table public.employees              enable row level security;
alter table public.employee_details       enable row level security;
alter table public.employee_salaries      enable row level security;
alter table public.employee_documents     enable row level security;
alter table public.holidays               enable row level security;
alter table public.leave_types            enable row level security;
alter table public.leave_quotas           enable row level security;
alter table public.work_schedules         enable row level security;
alter table public.work_hours             enable row level security;
alter table public.leave_requests         enable row level security;
alter table public.attendance             enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.payroll_periods        enable row level security;
alter table public.overtime_requests      enable row level security;
alter table public.payslips               enable row level security;
alter table public.notifications          enable row level security;
alter table public.audit_logs             enable row level security;
alter table public.posts                  enable row level security;
alter table public.post_comments          enable row level security;
alter table public.post_reads             enable row level security;

revoke all on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads
from public, anon, authenticated;

grant select on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads
to authenticated;
grant update on public.company_settings to authenticated;
grant insert, update, delete on public.departments, public.holidays, public.leave_types, public.leave_quotas to authenticated;
grant delete on public.attendance to authenticated;
grant insert, delete on public.employee_documents to authenticated;
grant update (read_at) on public.notifications to authenticated;

grant all on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads
to service_role;

-- Data acuan: semua karyawan aktif boleh membaca, hanya HR yang mengubah
drop policy if exists baca on public.company_settings;
create policy baca on public.company_settings for select to authenticated using ((select app.me()) is not null);
drop policy if exists ubah on public.company_settings;
create policy ubah on public.company_settings for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));

drop policy if exists baca on public.work_schedules;
create policy baca on public.work_schedules for select to authenticated using ((select app.me()) is not null);
drop policy if exists baca on public.work_hours;
create policy baca on public.work_hours for select to authenticated using ((select app.me()) is not null);
drop policy if exists baca on public.departments;
create policy baca on public.departments for select to authenticated using ((select app.me()) is not null);
drop policy if exists tambah on public.departments;
create policy tambah on public.departments for insert to authenticated with check ((select app.is_admin()));
drop policy if exists ubah on public.departments;
create policy ubah on public.departments for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists hapus on public.departments;
create policy hapus on public.departments for delete to authenticated using ((select app.is_admin()));

drop policy if exists baca on public.holidays;
create policy baca on public.holidays for select to authenticated using ((select app.me()) is not null);
drop policy if exists tambah on public.holidays;
create policy tambah on public.holidays for insert to authenticated with check ((select app.is_admin()));
drop policy if exists ubah on public.holidays;
create policy ubah on public.holidays for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists hapus on public.holidays;
create policy hapus on public.holidays for delete to authenticated using ((select app.is_admin()));

drop policy if exists baca on public.leave_types;
create policy baca on public.leave_types for select to authenticated using ((select app.me()) is not null);
drop policy if exists tambah on public.leave_types;
create policy tambah on public.leave_types for insert to authenticated with check ((select app.is_admin()));
drop policy if exists ubah on public.leave_types;
create policy ubah on public.leave_types for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists hapus on public.leave_types;
create policy hapus on public.leave_types for delete to authenticated using ((select app.is_admin()));

-- Data karyawan
drop policy if exists baca on public.employees;
create policy baca on public.employees for select to authenticated
  using ((select app.is_admin()) or id = (select app.me()) or id = any ((select app.team_ids())::uuid[]));
drop policy if exists baca on public.employee_details;
create policy baca on public.employee_details for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()));
drop policy if exists baca on public.employee_salaries;
create policy baca on public.employee_salaries for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()));

drop policy if exists baca on public.employee_documents;
create policy baca on public.employee_documents for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()));
drop policy if exists tambah on public.employee_documents;
create policy tambah on public.employee_documents for insert to authenticated with check ((select app.is_admin()));
drop policy if exists hapus on public.employee_documents;
create policy hapus on public.employee_documents for delete to authenticated using ((select app.is_admin()));

drop policy if exists baca on public.leave_quotas;
create policy baca on public.leave_quotas for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()) or employee_id = any ((select app.team_ids())::uuid[]));
drop policy if exists tambah on public.leave_quotas;
create policy tambah on public.leave_quotas for insert to authenticated with check ((select app.is_admin()));
drop policy if exists ubah on public.leave_quotas;
create policy ubah on public.leave_quotas for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists hapus on public.leave_quotas;
create policy hapus on public.leave_quotas for delete to authenticated using ((select app.is_admin()));

-- Absensi dan pengajuan
drop policy if exists baca on public.attendance;
create policy baca on public.attendance for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()) or employee_id = any ((select app.team_ids())::uuid[]));
drop policy if exists hapus on public.attendance;
create policy hapus on public.attendance for delete to authenticated using ((select app.is_admin()));
drop policy if exists baca on public.leave_requests;
create policy baca on public.leave_requests for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()) or employee_id = any ((select app.team_ids())::uuid[]));
drop policy if exists baca on public.overtime_requests;
create policy baca on public.overtime_requests for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()) or employee_id = any ((select app.team_ids())::uuid[]));
drop policy if exists baca on public.attendance_corrections;
create policy baca on public.attendance_corrections for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()) or employee_id = any ((select app.team_ids())::uuid[]));

-- Gaji: karyawan hanya melihat slipnya sendiri, dan hanya setelah periode ditutup
drop policy if exists baca on public.payroll_periods;
create policy baca on public.payroll_periods for select to authenticated
  using ((select app.is_admin()) or ((select app.me()) is not null and status in ('final', 'paid')));
drop policy if exists baca on public.payslips;
create policy baca on public.payslips for select to authenticated
  using ((select app.is_admin()) or (
    employee_id = (select app.me())
    and exists (select 1 from public.payroll_periods p where p.id = period_id and p.status in ('final', 'paid'))
  ));

drop policy if exists baca on public.notifications;
create policy baca on public.notifications for select to authenticated using (employee_id = (select app.me()));
drop policy if exists tandai_dibaca on public.notifications;
create policy tandai_dibaca on public.notifications for update to authenticated
  using (employee_id = (select app.me())) with check (employee_id = (select app.me()));

drop policy if exists baca on public.audit_logs;
create policy baca on public.audit_logs for select to authenticated using ((select app.is_admin()));

-- Informasi: yang sudah tampil terbaca semua karyawan, yang belum hanya penulis dan HR
drop policy if exists baca on public.posts;
create policy baca on public.posts for select to authenticated
  using ((select app.is_admin()) or author_id = (select app.me()) or (status = 'published' and (select app.me()) is not null));
drop policy if exists baca on public.post_comments;
create policy baca on public.post_comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists baca on public.post_reads;
create policy baca on public.post_reads for select to authenticated
  using ((select app.is_admin()) or employee_id = (select app.me()));

-- Hak menjalankan fungsi: tutup semuanya dulu, lalu buka satu per satu
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.today(), app.is_workday(date), app.workdays(date, date), app.joint_leave(date, date), app.me(), app.is_admin(), app.team_ids(), app.is_public_file(text), app.is_used_file(text) to authenticated;

do $grants$
declare
  f regprocedure;
  c_public constant text[] := array['app_status', 'check_activation'];
  c_user constant text[] := array[
    'bootstrap', 'update_my_profile', 'clock_in', 'clock_out', 'leave_balances', 'submit_leave', 'submit_overtime', 'submit_correction',
    'decide_request', 'cancel_request', 'save_attendance', 'missing_attendance', 'mark_absent', 'attendance_summary', 'attendance_matrix',
    'daily_stats', 'save_schedule', 'delete_schedule', 'save_employee', 'import_employees', 'delete_employee', 'issue_activation_codes', 'reset_access', 'open_payroll_period',
    'payroll_overtime', 'save_payslips', 'set_payroll_status', 'delete_payroll_period', 'payroll_checks',
    'post_feed', 'open_post', 'save_post', 'decide_post', 'set_post', 'delete_post', 'add_comment', 'delete_comment'
  ];
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (c_public || c_user) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname = any (c_public) loop
    execute format('grant execute on function %s to anon', f);
  end loop;
end
$grants$;


-- ----------------------------------------------------------------------------
--  8. PENYIMPANAN FILE (privat)
--     <id karyawan>/...           lampiran pengajuan, terbaca oleh atasan dan HR
--     dokumen/<id karyawan>/...   dokumen pribadi, hanya HR dan karyawan itu
--     informasi/<id karyawan>/... lampiran tulisan dan komentar, terbaca semua setelah tulisannya tampil
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lampiran', 'lampiran', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists peoplehub_lampiran_baca on storage.objects;
create policy peoplehub_lampiran_baca on storage.objects for select to authenticated
  using (bucket_id = 'lampiran' and (
    (select app.is_admin())
    or (storage.foldername(name))[1] = (select app.me())::text
    or (storage.foldername(name))[1] = any ((select app.team_ids())::text[])
    or ((storage.foldername(name))[1] in ('dokumen', 'informasi') and (storage.foldername(name))[2] = (select app.me())::text)
    or ((storage.foldername(name))[1] = 'informasi' and app.is_public_file(name))
  ));
drop policy if exists peoplehub_lampiran_unggah on storage.objects;
create policy peoplehub_lampiran_unggah on storage.objects for insert to authenticated
  with check (bucket_id = 'lampiran' and (
    (select app.is_admin())
    or (storage.foldername(name))[1] = (select app.me())::text
    or ((storage.foldername(name))[1] = 'informasi' and (storage.foldername(name))[2] = (select app.me())::text)
  ));
drop policy if exists peoplehub_lampiran_hapus on storage.objects;
create policy peoplehub_lampiran_hapus on storage.objects for delete to authenticated
  using (bucket_id = 'lampiran' and (
    (select app.is_admin())
    or ((storage.foldername(name))[1] = 'informasi' and (storage.foldername(name))[2] = (select app.me())::text and not app.is_used_file(name))
  ));


-- ----------------------------------------------------------------------------
--  9. REALTIME: perubahan langsung tampil di layar pengguna lain
-- ----------------------------------------------------------------------------
do $realtime$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['attendance', 'leave_requests', 'overtime_requests', 'attendance_corrections', 'notifications', 'payroll_periods', 'company_settings', 'work_schedules', 'holidays', 'posts', 'post_comments'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$realtime$;


-- ----------------------------------------------------------------------------
--  10. TUGAS MALAM (hanya bekerja bila dinyalakan di Pengaturan)
-- ----------------------------------------------------------------------------
do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('peoplehub-tandai-alfa', '55 16 * * *', 'select app.nightly()');
exception when others then
  raise notice 'pg_cron belum aktif, jadi Alfa otomatis tidak berjalan. HR tetap bisa memakai tombol Tandai Alfa.';
end
$cron$;


-- ----------------------------------------------------------------------------
--  11. DATA AWAL
-- ----------------------------------------------------------------------------
insert into public.company_settings (id) values (1) on conflict (id) do nothing;

-- Senin sampai Kamis 08.00 - 17.00 dengan istirahat 12.00 - 13.00. Jumat istirahat
-- dimajukan menjadi 11.45 dan pulang 17.15, jadi tetap 8 jam kerja.
with s as (
  insert into public.work_schedules (name, start_date, water_breaks)
  select 'Jadwal Biasa', date '2000-01-01', '{09:45,15:45}'::time[]
  where not exists (select 1 from public.work_schedules)
  returning id
)
insert into public.work_hours (schedule_id, weekday, work_start, lunch_start, lunch_end, work_end)
select s.id, d.weekday, time '08:00', d.lunch_start, time '13:00', d.work_end
from s cross join (values
  (1, time '12:00', time '17:00'), (2, time '12:00', time '17:00'), (3, time '12:00', time '17:00'), (4, time '12:00', time '17:00'),
  (5, time '11:45', time '17:15')
) as d (weekday, lunch_start, work_end);

-- Kebijakan payroll. Kunci baru ditambahkan, pilihan yang sudah diubah HR tidak ditimpa.
update public.company_settings
set payroll_policy = '{
  "cutoff_day": 0,
  "overtime_base": "basic",
  "overtime_divisor": 173,
  "overtime_holiday": "flat",
  "overtime_meal_amount": 15000,
  "overtime_meal_hours": 2,
  "premium_void_absent": true,
  "premium_void_late": false,
  "absence_deduction": true,
  "daily_divisor": 21,
  "late_deduction": "none",
  "late_deduction_amount": 0,
  "bpjs_health_rate": 1,
  "bpjs_health_company": 4,
  "bpjs_health_cap": 12000000,
  "bpjs_jht_rate": 2,
  "bpjs_jht_company": 3.7,
  "bpjs_jp_rate": 1,
  "bpjs_jp_company": 2,
  "bpjs_jp_cap": 11086300,
  "bpjs_jkk_company": 0.24,
  "bpjs_jkm_company": 0.3,
  "tax_method": "ter"
}'::jsonb || payroll_policy
where id = 1;

-- Jenis cuti & izin. Lama hari cuti khusus mengikuti UU 27/2026 Pasal 118-124 dan 149.
insert into public.leave_types
  (code, name, description, attendance_status, max_days, count_calendar_days, uses_quota, deduct_salary, voids_premium, employee_can_request, is_active, sort_order)
values
  ('cuti_tahunan', 'Cuti Tahunan', 'Memotong saldo cuti tahunan.', 'cuti', null, false, true, false, true, true, true, 10),
  ('sakit', 'Sakit', 'Lampirkan surat dokter bila ada.', 'sakit', null, false, false, false, true, true, true, 20),
  ('izin', 'Izin', 'Keperluan pribadi yang tidak bisa ditunda.', 'izin', null, false, false, false, false, true, true, 30),
  ('izin_tanpa_upah', 'Izin Tidak Dibayar', 'Gaji dipotong sesuai jumlah hari.', 'izin', null, false, false, true, false, true, true, 40),
  ('setengah_hari', 'Setengah Hari', 'Tidak masuk pagi atau siang saja.', 'setengah_hari', 1, false, false, false, false, true, true, 50),
  ('dinas', 'Dinas Luar', 'Tugas kantor di luar lokasi kerja.', 'dinas', null, false, false, false, false, true, true, 60),
  ('training', 'Training', 'Pelatihan yang ditugaskan perusahaan.', 'training', null, false, false, false, false, true, true, 70),
  ('cuti_pengganti', 'Cuti Pengganti', 'Libur pengganti karena masuk di hari libur.', 'cuti_pengganti', null, false, false, false, false, true, true, 80),
  ('menikah', 'Cuti Menikah', 'Pernikahan karyawan sendiri.', 'cuti_khusus', 3, false, false, false, false, true, true, 110),
  ('acara_anak', 'Pernikahan, Khitanan, Atau Baptis Anak', 'Acara anak karyawan.', 'cuti_khusus', 2, false, false, false, false, true, true, 120),
  ('istri_melahirkan', 'Istri Melahirkan Atau Keguguran', '2 hari, dapat ditambah paling lama 3 hari.', 'cuti_khusus', 5, false, false, false, false, true, true, 130),
  ('duka_inti', 'Keluarga Inti Meninggal', 'Suami/istri, orang tua, mertua, anak, atau menantu.', 'cuti_khusus', 2, false, false, false, false, true, true, 140),
  ('duka_serumah', 'Anggota Keluarga Serumah Meninggal', 'Anggota keluarga lain yang tinggal serumah.', 'cuti_khusus', 1, false, false, false, false, true, true, 150),
  ('melahirkan', 'Cuti Melahirkan', '3 bulan. Dihitung hari kalender.', 'cuti_khusus', 92, true, false, false, false, true, true, 160),
  ('keguguran', 'Cuti Keguguran', '1,5 bulan atau sesuai surat dokter. Dihitung hari kalender.', 'cuti_khusus', 46, true, false, false, false, true, true, 170),
  ('haid', 'Cuti Haid', 'Paling lama 2 hari bila merasakan sakit.', 'cuti_khusus', 2, false, false, false, false, true, true, 180),
  ('ibadah', 'Menjalankan Kewajiban Ibadah', 'Misalnya ibadah haji.', 'cuti_khusus', null, true, false, false, false, true, true, 190),
  ('istirahat_panjang', 'Istirahat Panjang', '30 hari kalender setelah 5 tahun bekerja. Tahun itu tanpa cuti tahunan.', 'cuti_khusus', 30, true, false, false, false, false, false, 200)
on conflict (code) do nothing;

-- Libur nasional dan cuti bersama sesuai SKB 3 Menteri. Cuti bersama awalnya dianggap
-- libur. Di Pengaturan, HR memilih per tanggal: tetap masuk, libur, atau potong cuti.
insert into public.holidays (holiday_date, name, kind)
select x.d::date, x.n, x.k
from (values
  ('2026-01-01', 'Tahun Baru 2026 Masehi', 'nasional'),
  ('2026-01-16', 'Isra Mikraj Nabi Muhammad SAW', 'nasional'),
  ('2026-02-16', 'Cuti Bersama Tahun Baru Imlek', 'cuti_bersama'),
  ('2026-02-17', 'Tahun Baru Imlek 2577 Kongzili', 'nasional'),
  ('2026-03-18', 'Cuti Bersama Hari Suci Nyepi', 'cuti_bersama'),
  ('2026-03-19', 'Hari Suci Nyepi (Tahun Baru Saka 1948)', 'nasional'),
  ('2026-03-20', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2026-03-21', 'Idul Fitri 1447 H', 'nasional'),
  ('2026-03-22', 'Idul Fitri 1447 H', 'nasional'),
  ('2026-03-23', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2026-03-24', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2026-04-03', 'Wafat Yesus Kristus', 'nasional'),
  ('2026-04-05', 'Kebangkitan Yesus Kristus (Paskah)', 'nasional'),
  ('2026-05-01', 'Hari Buruh Internasional', 'nasional'),
  ('2026-05-14', 'Kenaikan Yesus Kristus', 'nasional'),
  ('2026-05-15', 'Cuti Bersama Kenaikan Yesus Kristus', 'cuti_bersama'),
  ('2026-05-27', 'Idul Adha 1447 H', 'nasional'),
  ('2026-05-28', 'Cuti Bersama Idul Adha', 'cuti_bersama'),
  ('2026-05-31', 'Hari Raya Waisak 2570 BE', 'nasional'),
  ('2026-06-01', 'Hari Lahir Pancasila', 'nasional'),
  ('2026-06-16', '1 Muharam Tahun Baru Islam 1448 H', 'nasional'),
  ('2026-08-17', 'Proklamasi Kemerdekaan', 'nasional'),
  ('2026-08-25', 'Maulid Nabi Muhammad SAW', 'nasional'),
  ('2026-12-24', 'Cuti Bersama Natal', 'cuti_bersama'),
  ('2026-12-25', 'Kelahiran Yesus Kristus', 'nasional'),
  ('2027-01-01', 'Tahun Baru 2027 Masehi', 'nasional'),
  ('2027-01-05', 'Isra Mikraj Nabi Muhammad SAW 1448 H', 'nasional'),
  ('2027-02-05', 'Cuti Bersama Tahun Baru Imlek', 'cuti_bersama'),
  ('2027-02-06', 'Tahun Baru Imlek 2578 Kongzili', 'nasional'),
  ('2027-03-08', 'Hari Suci Nyepi (Tahun Baru Saka 1949)', 'nasional'),
  ('2027-03-09', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2027-03-10', 'Idul Fitri 1448 H', 'nasional'),
  ('2027-03-11', 'Idul Fitri 1448 H', 'nasional'),
  ('2027-03-12', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2027-03-15', 'Cuti Bersama Idul Fitri', 'cuti_bersama'),
  ('2027-03-25', 'Cuti Bersama Wafat Yesus Kristus', 'cuti_bersama'),
  ('2027-03-26', 'Wafat Yesus Kristus', 'nasional'),
  ('2027-03-28', 'Kebangkitan Yesus Kristus (Paskah)', 'nasional'),
  ('2027-05-01', 'Hari Buruh Internasional', 'nasional'),
  ('2027-05-06', 'Kenaikan Yesus Kristus', 'nasional'),
  ('2027-05-17', 'Idul Adha 1448 H', 'nasional'),
  ('2027-05-18', 'Cuti Bersama Idul Adha', 'cuti_bersama'),
  ('2027-05-19', 'Cuti Bersama Waisak', 'cuti_bersama'),
  ('2027-05-20', 'Hari Raya Waisak 2571 BE', 'nasional'),
  ('2027-06-01', 'Hari Lahir Pancasila', 'nasional'),
  ('2027-06-06', '1 Muharam Tahun Baru Islam 1449 H', 'nasional'),
  ('2027-08-15', 'Maulid Nabi Muhammad SAW', 'nasional'),
  ('2027-08-17', 'Proklamasi Kemerdekaan', 'nasional'),
  ('2027-12-24', 'Cuti Bersama Natal', 'cuti_bersama'),
  ('2027-12-25', 'Kelahiran Yesus Kristus', 'nasional'),
  ('2027-12-26', 'Isra Mikraj Nabi Muhammad SAW 1449 H', 'nasional')
) as x (d, n, k)
where not exists (select 1 from app.meta)
on conflict (holiday_date) do nothing;


-- ----------------------------------------------------------------------------
--  12. SELESAI: tampilkan kode setup untuk admin pertama
-- ----------------------------------------------------------------------------
insert into app.meta (schema_version) values (2)
on conflict (id) do update set schema_version = excluded.schema_version;

create or replace function app.new_setup_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_code text := app.random_code();
begin
  if exists (select 1 from public.employees where role = 'admin') then
    return '(tidak perlu, admin sudah ada)';
  end if;
  update app.meta set setup_code_hash = app.hash_code('setup', v_code) where id;
  return v_code;
end
$$;
revoke execute on function app.new_setup_code() from public, anon, authenticated;

notify pgrst, 'reload schema';

select 'Setup PeopleHub berhasil' as "HASIL", app.new_setup_code() as "KODE SETUP", 'Buka aplikasi, lalu buat akun admin dengan kode ini.' as "LANGKAH BERIKUTNYA";
