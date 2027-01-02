-- ============================================================================
--  PeopleHub - Setup Database Supabase                            Versi skema 3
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
  elsif (select schema_version from app.meta) < 3 then
    raise exception 'Database ini dibuat PeopleHub sebelum versi 1.2. Buat project baru, lalu jalankan file ini di sana.';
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
  setup_code_hash text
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
  -- Logo ada di bucket 'merek'. icon_path versi kotaknya untuk tab browser. logo_wide = logo memanjang yang sudah memuat nama.
  app_name                 text not null default 'PeopleHub' check (length(trim(app_name)) between 1 and 40),
  logo_path                text,
  icon_path                text,
  logo_wide                boolean not null default false,
  timezone                 text not null default 'Asia/Jakarta' check (timezone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  late_tolerance_minutes   smallint not null default 0 check (late_tolerance_minutes between 0 and 120),
  geofence_enabled         boolean not null default false,
  office_lat               double precision check (office_lat between -90 and 90),
  office_lng               double precision check (office_lng between -180 and 180),
  geofence_radius_m        integer not null default 150 check (geofence_radius_m between 30 and 5000),
  annual_leave_quota       smallint not null default 12 check (annual_leave_quota between 0 and 60),
  leave_min_service_months smallint not null default 12 check (leave_min_service_months between 0 and 60),
  -- Hari yang boleh dipinjam karyawan yang belum punya hak cuti. 0 berarti pinjam cuti ditutup.
  leave_advance_max        smallint not null default 12 check (leave_advance_max between 0 and 60),
  auto_mark_absent         boolean not null default false,
  auto_mark_since          date,
  updated_at               timestamptz not null default now(),
  constraint titik_kantor_terisi check (not geofence_enabled or (office_lat is not null and office_lng is not null))
);
comment on table public.company_settings is 'Pengaturan perusahaan: nama, logo, lokasi absen, dan cuti. Jam kerja ada di work_schedules, aturan gaji di payroll_rules.';
-- Sisa versi 1.1, sudah digantikan payroll_rules dan approval_flows
alter table public.company_settings drop column if exists payroll_policy, drop column if exists manager_can_approve;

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

-- Struktur organisasi --------------------------------------------------------
--  Tiga tingkat: divisi (1), departemen (2), dan seksi (3). Seksi selalu di dalam departemen,
--  departemen boleh berdiri sendiri. Karyawan ditempatkan di unit terbawahnya; departemen
--  dan divisinya terbaca dari induk unit itu.
create table if not exists public.departments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  level      smallint not null default 2 check (level between 1 and 3),
  parent_id  uuid references public.departments (id),
  created_at timestamptz not null default now()
);
create unique index if not exists departments_path_key
  on public.departments (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), level, lower(name));
create index if not exists departments_parent_idx on public.departments (parent_id);

-- Karyawan: data kerja -------------------------------------------------------
create table if not exists public.employees (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid unique references auth.users (id) on delete set null,
  employee_no       text not null check (length(trim(employee_no)) > 0),
  full_name         text not null check (length(trim(full_name)) > 0),
  email             text check (email = lower(email) and email like '%_@_%._%'),
  phone             text not null default '',
  role              text not null default 'employee' check (role in ('admin', 'manager', 'employee')),
  -- Super Admin: HR yang juga mengatur template persetujuan dan siapa saja yang menjadi HR
  is_super          boolean not null default false,
  department_id     uuid references public.departments (id) on delete set null,
  position          text not null default '',
  employment_type   text not null default 'tetap' check (employment_type in ('tetap', 'kontrak', 'magang', 'harian')),
  join_date         date not null default current_date,
  contract_end_date date,
  status            text not null default 'active' check (status in ('active', 'inactive')),
  resign_date       date,
  leave_quota       smallint not null default 12 check (leave_quota between 0 and 60),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint super_admin_harus_hr check (not is_super or role = 'admin')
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
  -- Nilai untuk komponen gaji yang dibuat sendiri di aturan penggajian: { "transport": 20000 }
  extra              jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object'),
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
--  Cuti bersama belum tentu libur. HR memilih per tanggal: tetap masuk, libur, atau
--  libur dan memotong saldo cuti. Jenis lain selalu libur dan tidak memotong cuti.
create table if not exists public.holidays (
  holiday_date date primary key,
  name         text not null check (length(trim(name)) > 0),
  kind         text not null default 'nasional' check (kind in ('nasional', 'cuti_bersama', 'perusahaan')),
  is_off       boolean not null default true,
  uses_quota   boolean not null default false,
  constraint tetap_masuk_hanya_cuti_bersama check (is_off or kind = 'cuti_bersama'),
  constraint potong_cuti_hanya_cuti_bersama check (not uses_quota or (is_off and kind = 'cuti_bersama'))
);

-- Pengaturan libur untuk unit atau orang tertentu ------------------------------
--  effect  : libur (tetap dibayar), potong_cuti, tanpa_upah, atau masuk (hari libur yang menjadi hari kerja)
--  weekdays: hanya hari tertentu di rentang itu, 1 = Senin. Kosong berarti setiap hari.
--  shortfall: nasib hari yang memotong cuti bila saldonya tidak cukup: pinjam dari jatah berikutnya, tanpa_upah, atau libur
create table if not exists public.day_plans (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  start_date date not null,
  end_date   date not null,
  weekdays   smallint[] not null default '{}' check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  effect     text not null check (effect in ('libur', 'potong_cuti', 'tanpa_upah', 'masuk')),
  shortfall  text not null default 'pinjam' check (shortfall in ('pinjam', 'tanpa_upah', 'libur')),
  scope      text not null check (scope in ('all', 'unit', 'employee')),
  targets    uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint sasaran_terisi check (scope = 'all' or cardinality(targets) > 0),
  constraint rentang_pengaturan check (end_date between start_date and start_date + 400)
);
-- Hasilnya per orang per tanggal, disusun app.sync_days. Karyawan yang pindah unit tetap
-- membawa hari yang sudah dilaluinya di unit lama.
create table if not exists public.employee_days (
  employee_id uuid not null references public.employees (id) on delete cascade,
  day         date not null,
  effect      text not null,
  plan_id     uuid not null references public.day_plans (id) on delete cascade,
  primary key (employee_id, day)
);
create index if not exists employee_days_day_idx on public.employee_days (day);
create index if not exists employee_days_plan_idx on public.employee_days (plan_id);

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
  is_advance      boolean not null default false, -- pinjam cuti: diajukan sebelum hak cutinya terbit
  reason          text not null,
  attachment_path text,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  -- Alur persetujuan pengajuan ini, disalin dari template saat diajukan, beserta siapa yang memutuskan dan kapan:
  --   { "template": "Management", "steps": [{ "name": "Atasan", "mode": "any", "status": "approved",
  --     "approvers": [{ "type": "manager" }], "decisions": [{ "name": "Sari", "title": "HR", "at": "...", "approve": true, "note": "" }] }] }
  flow            jsonb not null default '{}'::jsonb,
  decided_by      uuid references public.employees (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text not null default '',
  created_by      uuid references public.employees (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (end_date >= start_date)
);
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
  flow          jsonb not null default '{}'::jsonb,
  decided_by    uuid references public.employees (id) on delete set null,
  decided_at    timestamptz,
  decision_note text not null default '',
  created_at    timestamptz not null default now(),
  check (clock_in is not null or clock_out is not null)
);
create index if not exists corrections_employee_idx on public.attendance_corrections (employee_id, work_date desc);
create index if not exists corrections_pending_idx on public.attendance_corrections (created_at) where status = 'pending';

-- Periode gaji ------------------------------------------------------------------
--  Aturan gaji berlaku sejak start_month sampai ada baris yang lebih baru, jadi gaji bulan
--  lalu tetap memakai aturan bulan itu. Isi dan angka resminya ada di assets/js/domain/rules.js.
create table if not exists public.payroll_rules (
  start_month date primary key check (extract(day from start_month) = 1),
  rules       jsonb not null check (jsonb_typeof(rules) = 'object'),
  updated_at  timestamptz not null default now()
);

create table if not exists public.payroll_periods (
  id            uuid primary key default gen_random_uuid(),
  period_month  date not null unique check (extract(day from period_month) = 1),
  start_date    date not null,
  end_date      date not null,
  pay_date      date,
  status        text not null default 'draft' check (status in ('draft', 'final', 'paid')),
  -- Siapa membuka, menghitung, menutup, dan membayar: [{ "act": "final", "name": ..., "title": ..., "at": ... }]
  trail         jsonb not null default '[]'::jsonb,
  calculated_at timestamptz,
  -- Kapan kalender kerja di periode ini terakhir berubah, untuk tahu apakah gajinya perlu dihitung ulang
  calendar_at   timestamptz,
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
  flow          jsonb not null default '{}'::jsonb,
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
  -- Baris slip siap tampil: [{ "key": "meal", "group": "income", "label": "Meal Allow.", "basis": "22 hari x Rp15.000", "amount": 330000 }]
  lines            jsonb not null default '[]'::jsonb,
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
  flow            jsonb not null default '{}'::jsonb,
  pinned          boolean not null default false,
  pinned_until    timestamptz, -- kosong berarti selamanya
  pinned_by       jsonb,
  comments_open   boolean not null default true,
  closed_by       jsonb,
  decided_by      uuid references public.employees (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text not null default '',
  published_at    timestamptz,
  edited_at       timestamptz,
  edited_by       jsonb,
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

-- Template persetujuan, diatur Super Admin -------------------------------------------------
--  Yang dipakai adalah template paling khusus: karyawan tertentu, peran, departemen, lalu semua.
--  steps: [{ "name": "Atasan", "mode": "any", "approvers": [{ "type": "manager" }, { "type": "person", "id": "..." }] }]
--    mode any = salah satu cukup, all = semuanya harus setuju
--    type manager = atasan departemen pengaju, hr, super, atau person = orang tertentu
create table if not exists public.approval_flows (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  -- Kode jenis cuti, pinjam_cuti, lembur, koreksi, atau informasi. Kosong berarti semua pengajuan kecuali pinjam_cuti dan informasi.
  kinds      text[] not null default '{}',
  scope      text not null default 'all' check (scope in ('all', 'department', 'role', 'employee')),
  targets    text[] not null default '{}',
  steps      jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 6),
  built_in   boolean not null default false,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  constraint sasaran_terisi check (scope = 'all' or cardinality(targets) > 0),
  constraint bawaan_selalu_aktif check (not built_in or (is_active and scope = 'all'))
);

-- Kritik dan saran untuk HR ----------------------------------------------------------------
--  Pengirimnya anonim. Semua tabelnya ada di skema privat, jadi tidak bisa dibaca lewat API,
--  dan nama pengirim disimpan terpisah di feedback_senders yang tidak pernah dikirim ke aplikasi.
create table if not exists app.feedback (
  id           uuid primary key default gen_random_uuid(),
  category     text not null check (category in ('kritik', 'saran')),
  title        text not null check (length(trim(title)) between 3 and 120),
  body         text not null check (length(trim(body)) between 3 and 5000),
  recipient_id uuid references public.employees (id) on delete set null,
  closed_by    jsonb,
  pinned       boolean not null default false,
  pinned_until timestamptz,
  pinned_by    jsonb,
  created_at   timestamptz not null default now(),
  last_at      timestamptz not null default now()
);
create index if not exists feedback_last_idx on app.feedback (last_at desc);
create index if not exists feedback_recipient_idx on app.feedback (recipient_id);
create table if not exists app.feedback_senders (
  feedback_id uuid primary key references app.feedback (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade
);
create index if not exists feedback_senders_employee_idx on app.feedback_senders (employee_id);
-- author kosong berarti ditulis pengirim kritik atau saran; selain itu nama HR yang membalas
create table if not exists app.feedback_replies (
  id          uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references app.feedback (id) on delete cascade,
  author      jsonb,
  body        text not null check (length(trim(body)) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index if not exists feedback_replies_feedback_idx on app.feedback_replies (feedback_id, created_at);
create table if not exists app.feedback_reads (
  feedback_id uuid not null references app.feedback (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  read_at     timestamptz not null default now(),
  primary key (feedback_id, employee_id)
);
create index if not exists feedback_reads_employee_idx on app.feedback_reads (employee_id);
alter table app.feedback enable row level security;
alter table app.feedback_senders enable row level security;
alter table app.feedback_replies enable row level security;
alter table app.feedback_reads enable row level security;

-- Tanda tangan: siapa membuat dan terakhir mengubah setiap data -------------------------------
--  { "id": ..., "name": "Sari", "title": "HR", "at": "2026-12-27T15:11:00+07:00" }, diisi trigger stamp
do $signature$
declare
  t text;
begin
  foreach t in array array['employees', 'employee_salaries', 'employee_documents', 'departments', 'holidays', 'leave_types', 'leave_quotas', 'work_schedules',
                           'company_settings', 'payroll_rules', 'approval_flows', 'day_plans', 'attendance', 'payroll_periods', 'payslips'] loop
    execute format('alter table public.%I add column if not exists made_by jsonb, add column if not exists changed_by jsonb', t);
  end loop;
  foreach t in array array['leave_requests', 'overtime_requests', 'attendance_corrections'] loop
    execute format('alter table public.%I add column if not exists made_by jsonb', t);
  end loop;
end
$signature$;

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

-- Hari kerja menurut kalender perusahaan, sebelum pengaturan per unit dan perorangan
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

-- Kalender tiap karyawan: jadwal kerja, hari libur, lalu pengaturan libur miliknya sendiri.
--  p_employees kosong berarti semua karyawan. uses_quota = libur yang memotong saldo cuti,
--  is_unpaid = libur yang tidak dibayar, is_joint = cuti bersama yang dinikmatinya.
create or replace function app.calendar_on(p_days date[], p_employees uuid[] default null)
returns table (employee_id uuid, day date, is_workday boolean, uses_quota boolean, is_unpaid boolean, is_joint boolean)
language sql stable security definer set search_path = '' as $$
  -- Jadwal dan libur nasional dihitung sekali per tanggal, bukan sekali per orang
  with b as materialized (
    select d.day, coalesce(h.is_off, false) as is_off, coalesce(h.uses_quota, false) as uses_quota, coalesce(h.is_off and h.kind = 'cuti_bersama', false) as is_joint,
      exists (select 1 from public.work_hours w where w.schedule_id = app.schedule_on(d.day) and w.weekday = extract(isodow from d.day)) as scheduled
    from unnest(p_days) d (day)
    left join public.holidays h on h.holiday_date = d.day
  )
  select e.id, b.day,
    case when x.effect is null then b.scheduled and not b.is_off else x.effect = 'masuk' end,
    b.scheduled and case when x.effect is null then b.uses_quota else x.effect = 'potong_cuti' and (b.uses_quota or not b.is_off) end,
    b.scheduled and not b.is_off and coalesce(x.effect = 'tanpa_upah', false),
    b.is_joint and x.effect is distinct from 'masuk'
  from b
  join public.employees e on p_employees is null or e.id = any (p_employees)
  left join public.employee_days x on x.employee_id = e.id and x.day = b.day
$$;

create or replace function app.calendar(p_from date, p_to date, p_employees uuid[] default null)
returns table (employee_id uuid, day date, is_workday boolean, uses_quota boolean, is_unpaid boolean, is_joint boolean)
language sql stable security definer set search_path = '' as $$
  select * from app.calendar_on(array(select d::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d), p_employees)
$$;

-- Hari yang memotong saldo cuti: cuti bersama yang dipotong, dan libur potong cuti yang diatur HR
create or replace function app.quota_days(p_from date, p_to date, p_employees uuid[])
returns table (employee_id uuid, day date) language sql stable security definer set search_path = '' as $$
  select c.employee_id, c.day
  from app.calendar_on(array(
    select h.holiday_date from public.holidays h where h.uses_quota and h.holiday_date between p_from and p_to
    union
    select x.day from public.employee_days x where x.effect = 'potong_cuti' and x.employee_id = any (p_employees) and x.day between p_from and p_to
  ), p_employees) c
  where c.uses_quota
$$;

create or replace function app.works_on(p_employee uuid, p_date date)
returns boolean language sql stable security definer set search_path = '' as $$
  select c.is_workday from app.calendar(p_date, p_date, array[p_employee]) c
$$;

create or replace function app.workdays_of(p_employee uuid, p_from date, p_to date)
returns setof date language sql stable security definer set search_path = '' as $$
  select c.day from app.calendar(p_from, p_to, array[p_employee]) c where c.is_workday
$$;

-- Unit itu lalu induk-induknya, dari yang terdekat
create or replace function app.unit_path(p_unit uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce((
    select array_remove(array[a.id, a.parent_id, b.parent_id], null)
    from public.departments a left join public.departments b on b.id = a.parent_id
    where a.id = p_unit
  ), '{}')
$$;

-- Unit itu beserta semua unit di dalamnya
create or replace function app.unit_tree(p_unit uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(a.id), '{}')
  from public.departments a left join public.departments b on b.id = a.parent_id
  where p_unit in (a.id, a.parent_id, b.parent_id)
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

-- Karyawan di unit yang dipimpin atasan ini, termasuk unit-unit di dalamnya
create or replace function app.team_ids()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e.id), '{}'::uuid[])
  from public.employees m
  join public.employees e on e.department_id = any (app.unit_tree(m.department_id))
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

create or replace function app.require_super()
returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
begin
  if not v_me.is_super then
    raise exception 'Hanya Super Admin yang bisa melakukan ini.' using errcode = '42501';
  end if;
  return v_me;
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

-- Identitas ------------------------------------------------------------------------------
--  Nama dan jabatan yang dicantumkan pada setiap keputusan dan perubahan data
create or replace function app.identity(p_employee uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'name', e.full_name, 'title', case e.role
    when 'admin' then 'HR'
    when 'manager' then concat_ws(' ', 'Atasan', d.name)
    else coalesce(nullif(concat_ws(', ', nullif(e.position, ''), d.name), ''), 'Karyawan') end)
  from public.employees e left join public.departments d on d.id = e.department_id
  where e.id = p_employee
$$;

-- Tanda tangan orang yang sedang memakai aplikasi beserta waktunya. Kosong bila dikerjakan sistem.
create or replace function app.signature()
returns jsonb language sql stable security definer set search_path = '' as $$
  select app.identity(app.me()) || jsonb_build_object('at', now())
$$;

-- Alur persetujuan --------------------------------------------------------------------------
--  Unit yang atasannya bertanggung jawab atas karyawan ini: di tingkat yang diminta, atau yang terdekat
--  yang punya atasan. Atasan tidak diputuskan oleh atasan setingkatnya, tetapi oleh yang di atasnya.
create or replace function app.managed_by(p_employee uuid, p_level integer default null)
returns uuid language sql stable security definer set search_path = '' as $$
  select u.id
  from public.employees e
  cross join lateral unnest(app.unit_path(e.department_id)) with ordinality u (id, depth)
  join public.departments d on d.id = u.id
  where e.id = p_employee and (p_level is null or d.level = p_level)
    and not (e.role = 'manager' and u.depth = 1)
    and exists (select 1 from public.employees m where m.department_id = u.id and m.role = 'manager' and m.status = 'active' and m.user_id is not null and m.id <> e.id)
  order by u.depth
  limit 1
$$;

--  Siapa saja yang mewakili satu bagian tahap. Pengaju tidak memutuskan pengajuannya sendiri,
--  kecuali ia satu-satunya HR atau Super Admin (atau p_self, untuk tulisan HR di Informasi).
create or replace function app.approvers_of(p_entry jsonb, p_applicant uuid, p_self boolean default false)
returns setof uuid language sql stable security definer set search_path = '' as $$
  with found as (
    select e.id from public.employees e
    where e.status = 'active' and e.user_id is not null
      and case p_entry ->> 'type'
        when 'person' then e.id = (p_entry ->> 'id')::uuid
        when 'manager' then e.role = 'manager' and e.department_id = (select app.managed_by(p_applicant, (p_entry ->> 'level')::int))
        when 'hr' then e.role = 'admin'
        when 'super' then e.is_super
        else false end
  )
  select f.id from found f
  where f.id <> p_applicant or p_self
     or (p_entry ->> 'type' in ('hr', 'super') and not exists (select 1 from found x where x.id <> p_applicant))
$$;

-- Template yang cocok untuk karyawan dan jenis pengajuan ini, dari yang paling khusus
create or replace function app.match_flow(p_employee uuid, p_kind text)
returns public.approval_flows language sql stable security definer set search_path = '' as $$
  select f.* from public.approval_flows f
  join public.employees e on e.id = p_employee
  cross join lateral (select app.unit_path(e.department_id)::text[] as ids) u
  where f.is_active
    and case when cardinality(f.kinds) = 0 then p_kind not in ('pinjam_cuti', 'informasi') else p_kind = any (f.kinds) end
    and case f.scope when 'employee' then e.id::text = any (f.targets) when 'role' then e.role = any (f.targets)
                     when 'department' then f.targets && u.ids else true end
  order by array_position(array['employee', 'role', 'department', 'all'], f.scope),
           (select min(array_position(u.ids, t)) from unnest(f.targets) t), -- unit yang terdekat didahulukan
           cardinality(f.kinds) = 0, f.built_in, f.created_at desc
  limit 1
$$;

-- Salin template menjadi alur untuk satu pengajuan. Tahap yang tidak ada orangnya dilewati dan tetap dicatat.
create or replace function app.new_flow(p_employee uuid, p_kind text, p_self boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f public.approval_flows := app.match_flow(p_employee, p_kind);
  v_steps jsonb := '[]'::jsonb;
  v_people jsonb;
  v_open boolean := true;
  s jsonb;
begin
  for s in select x from jsonb_array_elements(coalesce(f.steps, '[]'::jsonb)) x loop
    select coalesce(jsonb_agg(case when e ->> 'type' = 'person' then app.identity((e ->> 'id')::uuid) else '{}'::jsonb end || e), '[]'::jsonb) into v_people
    from jsonb_array_elements(s -> 'approvers') e
    where exists (select 1 from app.approvers_of(e, p_employee, p_self));
    v_steps := v_steps || jsonb_build_object(
      'name', s ->> 'name', 'mode', coalesce(s ->> 'mode', 'any'), 'approvers', v_people, 'decisions', '[]'::jsonb,
      'status', case when v_people = '[]'::jsonb then 'skipped' when v_open then 'pending' else 'waiting' end
    );
    v_open := v_open and v_people = '[]'::jsonb;
  end loop;
  if v_open then
    -- Tidak ada satu pun tahap yang orangnya tersedia: HR yang memutuskan
    v_steps := v_steps || jsonb_build_object('name', 'HR', 'mode', 'any', 'approvers', '[{"type": "hr"}]'::jsonb, 'decisions', '[]'::jsonb, 'status', 'pending');
  end if;
  return jsonb_build_object('template', coalesce(f.name, 'Bawaan'), 'steps', v_steps);
end
$$;

-- Giliran orang ini sekarang?
create or replace function app.can_act(p_flow jsonb, p_applicant uuid, p_me uuid, p_self boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(p_flow -> 'steps') s cross join lateral jsonb_array_elements(s -> 'approvers') e
    where s ->> 'status' = 'pending' and not e ? 'done' and p_me in (select app.approvers_of(e, p_applicant, p_self))
  )
$$;

-- Terlibat di tahap mana pun, sudah memutuskan atau belum
create or replace function app.in_flow(p_flow jsonb, p_applicant uuid, p_me uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(p_flow -> 'steps') s
    where exists (select 1 from jsonb_array_elements(s -> 'decisions') d where d ->> 'id' = p_me::text)
       or exists (select 1 from jsonb_array_elements(s -> 'approvers') e where p_me in (select app.approvers_of(e, p_applicant)))
  )
$$;

create or replace function app.flow_result(p_flow jsonb)
returns text language sql immutable set search_path = '' as $$
  select case when p_flow -> 'steps' @> '[{"status": "rejected"}]'::jsonb then 'rejected'
              when p_flow -> 'steps' @> '[{"status": "pending"}]'::jsonb then 'pending'
              else 'approved' end
$$;

-- Catat keputusan pada tahap yang sedang berjalan, lalu buka tahap berikutnya. Tahap berikutnya yang juga
-- giliran orang yang sama ikut disetujui. Super Admin boleh mewakili tahap mana pun, dan itu tertulis.
create or replace function app.decide_flow(p_flow jsonb, p_applicant uuid, p_approve boolean, p_note text, p_self boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_steps jsonb := p_flow -> 'steps';
  v_sign jsonb := app.signature() || jsonb_build_object('approve', p_approve, 'note', p_note);
  v_list jsonb;
  v_mine boolean;
  v_done boolean;
  v_first boolean := true;
  s jsonb;
  i integer;
begin
  loop
    select x.value, x.ordinality - 1 into s, i from jsonb_array_elements(v_steps) with ordinality x where x.value ->> 'status' = 'pending' limit 1;
    exit when s is null;
    select jsonb_agg(case when q.mine then q.e || '{"done": true}'::jsonb else q.e end order by q.n), bool_or(q.mine) into v_list, v_mine
    from (
      select e.value as e, e.ordinality as n, not e.value ? 'done' and v_me.id in (select app.approvers_of(e.value, p_applicant, p_self)) as mine
      from jsonb_array_elements(s -> 'approvers') with ordinality e
    ) q;
    if not coalesce(v_mine, false) then
      exit when not v_first;
      if not v_me.is_super then
        raise exception 'Keputusan tahap ini bukan giliran Anda.' using errcode = '42501';
      end if;
      -- Sebut orang yang diwakili; bila banyak atau belum ada orangnya, sebut nama tahapnya
      v_sign := v_sign || jsonb_build_object('title', 'Super Admin', 'for', (
        select case when count(*) between 1 and 2 then string_agg(w ->> 'name', ' atau ') else s ->> 'name' end from jsonb_array_elements(app.waiting_for(p_flow, p_applicant)) w
      ));
    end if;
    v_done := v_sign ? 'for' or s ->> 'mode' = 'any' or not exists (select 1 from jsonb_array_elements(v_list) e where not e ? 'done');
    v_steps := jsonb_set(v_steps, array[i::text], s || jsonb_build_object(
      'approvers', v_list, 'decisions', (s -> 'decisions') || v_sign,
      'status', case when not p_approve then 'rejected' when v_done then 'approved' else 'pending' end
    ));
    exit when not p_approve or not v_done;
    select x.ordinality - 1 into i from jsonb_array_elements(v_steps) with ordinality x where x.value ->> 'status' = 'waiting' limit 1;
    exit when not found;
    v_steps := jsonb_set(v_steps, array[i::text, 'status'], '"pending"'::jsonb);
    exit when v_sign ? 'for';
    v_first := false;
  end loop;
  return p_flow || jsonb_build_object('steps', v_steps);
end
$$;

-- Orang yang ditunggu keputusannya sekarang: [{ "id", "name", "title" }]
create or replace function app.waiting_for(p_flow jsonb, p_applicant uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.identity(w.id) order by w.at, app.identity(w.id) ->> 'name'), '[]'::jsonb)
  from (
    select a as id, min(e.ordinality) as at
    from jsonb_array_elements(p_flow -> 'steps') s
    cross join lateral jsonb_array_elements(s -> 'approvers') with ordinality e
    cross join lateral app.approvers_of(e.value, p_applicant) a
    where s ->> 'status' = 'pending' and not e.value ? 'done'
    group by a
  ) w
$$;

create or replace function app.notify_step(p_flow jsonb, p_applicant uuid, p_title text, p_body text, p_link text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify((w ->> 'id')::uuid, p_title, p_body, p_link)
  from jsonb_array_elements(app.waiting_for(p_flow, p_applicant)) w
  where w ->> 'id' <> p_applicant::text
$$;

-- 'Sari, HR' dari keputusan terakhir pada alur
create or replace function app.last_signer(p_flow jsonb)
returns text language sql immutable set search_path = '' as $$
  select (d ->> 'name') || ', ' || (d ->> 'title')
  from jsonb_array_elements(p_flow -> 'steps') with ordinality s cross join lateral jsonb_array_elements(s.value -> 'decisions') with ordinality d (d, n)
  order by s.ordinality desc, d.n desc limit 1
$$;


-- ----------------------------------------------------------------------------
--  4. TRIGGER
-- ----------------------------------------------------------------------------

-- Struktur organisasi selalu masuk akal: divisi berisi departemen, departemen berisi seksi
create or replace function app.check_unit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_parent smallint;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.departments d where d.parent_id = old.id) then
      raise exception 'Masih ada unit di dalam %. Pindahkan atau hapus dulu.', old.name;
    elsif exists (select 1 from public.employees e where e.department_id = old.id) then
      raise exception 'Masih ada karyawan di %. Pindahkan dulu ke unit lain.', old.name;
    elsif exists (select 1 from public.day_plans p where old.id = any (p.targets)) then
      raise exception '% masih dipakai di pengaturan libur. Ubah atau hapus dulu pengaturannya.', old.name;
    elsif exists (select 1 from public.approval_flows f where old.id::text = any (f.targets)) then
      raise exception '% masih dipakai di template persetujuan. Ubah atau hapus dulu templatenya.', old.name;
    end if;
    return old;
  end if;
  new.name := trim(new.name);
  if new.level = 1 then
    new.parent_id := null;
  end if;
  select d.level into v_parent from public.departments d where d.id = new.parent_id;
  if new.level = 2 and v_parent <> 1 then
    raise exception 'Departemen hanya bisa berada di dalam divisi.';
  elsif new.level = 3 and v_parent is distinct from 2 then
    raise exception 'Seksi harus berada di dalam departemen.';
  elsif tg_op = 'UPDATE' and new.level <> old.level and exists (select 1 from public.departments d where d.parent_id = new.id) then
    raise exception 'Masih ada unit di dalam %. Pindahkan dulu sebelum mengubah tingkatnya.', old.name;
  elsif exists (select 1 from public.departments d where d.id <> new.id and d.level = new.level and d.parent_id is not distinct from new.parent_id and lower(d.name) = lower(new.name)) then
    raise exception '% sudah ada di tempat itu.', new.name;
  end if;
  return new;
end
$$;
create or replace trigger check_unit before insert or update or delete on public.departments for each row execute function app.check_unit();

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
  new.is_workday := app.works_on(new.employee_id, new.work_date);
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

-- Kalender kerja berubah: absensi, lembur, cuti, dan status gaji pada tanggal itu ikut menyesuaikan.
--  p_employees kosong berarti semua karyawan.
create or replace function app.refresh_days(p_from date, p_to date, p_employees uuid[] default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  -- Cuti yang disetujui sebelumnya melewati hari libur ini, sekarang tanggalnya dihitung cuti juga
  insert into public.attendance (employee_id, work_date, status, leave_type, request_id, half_day_off, source, notes)
  select r.employee_id, c.day, t.attendance_status, r.leave_type, r.id, r.half_day_off, 'pengajuan', r.reason
  from app.calendar(p_from, p_to, p_employees) c
  join public.leave_requests r on r.employee_id = c.employee_id and r.status = 'approved' and c.day between r.start_date and r.end_date
  join public.leave_types t on t.code = r.leave_type
  where c.is_workday
  on conflict (employee_id, work_date) do nothing;

  delete from public.attendance a using app.calendar(p_from, p_to, p_employees) c
  where a.employee_id = c.employee_id and a.work_date = c.day and not c.is_workday and a.status = 'alfa' and a.clock_in is null;

  update public.attendance a set updated_at = now() from app.calendar(p_from, p_to, p_employees) c
  where a.employee_id = c.employee_id and a.work_date = c.day and a.is_workday <> c.is_workday;

  update public.overtime_requests r set day_type = case when c.is_workday then 'weekday' else 'holiday' end from app.calendar(p_from, p_to, p_employees) c
  where r.employee_id = c.employee_id and r.work_date = c.day and r.period_id is null and r.status in ('pending', 'approved')
    and r.day_type <> case when c.is_workday then 'weekday' else 'holiday' end;

  update public.leave_requests r set days = w.days
  from (
    select x.id, (select count(*) from app.workdays_of(x.employee_id, x.start_date, x.end_date)) as days
    from public.leave_requests x join public.leave_types t on t.code = x.leave_type
    where x.status in ('pending', 'approved') and x.start_date <= p_to and x.end_date >= p_from and (p_employees is null or x.employee_id = any (p_employees))
      and x.half_day_off is null and not t.count_calendar_days
  ) w
  where r.id = w.id and w.days > 0 and r.days <> w.days;

  update public.payroll_periods set calendar_at = now() where status = 'draft' and start_date <= p_to and end_date >= p_from;
end
$$;

create or replace function app.holiday_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.holiday_date, new.is_off) is not distinct from (old.holiday_date, old.is_off) then
    return null;
  end if;
  if tg_op <> 'DELETE' then
    perform app.refresh_days(new.holiday_date, new.holiday_date);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and new.holiday_date <> old.holiday_date) then
    perform app.refresh_days(old.holiday_date, old.holiday_date);
  end if;
  return null;
end
$$;
create or replace trigger holiday_changed after insert or update or delete on public.holidays
  for each row execute function app.holiday_changed();

-- Susun hari khusus tiap orang dari pengaturan libur. Perorangan didahulukan, lalu seksi, departemen,
-- divisi, dan semua karyawan; pada tingkat yang sama pengaturan terbaru yang dipakai.
create or replace function app.sync_days(p_employees uuid[], p_from date, p_to date)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_year integer;
begin
  if coalesce(p_from > p_to, true) or coalesce(cardinality(p_employees), 0) = 0 then
    -- p_to kosong berarti belum ada satu pun pengaturan libur
    return;
  end if;
  delete from public.employee_days x where x.employee_id = any (p_employees) and x.day between p_from and p_to;
  insert into public.employee_days (employee_id, day, effect, plan_id)
  select distinct on (e.id, g.d) e.id, g.d::date, p.effect, p.id
  from public.employees e
  cross join lateral (select app.unit_path(e.department_id) as ids) u
  join public.day_plans p on p.start_date <= p_to and p.end_date >= p_from
    and case p.scope when 'employee' then e.id = any (p.targets) when 'unit' then p.targets && u.ids else true end
  cross join lateral generate_series(greatest(p.start_date, p_from)::timestamp, least(p.end_date, p_to)::timestamp, interval '1 day') g (d)
  where e.id = any (p_employees) and (cardinality(p.weekdays) = 0 or extract(isodow from g.d)::smallint = any (p.weekdays))
  order by e.id, g.d, array_position(array['employee', 'unit', 'all'], p.scope), (select min(array_position(u.ids, t)) from unnest(p.targets) t), p.created_at desc, p.id;

  -- Potong cuti tanpa pinjaman: hari sebelum hak cutinya mulai, dan hari terakhir yang tidak tertutup saldo, memakai pilihan HR
  update public.employee_days x set effect = p.shortfall
  from public.day_plans p, public.employees e, public.company_settings s
  where p.id = x.plan_id and e.id = x.employee_id and s.id = 1 and x.employee_id = any (p_employees) and x.day between p_from and p_to
    and x.effect = 'potong_cuti' and p.shortfall <> 'pinjam' and x.day < e.join_date + make_interval(months => s.leave_min_service_months);
  for v_year in extract(year from p_from)::int .. extract(year from p_to)::int loop
    continue when not exists (select 1 from public.employee_days x join public.day_plans p on p.id = x.plan_id
      where x.employee_id = any (p_employees) and x.effect = 'potong_cuti' and p.shortfall <> 'pinjam' and x.day between greatest(p_from, make_date(v_year, 1, 1)) and least(p_to, make_date(v_year, 12, 31)));
    update public.employee_days x set effect = o.shortfall
    from (
      select x.employee_id, x.day, p.shortfall, row_number() over (partition by x.employee_id order by x.day desc) as n
      from public.employee_days x join public.day_plans p on p.id = x.plan_id join app.calendar(greatest(p_from, make_date(v_year, 1, 1)), least(p_to, make_date(v_year, 12, 31)), p_employees) c on c.employee_id = x.employee_id and c.day = x.day
      where x.effect = 'potong_cuti' and p.shortfall <> 'pinjam' and c.uses_quota
    ) o
    join public.leave_balances(v_year) b on b.employee_id = o.employee_id
    where x.employee_id = o.employee_id and x.day = o.day and o.n <= ceil(-b.remaining);
  end loop;
  perform app.refresh_days(p_from, p_to, p_employees);
end
$$;

-- Karyawan baru atau yang pindah mengikuti pengaturan libur unitnya. Hari yang sudah lewat tidak berubah.
create or replace function app.placement_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_until date := (select max(p.end_date) from public.day_plans p);
begin
  if v_until is not null then
    perform app.sync_days(array[new.id], case when tg_op = 'INSERT' or new.created_at = now() or new.join_date <> old.join_date then new.join_date else app.today() end, v_until);
  end if;
  return null;
end
$$;
create or replace trigger placement_added after insert on public.employees for each row execute function app.placement_changed();
create or replace trigger placement_changed after update on public.employees for each row
  when ((old.department_id, old.join_date) is distinct from (new.department_id, new.join_date)) execute function app.placement_changed();

create or replace function app.unit_moved()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.sync_days((select array_agg(e.id) from public.employees e where e.department_id = any (app.unit_tree(new.id))),
                        app.today(), (select max(p.end_date) from public.day_plans p));
  return null;
end
$$;
create or replace trigger unit_moved after update on public.departments for each row
  when (old.parent_id is distinct from new.parent_id) execute function app.unit_moved();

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
  if (to_jsonb(new) - coalesce(tg_argv, '{}') - '{updated_at,made_by,changed_by}'::text[]) is distinct from (to_jsonb(old) - coalesce(tg_argv, '{}') - '{updated_at,made_by,changed_by}'::text[]) then
    new.updated_at := now();
  end if;
  return new;
end
$$;
create or replace trigger touch before update on public.employees for each row execute function app.touch('user_id', 'phone', 'email', 'role', 'is_super');
create or replace trigger touch before update on public.employee_details for each row execute function app.touch('address', 'emergency_name', 'emergency_phone');
create or replace trigger touch before update on public.employee_salaries for each row execute function app.touch();
create or replace trigger touch before update on public.payroll_rules for each row execute function app.touch();

-- Cantumkan siapa yang membuat dan terakhir mengubah. Kolom hasil hitungan (di argumen) tidak dianggap perubahan.
create or replace function app.stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_skip text[] := coalesce(tg_argv, '{}') || '{made_by,changed_by,updated_at}'::text[];
begin
  if tg_op = 'INSERT' then
    new.made_by := app.signature();
    return new;
  end if;
  new.made_by := old.made_by;
  new.changed_by := old.changed_by;
  -- Melengkapi data yang baru dibuat di transaksi yang sama bukan perubahan
  if (to_jsonb(new) - v_skip) is distinct from (to_jsonb(old) - v_skip) and (old.made_by ->> 'at')::timestamptz is distinct from now() then
    new.changed_by := coalesce(app.signature(), old.changed_by);
  end if;
  return new;
end
$$;
create or replace trigger stamp before insert or update on public.employees for each row execute function app.stamp('user_id');
create or replace trigger stamp before insert or update on public.employee_salaries for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.employee_documents for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.departments for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.holidays for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.leave_types for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.leave_quotas for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.work_schedules for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.company_settings for each row execute function app.stamp('auto_mark_since');
create or replace trigger stamp before insert or update on public.payroll_rules for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.approval_flows for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.day_plans for each row execute function app.stamp();
create or replace trigger stamp before insert or update on public.attendance for each row execute function app.stamp('is_workday', 'late_minutes', 'early_leave_minutes', 'work_minutes');
create or replace trigger stamp before insert or update on public.payroll_periods for each row execute function app.stamp('trail', 'calculated_at', 'calendar_at');
-- Slip hanya dianggap diubah bila HR mengganti nilainya sendiri, bukan karena dihitung ulang
create or replace trigger stamp before insert or update on public.payslips for each row
  execute function app.stamp('employee', 'attendance', 'overtime', 'income', 'deductions', 'employer', 'tax', 'notes', 'gross', 'total_deductions', 'net', 'lines');
create or replace trigger stamp before insert on public.leave_requests for each row execute function app.stamp();
create or replace trigger stamp before insert on public.overtime_requests for each row execute function app.stamp();
create or replace trigger stamp before insert on public.attendance_corrections for each row execute function app.stamp();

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
    and k not in ('id', 'created_at', 'updated_at', 'user_id', 'employee', 'attendance', 'overtime', 'employer', 'tax', 'calculated_at', 'calendar_at',
                  'author_id', 'body', 'files', 'decided_by', 'decided_at', 'published_at', 'edited_at', 'made_by', 'changed_by', 'flow', 'lines', 'trail',
                  'pinned_by', 'edited_by', 'closed_by', 'post_id', 'path', 'size_bytes', 'built_in');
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
      v_row ->> 'work_date', v_row ->> 'holiday_date', v_row ->> 'period_month', v_row ->> 'start_month', v_row ->> 'year'),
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
create or replace trigger audit after insert or update or delete on public.payroll_rules for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.approval_flows for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.day_plans for each row execute function app.audit();
create or replace trigger audit after insert or update or delete on public.departments for each row execute function app.audit();
create or replace trigger audit after insert or delete on public.employee_documents for each row execute function app.audit();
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

  insert into public.employees (user_id, employee_no, full_name, email, role, is_super, position)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'employee_no'), ''), 'HR001'),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Admin HR'),
    lower(new.email), 'admin', true, 'HR'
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
  select to_jsonb(w) - 'created_at' - 'updated_at' - 'made_by' - 'changed_by' || jsonb_build_object('days', (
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
        'company_name', s.company_name, 'timezone', s.timezone, 'app_name', s.app_name, 'logo_path', s.logo_path, 'icon_path', s.icon_path, 'logo_wide', s.logo_wide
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

-- Akses akun HR hanya diatur Super Admin, supaya HR lain tidak bisa mengambil alih akunnya
create or replace function app.guard_hr(p_employees uuid[])
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.require_admin()).is_super and exists (select 1 from public.employees e where e.id = any (p_employees) and e.role = 'admin') then
    raise exception 'Akses akun HR hanya bisa diatur oleh Super Admin.' using errcode = '42501';
  end if;
end
$$;

create or replace function public.issue_activation_codes(p_employees uuid[])
returns table (employee_id uuid, code text) language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.guard_hr(p_employees);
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
  perform app.guard_hr(array[p_employee]);
  perform app.remove_login(p_employee);
  return app.new_activation(p_employee);
end
$$;


-- ----------------------------------------------------------------------------
--  6. FUNGSI APLIKASI
-- ----------------------------------------------------------------------------

-- Setujui atau tolak ----------------------------------------------------------------------------------
--  Tiga jenis pengajuan dalam satu bentuk, supaya antrean dan riwayatnya dibaca dengan cara yang sama
create or replace view app.requests as
  select 'leave' as kind, r.id, r.employee_id, r.status, r.flow, r.created_at, r.decided_at, r.period_id, r.on_date,
         case when r.is_advance then 'Pinjam Cuti' else t.name end as title, app.fmt_range(r.start_date, r.end_date) as dates, to_jsonb(r) - 'period_id' - 'on_date' as data
  from (select l.*, null::uuid as period_id, l.start_date as on_date from public.leave_requests l) r join public.leave_types t on t.code = r.leave_type
  union all
  select 'overtime', r.id, r.employee_id, r.status, r.flow, r.created_at, r.decided_at, r.period_id, r.work_date, 'Lembur', app.fmt_date(r.work_date), to_jsonb(r)
  from public.overtime_requests r
  union all
  select 'correction', r.id, r.employee_id, r.status, r.flow, r.created_at, r.decided_at, null, r.work_date, 'Koreksi Absen', app.fmt_date(r.work_date), to_jsonb(r)
  from public.attendance_corrections r;

create or replace function app.request_json(r app.requests, p_me uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select r.data || jsonb_build_object(
    'kind', r.kind,
    'employee', (select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_no', e.employee_no, 'role', e.role, 'department', jsonb_build_object('name', d.name))
                 from public.employees e left join public.departments d on d.id = e.department_id where e.id = r.employee_id),
    'can_decide', r.status = 'pending' and app.can_act(r.flow, r.employee_id, p_me),
    'waiting', case when r.status = 'pending' then app.waiting_for(r.flow, r.employee_id) else '[]'::jsonb end
  )
$$;

-- p_scope: 'mine' milik sendiri, 'todo' giliran saya memutuskan, 'watch' menunggu orang lain, 'done' yang sudah diputuskan
create or replace function public.request_feed(p_scope text, p_limit integer default 120)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_team uuid[] := app.team_ids();
begin
  return (
    select coalesce(jsonb_agg((select app.request_json(r, v_me.id) from app.requests r where r.kind = q.kind and r.id = q.id) order by q.at desc), '[]'::jsonb)
    from (
      -- Dipilih dan diurutkan dulu; isi lengkapnya baru disusun untuk yang ditampilkan
      select r.kind, r.id, case when p_scope = 'done' then r.decided_at else r.created_at end as at
      from app.requests r
      where case p_scope
        when 'mine' then r.employee_id = v_me.id
        when 'todo' then r.status = 'pending' and app.can_act(r.flow, r.employee_id, v_me.id)
        when 'watch' then r.status = 'pending' and not app.can_act(r.flow, r.employee_id, v_me.id)
          and (v_me.role = 'admin' or r.employee_id = any (v_team) or app.in_flow(r.flow, r.employee_id, v_me.id))
        when 'done' then r.status in ('approved', 'rejected')
          and (v_me.role = 'admin' or r.employee_id = any (v_team) or jsonb_path_exists(r.flow, '$.steps[*].decisions[*] ? (@.id == $me)', jsonb_build_object('me', v_me.id)))
        else false end
      order by at desc limit least(p_limit, 500)
    ) q
  );
end
$$;

-- Satu pengajuan lengkap dengan bahan untuk memutuskannya
create or replace function public.open_request(p_kind text, p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  r app.requests;
  v_json jsonb;
begin
  select * into r from app.requests q where q.kind = p_kind and q.id = p_id;
  if r.id is null or not (r.employee_id = v_me.id or v_me.role = 'admin' or r.employee_id = any (app.team_ids()) or app.in_flow(r.flow, r.employee_id, v_me.id)) then
    return null;
  end if;
  update public.notifications set read_at = now() where employee_id = v_me.id and link = '#/pengajuan/' || p_kind || '/' || p_id and read_at is null;
  v_json := app.request_json(r, v_me.id);
  return v_json || jsonb_build_object(
    'can_override', r.status = 'pending' and v_me.is_super and not (v_json ->> 'can_decide')::boolean,
    'balance', case when p_kind = 'leave' and (select t.uses_quota from public.leave_types t where t.code = r.data ->> 'leave_type')
      then (select to_jsonb(b) from public.leave_balances(extract(year from r.on_date)::int, r.employee_id) b) end,
    'record', case when p_kind <> 'leave' then (select jsonb_build_object('clock_in', a.clock_in, 'clock_out', a.clock_out) from public.attendance a where a.employee_id = r.employee_id and a.work_date = r.on_date) end,
    'hours_day', case when p_kind = 'overtime' then app.overtime_hours(r.employee_id, r.on_date, r.on_date) end,
    'hours_week', case when p_kind = 'overtime' then app.overtime_hours(r.employee_id, date_trunc('week', r.on_date)::date, date_trunc('week', r.on_date)::date + 6) end
  );
end
$$;

create or replace function public.decide_request(p_kind text, p_id uuid, p_approve boolean, p_note text default '')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_note text := trim(coalesce(p_note, ''));
  v_link text := '#/pengajuan/' || p_kind || '/' || p_id;
  v_flow jsonb;
  v_status text;
  r app.requests;
begin
  if not p_approve and length(v_note) < 3 then
    raise exception 'Tulis alasan penolakan supaya karyawan tahu.';
  end if;
  if p_kind = 'leave' then perform 1 from public.leave_requests where id = p_id for update;
  elsif p_kind = 'overtime' then perform 1 from public.overtime_requests where id = p_id for update;
  else perform 1 from public.attendance_corrections where id = p_id for update; end if;
  select * into r from app.requests q where q.kind = p_kind and q.id = p_id;
  if r.id is null or r.status <> 'pending' then
    raise exception 'Pengajuan ini sudah diputuskan atau dibatalkan.';
  end if;

  v_flow := app.decide_flow(r.flow, r.employee_id, p_approve, v_note);
  v_status := app.flow_result(v_flow);
  if p_kind = 'leave' then
    update public.leave_requests set flow = v_flow, status = v_status, decision_note = v_note,
      decided_by = case when v_status <> 'pending' then v_me.id end, decided_at = case when v_status <> 'pending' then now() end where id = p_id;
    if v_status = 'approved' then perform app.apply_leave(p_id); end if;
  elsif p_kind = 'overtime' then
    update public.overtime_requests set flow = v_flow, status = v_status, decision_note = v_note,
      decided_by = case when v_status <> 'pending' then v_me.id end, decided_at = case when v_status <> 'pending' then now() end where id = p_id;
  else
    update public.attendance_corrections set flow = v_flow, status = v_status, decision_note = v_note,
      decided_by = case when v_status <> 'pending' then v_me.id end, decided_at = case when v_status <> 'pending' then now() end where id = p_id;
    if v_status = 'approved' then perform app.apply_correction(p_id); end if;
  end if;

  -- Ajakan memutuskan yang sudah terjawab tidak perlu tampil sebagai belum dibaca
  update public.notifications set read_at = now() where link = v_link and employee_id <> r.employee_id and read_at is null;
  if v_status = 'pending' then
    perform app.notify_step(v_flow, r.employee_id, 'Pengajuan ' || r.title, (select e.full_name from public.employees e where e.id = r.employee_id) || ', ' || r.dates, v_link);
  end if;
  if r.employee_id <> v_me.id then
    perform app.notify(r.employee_id,
      r.title || case v_status when 'approved' then ' Disetujui' when 'rejected' then ' Ditolak' else ' Diproses' end,
      case when v_status = 'rejected' then 'Oleh ' else 'Disetujui ' end || app.last_signer(v_flow) || '. ' || r.dates
        || case when v_status = 'pending' then '. Menunggu ' || (select string_agg(w ->> 'name', ', ') from jsonb_array_elements(app.waiting_for(v_flow, r.employee_id)) w) else '' end
        || case when v_note <> '' then '. ' || v_note else '' end, v_link);
  end if;
end
$$;

-- Batalkan: karyawan untuk yang masih menunggu atau yang belum dimulai; HR kapan saja -------------------
create or replace function public.cancel_request(p_kind text, p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_link text := '#/pengajuan/' || p_kind || '/' || p_id;
  v_flow jsonb;
  r app.requests;
begin
  if p_kind = 'leave' then perform 1 from public.leave_requests where id = p_id for update;
  elsif p_kind = 'overtime' then perform 1 from public.overtime_requests where id = p_id for update;
  else perform 1 from public.attendance_corrections where id = p_id for update; end if;
  select * into r from app.requests q where q.kind = p_kind and q.id = p_id;

  if r.id is null or (r.employee_id <> v_me.id and v_me.role <> 'admin') then
    raise exception 'Pengajuan tidak ditemukan.' using errcode = '42501';
  elsif r.status not in ('pending', 'approved') then
    raise exception 'Pengajuan ini sudah ditolak atau dibatalkan.';
  elsif r.status = 'approved' and p_kind = 'correction' then
    raise exception 'Koreksi yang sudah disetujui tidak bisa dibatalkan. Ajukan koreksi baru.';
  elsif r.status = 'approved' and v_me.role <> 'admin' and r.on_date <= app.today() then
    raise exception 'Pengajuan yang sudah berjalan hanya bisa dibatalkan oleh HR.';
  elsif r.period_id is not null then
    raise exception 'Lembur ini sudah masuk slip gaji yang ditutup.';
  end if;

  v_flow := r.flow || jsonb_build_object('cancelled', app.signature());
  if p_kind = 'leave' then
    if r.status = 'approved' then perform app.revert_leave(p_id); end if;
    update public.leave_requests set status = 'cancelled', flow = v_flow where id = p_id;
  elsif p_kind = 'overtime' then
    update public.overtime_requests set status = 'cancelled', flow = v_flow where id = p_id;
  else
    update public.attendance_corrections set status = 'cancelled', flow = v_flow where id = p_id;
  end if;

  update public.notifications set read_at = now() where link = v_link and employee_id <> r.employee_id and read_at is null;
  if r.employee_id <> v_me.id then
    perform app.notify(r.employee_id, r.title || ' Dibatalkan', 'Oleh ' || (v_flow -> 'cancelled' ->> 'name') || ', ' || (v_flow -> 'cancelled' ->> 'title') || '. ' || r.dates, v_link);
  elsif r.status = 'approved' then
    -- Beri tahu yang sudah terlanjur menyetujui
    perform app.notify(x.id, r.title || ' Dibatalkan', v_me.full_name || ', ' || r.dates, v_link)
    from (select distinct (d ->> 'id')::uuid as id from jsonb_path_query(r.flow, '$.steps[*].decisions[*]') d) x
    join public.employees e on e.id = x.id and e.user_id is not null and e.id <> v_me.id;
  end if;
end
$$;

-- Sematan yang masih berlaku. Tanpa batas waktu berarti selamanya.
create or replace function app.is_pinned(p_pinned boolean, p_until timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select p_pinned and (p_until is null or p_until > now())
$$;

-- Kritik dan saran: dari siapa pun ke HR, pengirimnya anonim ----------------------------------------------------------------------
--  Nama pengirim tidak pernah ikut dikirim ke aplikasi, tidak masuk riwayat perubahan, dan
--  tulisan pengirim hanya menyebut tanggalnya. HR yang membalas selalu tertulis namanya.
create or replace function app.is_feedback_sender(p_feedback uuid, p_me uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.feedback_senders s where s.feedback_id = p_feedback and s.employee_id = p_me)
$$;

-- HR membaca yang ditujukan ke semua HR atau ke dirinya; Super Admin juga membaca yang penerimanya sudah bukan HR
create or replace function app.can_read_feedback(f app.feedback, p_me public.employees)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_me.role = 'admin' and (f.recipient_id is null or f.recipient_id = p_me.id
    or (p_me.is_super and not exists (select 1 from public.employees e where e.id = f.recipient_id and e.role = 'admin' and e.status = 'active')))
$$;

create or replace function app.feedback_json(f app.feedback, p_me uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'category', f.category, 'title', f.title, 'excerpt', left(regexp_replace(f.body, '\s+', ' ', 'g'), 260),
    'sent_on', (f.created_at at time zone s.timezone)::date, 'last_on', (f.last_at at time zone s.timezone)::date,
    'recipient', app.identity(f.recipient_id), 'closed_by', f.closed_by, 'mine', app.is_feedback_sender(f.id, p_me),
    'pinned', app.is_pinned(f.pinned, f.pinned_until), 'pinned_until', f.pinned_until, 'pinned_by', f.pinned_by,
    'replies', (select count(*) from app.feedback_replies r where r.feedback_id = f.id),
    'read', f.last_at <= coalesce((select r.read_at from app.feedback_reads r where r.feedback_id = f.id and r.employee_id = p_me), '-infinity')
  )
  from public.company_settings s where s.id = 1
$$;

-- Kritik dan saran yang punya kabar baru untuk orang ini
create or replace function app.unread_feedback(p_me public.employees)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.feedback f
  where (app.is_feedback_sender(f.id, p_me.id) or app.can_read_feedback(f, p_me))
    and f.last_at > coalesce((select r.read_at from app.feedback_reads r where r.feedback_id = f.id and r.employee_id = p_me.id), '-infinity')
$$;

-- p_scope: 'inbox' untuk HR, 'mine' yang pernah saya kirim
create or replace function public.feedback_feed(p_scope text default 'mine', p_category text default null, p_closed boolean default null, p_search text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_find text := '%' || regexp_replace(trim(coalesce(p_search, '')), '([%_\\])', '\\\1', 'g') || '%';
begin
  return (
    select coalesce(jsonb_agg(app.feedback_json(q.f, v_me.id) order by q.top desc, q.at desc), '[]'::jsonb)
    from (
      select f, app.is_pinned(f.pinned, f.pinned_until) as top, f.last_at as at from app.feedback f
      where case p_scope when 'inbox' then app.can_read_feedback(f, v_me) else app.is_feedback_sender(f.id, v_me.id) end
        and (p_category is null or f.category = p_category) and (p_closed is null or p_closed = (f.closed_by is not null))
        and (f.title ilike v_find or f.body ilike v_find)
      order by top desc, at desc limit 200
    ) q
  );
end
$$;

create or replace function public.open_feedback(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  f app.feedback;
  v_mine boolean := app.is_feedback_sender(p_id, v_me.id);
begin
  select * into f from app.feedback where id = p_id;
  if f.id is null or not (v_mine or app.can_read_feedback(f, v_me)) then
    return null;
  end if;
  insert into app.feedback_reads (feedback_id, employee_id) values (f.id, v_me.id)
  on conflict (feedback_id, employee_id) do update set read_at = now();
  update public.notifications set read_at = now() where employee_id = v_me.id and link = '#/saran/' || f.id and read_at is null;
  return app.feedback_json(f, v_me.id) || jsonb_build_object(
    'body', f.body, 'can_manage', app.can_read_feedback(f, v_me),
    'thread', (select coalesce(jsonb_agg(
        case when r.author is null
          then jsonb_build_object('id', r.id, 'body', r.body, 'on', (r.created_at at time zone s.timezone)::date, 'mine', v_mine)
          else jsonb_build_object('id', r.id, 'body', r.body, 'author', r.author, 'mine', r.author ->> 'id' = v_me.id::text) end order by r.created_at), '[]'::jsonb)
      from app.feedback_replies r cross join public.company_settings s where s.id = 1 and r.feedback_id = f.id)
  );
end
$$;

-- Kabari HR yang dituju. Judulnya tidak menyebut pengirim.
create or replace function app.notify_feedback(f app.feedback, p_except uuid, p_title text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(e.id, p_title, f.title, '#/saran/' || f.id)
  from public.employees e where e.status = 'active' and e.user_id is not null and e.id <> p_except and app.can_read_feedback(f, e)
$$;

create or replace function public.send_feedback(p_category text, p_title text, p_body text, p_recipient uuid default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  f app.feedback;
begin
  if p_category not in ('kritik', 'saran') then
    raise exception 'Pilih kritik atau saran.';
  elsif length(trim(coalesce(p_title, ''))) not between 3 and 120 then
    raise exception 'Tulis judul 3 sampai 120 huruf.';
  elsif length(trim(coalesce(p_body, ''))) not between 3 and 5000 then
    raise exception 'Tulis isinya 3 sampai 5.000 huruf.';
  elsif p_recipient is not null and not exists (select 1 from public.employees e where e.id = p_recipient and e.role = 'admin' and e.status = 'active') then
    raise exception 'Penerimanya harus HR yang masih aktif.';
  elsif (select count(*) from app.feedback_senders s join app.feedback x on x.id = s.feedback_id where s.employee_id = v_me.id and x.created_at > now() - interval '1 day') >= 5 then
    raise exception 'Paling banyak 5 kritik atau saran dalam sehari. Lanjutkan besok, atau tulis di percakapan yang sudah ada.';
  end if;
  insert into app.feedback (category, title, body, recipient_id) values (p_category, trim(p_title), trim(p_body), p_recipient) returning * into f;
  insert into app.feedback_senders (feedback_id, employee_id) values (f.id, v_me.id);
  insert into app.feedback_reads (feedback_id, employee_id) values (f.id, v_me.id);
  perform app.notify_feedback(f, v_me.id, case p_category when 'kritik' then 'Kritik Baru' else 'Saran Baru' end);
  return f.id;
end
$$;

-- Balasan pengirim tetap anonim, balasan HR selalu bernama
create or replace function public.reply_feedback(p_id uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_mine boolean := app.is_feedback_sender(p_id, v_me.id);
  f app.feedback;
begin
  select * into f from app.feedback where id = p_id for update;
  if f.id is null or not (v_mine or app.can_read_feedback(f, v_me)) then
    raise exception 'Percakapan ini tidak ditemukan.' using errcode = '42501';
  elsif f.closed_by is not null then
    raise exception 'Percakapan ini sudah ditandai selesai. Buka lagi untuk membalas.';
  elsif length(trim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Tulis balasan, paling panjang 2.000 huruf.';
  end if;
  insert into app.feedback_replies (feedback_id, author, body) values (p_id, case when not v_mine then app.signature() end, trim(p_body));
  update app.feedback set last_at = now() where id = p_id;
  insert into app.feedback_reads (feedback_id, employee_id) values (p_id, v_me.id) on conflict (feedback_id, employee_id) do update set read_at = now();
  if v_mine then
    perform app.notify_feedback(f, v_me.id, 'Balasan Pengirim ' || initcap(f.category));
  else
    perform app.notify(s.employee_id, 'Balasan Untuk ' || initcap(f.category) || ' Anda', (app.identity(v_me.id) ->> 'name') || ', ' || (app.identity(v_me.id) ->> 'title') || ' di ' || f.title, '#/saran/' || p_id)
    from app.feedback_senders s where s.feedback_id = p_id;
  end if;
end
$$;

-- Tandai selesai atau buka lagi (HR dan pengirim), dan sematkan (HR)
create or replace function public.set_feedback(p_id uuid, p_closed boolean default null, p_pinned boolean default null, p_until timestamptz default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_mine boolean := app.is_feedback_sender(p_id, v_me.id);
  f app.feedback;
begin
  select * into f from app.feedback where id = p_id for update;
  if f.id is null or not (v_mine or app.can_read_feedback(f, v_me)) or (p_pinned is not null and not app.can_read_feedback(f, v_me)) then
    raise exception 'Percakapan ini tidak ditemukan.' using errcode = '42501';
  elsif p_pinned and p_until <= now() then
    raise exception 'Batas waktu sematan harus setelah sekarang.';
  end if;
  update app.feedback
  set closed_by = case when p_closed is null then closed_by when p_closed then case when v_mine then '{"name": "Pengirim"}'::jsonb || jsonb_build_object('at', app.today()) else app.signature() end end,
      pinned = coalesce(p_pinned, pinned), pinned_until = case when p_pinned is null then pinned_until when p_pinned then p_until end,
      pinned_by = case when p_pinned is null then pinned_by when p_pinned then app.signature() end
  where id = p_id;
  if p_closed and not v_mine then
    perform app.notify(s.employee_id, initcap(f.category) || ' Anda Ditandai Selesai', (app.identity(v_me.id) ->> 'name') || ', ' || (app.identity(v_me.id) ->> 'title') || '. ' || f.title, '#/saran/' || p_id)
    from app.feedback_senders s where s.feedback_id = p_id;
  end if;
end
$$;

-- Hanya pengirimnya yang bisa menghapus
create or replace function public.delete_feedback(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app.is_feedback_sender(p_id, (app.current_employee()).id) then
    raise exception 'Hanya pengirimnya yang bisa menghapus percakapan ini.' using errcode = '42501';
  end if;
  delete from app.feedback where id = p_id;
  delete from public.notifications where link = '#/saran/' || p_id;
end
$$;

-- Nama HR yang bisa dipilih sebagai penerima
create or replace function public.hr_names()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name) order by e.full_name), '[]'::jsonb)
  from public.employees e where app.me() is not null and e.role = 'admin' and e.status = 'active' and e.user_id is not null and e.id <> app.me()
$$;

-- Semua yang dibutuhkan kerangka aplikasi dalam satu panggilan -------------------
-- Pengajuan yang menunggu keputusan orang ini
create or replace function app.pending_count(p_me uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.requests r where r.status = 'pending' and app.can_act(r.flow, r.employee_id, p_me)
$$;

-- Hari khusus hasil pengaturan libur: milik sendiri, timnya (atasan), atau semua karyawan (HR)
create or replace function public.special_days(p_from date, p_to date)
returns table (employee_id uuid, day date, effect text, name text) language sql stable security definer set search_path = '' as $$
  select x.employee_id, x.day, x.effect, p.name
  from public.employee_days x join public.day_plans p on p.id = x.plan_id
  where x.day between p_from and p_to
    and ((select app.is_admin()) or x.employee_id = (select app.me()) or x.employee_id = any ((select app.team_ids())::uuid[]))
$$;

create or replace function public.bootstrap()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_pending integer := app.pending_count(v_me.id);
begin
  return jsonb_build_object(
    'me', to_jsonb(v_me) - 'made_by' - 'changed_by' || jsonb_build_object('department', (select d.name from public.departments d where d.id = v_me.department_id)),
    'settings', (select to_jsonb(s) from public.company_settings s where s.id = 1),
    'schedules', (select jsonb_agg(app.schedule_json(w) || jsonb_build_object('made_by', w.made_by, 'changed_by', w.changed_by) order by w.end_date is null, w.start_date desc) from public.work_schedules w),
    'leave_types', (select coalesce(jsonb_agg(t order by t.sort_order, t.name), '[]'::jsonb) from public.leave_types t),
    'holidays', (select coalesce(jsonb_agg(h order by h.holiday_date), '[]'::jsonb) from public.holidays h
                 where h.holiday_date between app.today() - 400 and app.today() + 800),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'level', d.level, 'parent_id', d.parent_id) order by lower(d.name)), '[]'::jsonb) from public.departments d),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'effect', x.effect, 'name', x.name)), '[]'::jsonb) from public.special_days(app.today() - 400, app.today() + 400) x where x.employee_id = v_me.id),
    'unread', (select count(*) from public.notifications n where n.employee_id = v_me.id and n.read_at is null),
    'pending', v_pending,
    -- Punya menu Persetujuan: HR, atasan, orang yang disebut di template, atau yang sedang ditunggu keputusannya
    'approver', v_me.role <> 'employee' or v_pending > 0
                or exists (select 1 from public.approval_flows f where f.is_active and jsonb_path_exists(f.steps, '$[*].approvers[*] ? (@.id == $me)', jsonb_build_object('me', v_me.id))),
    'unread_posts', (select count(*) from public.posts p
                     where p.status = 'published' and p.author_id <> v_me.id and p.published_at > v_me.created_at
                       and not exists (select 1 from public.post_reads r where r.post_id = p.id and r.employee_id = v_me.id)),
    'pending_posts', (select count(*) from public.posts p where p.status = 'pending' and app.can_act(p.flow, p.author_id, v_me.id)),
    'unread_feedback', app.unread_feedback(v_me),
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
create or replace function public.leave_balances(p_year integer, p_employee uuid default null)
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
    join app.quota_days((select min(since) from who), (select max(until) from who), (select array_agg(id) from who)) j on j.employee_id = w.id and j.day between w.since and w.until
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
  cross join lateral app.workdays_of(r.employee_id, r.start_date, r.end_date) d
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

-- Aturan gaji yang berlaku pada suatu tanggal
create or replace function app.rules_on(p_date date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select r.rules from public.payroll_rules r where r.start_month <= p_date order by r.start_month desc limit 1
$$;

-- Aturan pertama menjadi pegangan semua bulan sebelumnya, jadi tidak boleh dihapus
create or replace function app.first_rules()
returns date language sql stable security definer set search_path = '' as $$
  select min(r.start_month) from public.payroll_rules r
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
    if not app.works_on(v_emp.id, p_start) then
      raise exception 'Tanggal yang dipilih bukan hari kerja.';
    end if;
    v_days := 0.5;
  elsif v_type.count_calendar_days then
    v_days := p_end - p_start + 1;
  else
    select count(*) into v_days from app.workdays_of(v_emp.id, p_start, p_end);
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

  insert into public.leave_requests (employee_id, leave_type, start_date, end_date, half_day_off, days, reason, attachment_path, is_advance, created_by, flow)
  values (v_emp.id, v_type.code, p_start, p_end, case when v_type.attendance_status = 'setengah_hari' then p_half_day_off end,
          v_days, trim(p_reason), nullif(p_attachment, ''), v_advance, v_me.id, app.new_flow(v_emp.id, case when v_advance then 'pinjam_cuti' else v_type.code end))
  returning * into v_row;

  if p_approve and v_me.role = 'admin' and app.can_act(v_row.flow, v_emp.id, v_me.id) then
    perform public.decide_request('leave', v_row.id, true, '');
    select * into v_row from public.leave_requests where id = v_row.id;
  else
    perform app.notify_step(v_row.flow, v_emp.id, 'Pengajuan ' || case when v_advance then 'Pinjam Cuti' else v_type.name end,
      v_emp.full_name || ', ' || app.fmt_range(p_start, p_end), '#/pengajuan/leave/' || v_row.id);
  end if;
  return v_row;
end
$$;

-- Jam lembur hari kerja yang menunggu atau disetujui pada rentang tanggal, untuk batas sehari dan seminggu
create or replace function app.overtime_hours(p_employee uuid, p_from date, p_to date)
returns numeric language sql stable security definer set search_path = '' as $$
  select trim_scale(coalesce(sum(r.hours), 0)) from public.overtime_requests r
  where r.employee_id = p_employee and r.work_date between p_from and p_to and r.day_type = 'weekday' and r.status in ('pending', 'approved')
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
  v_rule jsonb := app.rules_on(p_date) -> 'overtime';
  v_week date := date_trunc('week', p_date)::date;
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
  v_workday := app.works_on(v_emp.id, p_date);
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
  -- Batas lembur hari kerja. Hanya ditolak bila HR memilih begitu; selain itu cukup diingatkan di layar.
  if v_workday and v_rule ->> 'limit' = 'block' then
    if app.overtime_hours(v_emp.id, p_date, p_date) + v_minutes / 60.0 > (v_rule ->> 'max_day')::numeric then
      raise exception 'Lembur hari kerja paling banyak % jam sehari.', replace(v_rule ->> 'max_day', '.', ',');
    elsif app.overtime_hours(v_emp.id, v_week, v_week + 6) + v_minutes / 60.0 > (v_rule ->> 'max_week')::numeric then
      raise exception 'Lembur hari kerja paling banyak % jam seminggu.', replace(v_rule ->> 'max_week', '.', ',');
    end if;
  end if;

  insert into public.overtime_requests (employee_id, work_date, start_time, end_time, break_minutes, hours, day_type, reason, created_by, flow)
  values (v_emp.id, p_date, p_start, p_end, coalesce(p_break_minutes, 0), round(v_minutes / 60.0, 2),
          case when v_workday then 'weekday' else 'holiday' end, trim(p_reason), v_me.id, app.new_flow(v_emp.id, 'lembur'))
  returning * into v_row;

  if p_approve and v_me.role = 'admin' and app.can_act(v_row.flow, v_emp.id, v_me.id) then
    perform public.decide_request('overtime', v_row.id, true, '');
    select * into v_row from public.overtime_requests where id = v_row.id;
  else
    perform app.notify_step(v_row.flow, v_emp.id, 'Pengajuan Lembur',
      v_emp.full_name || ', ' || app.fmt_date(p_date) || ' (' || replace(trim_scale(v_row.hours)::text, '.', ',') || ' jam)', '#/pengajuan/overtime/' || v_row.id);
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
  insert into public.attendance_corrections (employee_id, work_date, clock_in, clock_out, reason, flow)
  values (v_me.id, p_date, p_clock_in, p_clock_out, trim(p_reason), app.new_flow(v_me.id, 'koreksi'))
  returning * into v_row;
  perform app.notify_step(v_row.flow, v_me.id, 'Pengajuan Koreksi Absen', v_me.full_name || ', ' || app.fmt_date(p_date), '#/pengajuan/correction/' || v_row.id);
  return v_row;
end
$$;

-- Template persetujuan: hanya Super Admin yang mengubah ---------------------------------------------------
create or replace function public.save_flow(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.approval_flows;
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_scope text := coalesce(p ->> 'scope', 'all');
  v_targets text[] := array(select jsonb_array_elements_text(coalesce(p -> 'targets', '[]'::jsonb)));
  v_steps jsonb;
begin
  perform app.require_super();
  select * into v_old from public.approval_flows where id = v_id;
  if length(trim(coalesce(p ->> 'name', ''))) = 0 then
    raise exception 'Isi nama templatenya.';
  elsif v_scope <> 'all' and cardinality(v_targets) = 0 then
    raise exception 'Pilih siapa saja yang memakai template ini.';
  end if;
  -- Simpan seperlunya: nama orang selalu dibaca dari data karyawan
  select jsonb_agg(jsonb_build_object(
    'name', coalesce(nullif(trim(s.value ->> 'name'), ''), 'Tahap ' || s.ordinality), 'mode', case when s.value ->> 'mode' = 'all' then 'all' else 'any' end,
    'approvers', (select jsonb_agg(case when e ->> 'type' = 'person' then jsonb_build_object('type', 'person', 'id', e ->> 'id')
                                       when e ->> 'level' in ('1', '2', '3') then jsonb_build_object('type', e ->> 'type', 'level', (e ->> 'level')::int) else jsonb_build_object('type', e ->> 'type') end)
                  from jsonb_array_elements(s.value -> 'approvers') e where e ->> 'type' in ('manager', 'hr', 'super') or (e ->> 'type' = 'person' and (e ->> 'id') is not null))
  ) order by s.ordinality) into v_steps
  from jsonb_array_elements(p -> 'steps') with ordinality s;
  if v_steps is null or jsonb_path_exists(v_steps, '$[*] ? (@.approvers == null)') then
    raise exception 'Setiap tahap harus punya minimal satu orang yang menyetujui.';
  end if;

  insert into public.approval_flows (id, name, kinds, scope, targets, steps, is_active)
  values (v_id, trim(p ->> 'name'), array(select jsonb_array_elements_text(coalesce(p -> 'kinds', '[]'::jsonb))), v_scope, case when v_scope = 'all' then '{}' else v_targets end,
          v_steps, coalesce((p ->> 'is_active')::boolean, true))
  on conflict (id) do update
    set name = excluded.name, steps = excluded.steps,
        kinds = case when approval_flows.built_in then approval_flows.kinds else excluded.kinds end,
        scope = case when approval_flows.built_in then 'all' else excluded.scope end,
        targets = case when approval_flows.built_in then '{}' else excluded.targets end,
        is_active = approval_flows.built_in or excluded.is_active;
  return v_id;
end
$$;

create or replace function public.delete_flow(p_flow uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_super();
  delete from public.approval_flows where id = p_flow and not built_in;
  if not found then
    raise exception 'Template bawaan tidak bisa dihapus, tetapi tahapnya bisa diubah.';
  end if;
end
$$;

-- Template dan nama-nama yang dipakai bila karyawan ini mengajukan jenis itu. Karyawan boleh melihat alurnya sendiri.
create or replace function public.preview_flow(p_employee uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_flow jsonb;
begin
  if p_employee <> (app.current_employee()).id then
    perform app.require_admin();
  end if;
  v_flow := app.new_flow(p_employee, p_kind, p_kind = 'informasi');
  return v_flow || jsonb_build_object('steps', (
    select jsonb_agg(s || jsonb_build_object('people', (
      select coalesce(jsonb_agg(app.identity(x.a) order by app.identity(x.a) ->> 'name'), '[]'::jsonb)
      from (select distinct a from jsonb_array_elements(s -> 'approvers') e cross join lateral app.approvers_of(e, p_employee) a) x
    ))) from jsonb_array_elements(v_flow -> 'steps') s
  ));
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
    select w as work_date from app.workdays_of(e.id, p_from, p_to) w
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
  select e.id, d.day
  from app.calendar(p_from, p_to) d
  join public.employees e on e.id = d.employee_id and d.day between e.join_date and coalesce(e.resign_date, d.day)
  where d.is_workday and (e.status = 'active' or e.resign_date >= p_from)
    and not exists (select 1 from public.attendance a where a.employee_id = e.id and a.work_date = d.day)
    and not exists (select 1 from public.leave_requests r where r.employee_id = e.id and r.status = 'pending' and d.day between r.start_date and r.end_date)
    and not exists (select 1 from public.attendance_corrections c where c.employee_id = e.id and c.status = 'pending' and c.work_date = d.day)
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
--  workdays: hari kerja selama ia bekerja di rentang itu. period_workdays: seandainya bekerja penuh, dasar prorata.
--  paid: hari yang dijalani, dasar komponen harian seperti uang makan. libur = masuk di hari libur.
--  unpaid_off: libur tanpa upah yang diatur HR, sudah termasuk di unpaid_days.
create or replace function public.attendance_summary(p_from date, p_to date, p_employee uuid default null)
returns table (
  employee_id uuid, workdays integer, period_workdays integer, hadir integer, setengah_hari integer, izin integer, sakit integer,
  cuti integer, cuti_khusus integer, cuti_pengganti integer, dinas integer, training integer, alfa integer, cuti_bersama integer,
  late_count integer, late_minutes integer, early_count integer, early_minutes integer, work_minutes integer,
  missing_days integer, open_days integer, unpaid_days integer, premium_void text[], paid jsonb, unpaid_off integer
)
language sql stable security invoker set search_path = '' as $$
  with who as (
    select e.id, e.join_date, coalesce(e.resign_date, p_to) as last_date from public.employees e
    where e.join_date <= p_to and (e.status = 'active' or e.resign_date >= p_from) and (p_employee is null or e.id = p_employee)
  ), cal as (
    select w.id, count(*) filter (where c.is_workday)::int as period, count(*) filter (where c.is_workday and i.employed)::int as total,
      count(*) filter (where c.is_workday and i.employed and c.day < (select app.today()))::int as elapsed, count(*) filter (where c.is_joint and i.employed)::int as joint,
      count(*) filter (where c.is_unpaid and i.employed and x.clock_in is null)::int as unpaid
    from app.calendar(p_from, p_to, (select coalesce(array_agg(id), '{}') from who)) c
    join who w on w.id = c.employee_id
    cross join lateral (select c.day between w.join_date and w.last_date as employed) i
    left join public.attendance x on c.is_unpaid and x.employee_id = w.id and x.work_date = c.day
    group by 1
  ), agg as (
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
      count(*) filter (where a.clock_in is not null and a.clock_out is null and a.work_date < (select app.today()))::int as open_days,
      count(*) filter (where a.is_workday and (a.status = 'alfa' or t.deduct_salary))::int as unpaid_days,
      array_remove(array_agg(distinct t.name) filter (where t.voids_premium), null) as premium_void,
      jsonb_build_object(
        'hadir', count(*) filter (where a.is_workday and a.status = 'hadir'), 'setengah_hari', count(*) filter (where a.is_workday and a.status = 'setengah_hari'),
        'dinas', count(*) filter (where a.is_workday and a.status = 'dinas'), 'training', count(*) filter (where a.is_workday and a.status = 'training'),
        'libur', count(*) filter (where not a.is_workday and a.clock_in is not null)
      ) as paid
    from public.attendance a
    left join public.leave_types t on t.code = a.leave_type
    where a.work_date between p_from and p_to and (p_employee is null or a.employee_id = p_employee)
    group by 1
  )
  select w.id, w.total, w.period, coalesce(a.hadir, 0), coalesce(a.setengah_hari, 0), coalesce(a.izin, 0), coalesce(a.sakit, 0),
    coalesce(a.cuti, 0), coalesce(a.cuti_khusus, 0), coalesce(a.cuti_pengganti, 0), coalesce(a.dinas, 0), coalesce(a.training, 0), coalesce(a.alfa, 0),
    w.joint, coalesce(a.late_count, 0), coalesce(a.late_minutes, 0), coalesce(a.early_count, 0), coalesce(a.early_minutes, 0), coalesce(a.work_minutes, 0),
    greatest(0, w.elapsed - coalesce(a.recorded, 0)), coalesce(a.open_days, 0), coalesce(a.unpaid_days, 0) + w.unpaid, coalesce(a.premium_void, '{}'),
    coalesce(a.paid, '{"hadir": 0, "setengah_hari": 0, "dinas": 0, "training": 0, "libur": 0}'::jsonb), w.unpaid
  from cal w left join agg a on a.employee_id = w.id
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
  select coalesce(a.work_date, w.day), count(a.id) filter (where a.status in ('hadir', 'setengah_hari', 'dinas', 'training'))::int,
    count(a.id) filter (where a.late_minutes > 0)::int,
    count(a.id) filter (where a.status in ('izin', 'sakit', 'cuti', 'cuti_khusus', 'cuti_pengganti'))::int,
    count(a.id) filter (where a.status = 'alfa')::int
  from (select * from public.attendance x where x.work_date between p_from and p_to) a
  full join app.workdays(p_from, p_to) w (day) on w.day = a.work_date
  group by 1
  -- Hari kerja perusahaan, ditambah hari yang hanya masuk untuk unit atau orang tertentu
  having bool_or(w.day is not null or a.is_workday)
  order by 1
$$;

-- Pengaturan libur per unit atau perorangan --------------------------------------------------------------------------
--  Siapa saja yang termasuk sasarannya sekarang
create or replace function app.plan_people(p public.day_plans)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.employees e
  where case p.scope when 'employee' then e.id = any (p.targets) when 'unit' then p.targets && app.unit_path(e.department_id) else true end
$$;

--  Kabari yang terkena, hanya untuk tanggal yang belum lewat
create or replace function app.notify_plan(p public.day_plans, p_people uuid[], p_title text)
returns void language sql volatile security definer set search_path = '' as $$
  select app.notify(e.id, p_title, p.name || '. '
      || coalesce('Setiap ' || (select string_agg((array['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'])[d], ', ' order by d) from unnest(p.weekdays) d) || ', ', '')
      || app.fmt_range(p.start_date, p.end_date) || '. Diatur ' || (app.signature() ->> 'name') || ', HR.',
    '#/absensi?bulan=' || to_char(greatest(p.start_date, app.today()), 'YYYY-MM'))
  from public.employees e
  where e.id = any (p_people) and e.status = 'active' and e.user_id is not null and e.id <> app.me() and p.end_date >= app.today()
$$;

create or replace function public.save_day_plan(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.day_plans;
  v_new public.day_plans;
  v_from date := nullif(p ->> 'start_date', '')::date;
  v_to date := nullif(p ->> 'end_date', '')::date;
  v_targets uuid[] := array(select distinct t::uuid from jsonb_array_elements_text(coalesce(p -> 'targets', '[]'::jsonb)) t);
  v_weekdays smallint[] := array(select distinct d::smallint from jsonb_array_elements_text(coalesce(p -> 'weekdays', '[]'::jsonb)) d order by 1);
  v_people uuid[];
begin
  perform app.require_admin();
  if length(trim(coalesce(p ->> 'name', ''))) = 0 then
    raise exception 'Isi nama pengaturannya.';
  elsif v_from is null or v_to is null or v_to < v_from then
    raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
  elsif v_to > v_from + 400 then
    raise exception 'Rentang tanggal paling lama 400 hari.';
  elsif p ->> 'scope' <> 'all' and cardinality(v_targets) = 0 then
    raise exception '%', case when p ->> 'scope' = 'unit' then 'Pilih minimal satu unit.' else 'Pilih minimal satu karyawan.' end;
  end if;
  select * into v_old from public.day_plans where id = nullif(p ->> 'id', '')::uuid for update;
  insert into public.day_plans as x (id, name, start_date, end_date, weekdays, effect, shortfall, scope, targets)
  values (coalesce(v_old.id, gen_random_uuid()), trim(p ->> 'name'), v_from, v_to, v_weekdays, p ->> 'effect', coalesce(p ->> 'shortfall', 'pinjam'), p ->> 'scope',
          case when p ->> 'scope' = 'all' then '{}'::uuid[] else v_targets end)
  on conflict (id) do update set name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date, weekdays = excluded.weekdays,
    effect = excluded.effect, shortfall = excluded.shortfall, scope = excluded.scope, targets = excluded.targets
  returning * into v_new;
  if v_old.id is null or (v_old.start_date, v_old.end_date, v_old.weekdays, v_old.effect, v_old.shortfall, v_old.scope, v_old.targets)
       is distinct from (v_new.start_date, v_new.end_date, v_new.weekdays, v_new.effect, v_new.shortfall, v_new.scope, v_new.targets) then
    v_people := array(select d.employee_id from public.employee_days d where d.plan_id = v_new.id union select app.plan_people(v_new));
    perform app.sync_days(v_people, least(v_old.start_date, v_from), greatest(v_old.end_date, v_to));
  end if;
  if coalesce((p ->> 'notify')::boolean, false) then
    perform app.notify_plan(v_new, array(select app.plan_people(v_new)),
      (case v_new.effect when 'masuk' then 'Hari Masuk' when 'potong_cuti' then 'Libur Potong Cuti' when 'tanpa_upah' then 'Libur Tidak Dibayar' else 'Hari Libur' end) || case when v_old.id is null then ' Baru' else ' Diubah' end);
  end if;
  return v_new.id;
end
$$;

create or replace function public.delete_day_plan(p_plan uuid, p_notify boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.day_plans;
  v_people uuid[] := array(select distinct d.employee_id from public.employee_days d where d.plan_id = p_plan);
begin
  perform app.require_admin();
  delete from public.day_plans where id = p_plan returning * into v_old;
  perform app.sync_days(v_people, v_old.start_date, v_old.end_date);
  if p_notify then
    perform app.notify_plan(v_old, v_people, 'Pengaturan Libur Dibatalkan');
  end if;
end
$$;

-- Tempatkan beberapa karyawan sekaligus ke satu unit
create or replace function public.place_employees(p_unit uuid, p_employees uuid[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform app.require_admin();
  update public.employees set department_id = p_unit where id = any (p_employees) and department_id is distinct from p_unit;
  get diagnostics v_count = row_count;
  return v_count;
end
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
-- Cari unit dari namanya, atau buat bila belum ada. Urutannya divisi, departemen, seksi; yang kosong dilewati.
create or replace function app.unit_named(p_names text[])
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_parent uuid;
  v_name text;
begin
  for v_level in 1..3 loop
    v_name := nullif(trim(p_names[v_level]), '');
    continue when v_name is null;
    v_id := null;
    if v_level = 3 and v_parent is null then
      raise exception 'Isi departemen untuk seksi %.', v_name;
    end if;
    -- Departemen yang belum punya divisi ikut masuk ke divisi yang disebut, bukan dibuat dua kali
    select d.id into v_id from public.departments d
    where d.level = v_level and lower(d.name) = lower(v_name) and (d.parent_id is not distinct from v_parent or v_level = 2 and (v_parent is null or d.parent_id is null))
    order by d.parent_id is not distinct from v_parent desc, d.created_at limit 1;
    if v_id is null then
      insert into public.departments (name, level, parent_id) values (v_name, v_level, v_parent) returning id into v_id;
    elsif v_parent is not null then
      update public.departments set parent_id = v_parent where id = v_id and parent_id is null;
    end if;
    v_parent := v_id;
  end loop;
  return v_id;
end
$$;

create or replace function app.upsert_employee(p jsonb, p_merge boolean)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.employees;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_dept uuid;
  v_email text;
  v_det jsonb := coalesce(p -> 'details', '{}'::jsonb);
  v_sal jsonb := coalesce(p -> 'salary', '{}'::jsonb);
  v_me public.employees := app.current_employee();
  v_hr boolean;
  v_super boolean;
begin
  if v_id is not null then
    select * into v_old from public.employees where id = v_id for update;
  elsif p_merge then
    select * into v_old from public.employees where lower(employee_no) = lower(trim(p ->> 'employee_no')) for update;
  end if;
  v_id := v_old.id;

  -- Mode gabung (impor): kolom yang dikosongkan mengikuti data lama.
  if p_merge and v_id is not null then
    p := to_jsonb(v_old) || p;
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
  v_hr := coalesce(nullif(p ->> 'role', ''), 'employee') = 'admin';
  v_super := v_hr and coalesce((p ->> 'is_super')::boolean, v_old.is_super, false);
  if not v_me.is_super and (v_hr is distinct from coalesce(v_old.role = 'admin', false) or v_super is distinct from coalesce(v_old.is_super, false)) then
    raise exception 'Hanya Super Admin yang bisa mengangkat atau mencabut HR dan Super Admin.' using errcode = '42501';
  elsif v_old.is_super and v_old.status = 'active' and (not v_super or coalesce(p ->> 'status', 'active') <> 'active')
     and not exists (select 1 from public.employees where is_super and status = 'active' and user_id is not null and id <> v_old.id) then
    raise exception 'Harus ada minimal satu Super Admin aktif. Jadikan HR lain Super Admin dulu.';
  end if;
  if v_old.role = 'admin' and v_old.status = 'active'
     and (coalesce(p ->> 'role', 'employee') <> 'admin' or coalesce(p ->> 'status', 'active') <> 'active')
     and not exists (select 1 from public.employees where role = 'admin' and status = 'active' and user_id is not null and id <> v_old.id) then
    raise exception 'Harus ada minimal satu HR aktif. Jadikan karyawan lain HR dulu.';
  end if;
  if coalesce(p ->> 'status', 'active') = 'inactive' and coalesce(p ->> 'resign_date', '') = '' then
    raise exception 'Isi tanggal keluar untuk karyawan nonaktif.';
  end if;

  -- Unitnya dari form (unit_id) atau dari nama divisi, departemen, dan seksi di file impor
  v_dept := case when p ? 'unit_id' then nullif(p ->> 'unit_id', '')::uuid else app.unit_named(array[p ->> 'division', p ->> 'department', p ->> 'section']) end;
  if p_merge and (v_dept is null or v_dept = any (app.unit_path(v_old.department_id))) then
    v_dept := v_old.department_id; -- tidak diisi, atau tidak lebih rinci dari yang sudah ada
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
      is_super = v_super,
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
    service = coalesce(nullif(v_sal ->> 'service', '')::numeric, 0),
    extra = case when v_sal ? 'extra' then (select coalesce(jsonb_object_agg(x.key, x.value::numeric), '{}'::jsonb) from jsonb_each_text(v_sal -> 'extra') x where coalesce(x.value, '') <> '') else extra end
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
  perform app.guard_hr(array[p_employee]);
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

-- Informasi: semua orang boleh menulis, yang bukan HR tampil setelah disetujui ------------------------------------------------
--  Siapa yang menyetujui mengikuti template persetujuan jenis 'informasi'. Bawaannya HR, jadi tulisan HR langsung tampil.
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
    'id', p.id, 'category', p.category, 'title', p.title, 'status', p.status, 'comments_open', p.comments_open,
    'pinned', app.is_pinned(p.pinned, p.pinned_until), 'pinned_until', p.pinned_until,
    'excerpt', left(regexp_replace(p.body, '\s+', ' ', 'g'), 260), 'attached', jsonb_array_length(p.files),
    'published_at', p.published_at, 'edited_at', p.edited_at, 'created_at', p.created_at,
    'comments', (select count(*) from public.post_comments c where c.post_id = p.id),
    -- Tulisan sebelum karyawan ini terdaftar tidak dianggap belum dibaca
    'read', p.author_id = p_me or exists (select 1 from public.post_reads r where r.post_id = p.id and r.employee_id = p_me)
            or p.published_at <= (select e.created_at from public.employees e where e.id = p_me),
    'author', app.person_json(p.author_id)
  )
$$;

-- p_scope: 'published' yang sudah tampil, 'pending' yang menunggu keputusan, 'mine' tulisan sendiri
create or replace function public.post_feed(
  p_scope text default 'published', p_category text default null, p_search text default '', p_limit integer default 20
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_find text := '%' || regexp_replace(trim(coalesce(p_search, '')), '([%_\\])', '\\\1', 'g') || '%';
begin
  return (
    with found as (
      select p.id, case when p_scope = 'published' then app.is_pinned(p.pinned, p.pinned_until) end as top, coalesce(p.published_at, p.created_at) as at
      from public.posts p
      where case p_scope when 'mine' then p.author_id = v_me.id
                         when 'pending' then p.status = 'pending' and (v_me.role = 'admin' or app.in_flow(p.flow, p.author_id, v_me.id))
                         else p.status = 'published' end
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
  if p.id is null or not (p.status = 'published' or p.author_id = v_me.id or v_me.role = 'admin' or app.in_flow(p.flow, p.author_id, v_me.id)) then
    return null;
  end if;
  if p.status = 'published' and p.author_id <> v_me.id then
    insert into public.post_reads (post_id, employee_id) values (p.id, v_me.id) on conflict do nothing;
  end if;
  update public.notifications set read_at = now() where employee_id = v_me.id and link = '#/informasi/' || p.id and read_at is null;
  return app.post_json(p, v_me.id) || jsonb_build_object(
    'body', p.body, 'files', p.files, 'decision_note', p.decision_note, 'flow', p.flow,
    'pinned_by', p.pinned_by, 'edited_by', p.edited_by, 'closed_by', p.closed_by,
    'can_decide', p.status = 'pending' and app.can_act(p.flow, p.author_id, v_me.id),
    'can_override', p.status = 'pending' and v_me.is_super and not app.can_act(p.flow, p.author_id, v_me.id),
    'waiting', case when p.status = 'pending' then app.waiting_for(p.flow, p.author_id) else '[]'::jsonb end,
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
  select e.id, 'Informasi Baru', p.title || '. Dari ' || (app.identity(p.author_id) ->> 'name'), '#/informasi/' || p.id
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
  v_flow jsonb;
  v_status text;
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
  elsif (select count(*) from public.posts where author_id = v_me.id and status = 'pending') >= 5 then
    raise exception 'Masih ada 5 tulisan Anda yang menunggu persetujuan. Tunggu keputusannya dulu.';
  end if;
  v_files := app.clean_files(p -> 'files', v_me.id, v_old.files);

  -- Tulisan baru, dan tulisan yang diperbaiki penulisnya, melewati alur persetujuan dari awal
  if v_old.id is null or v_old.author_id = v_me.id and v_old.status <> 'published' then
    v_flow := app.new_flow(v_me.id, 'informasi', true);
    if app.can_act(v_flow, v_me.id, v_me.id, true) then
      v_flow := app.decide_flow(v_flow, v_me.id, true, '', true);
    end if;
    v_status := case when app.flow_result(v_flow) = 'approved' then 'published' else 'pending' end;
  else
    v_flow := v_old.flow;
    v_status := v_old.status;
  end if;

  if v_old.id is null then
    insert into public.posts (author_id, category, title, body, files, comments_open, flow, status, published_at)
    values (v_me.id, coalesce(p ->> 'category', 'umum'), trim(p ->> 'title'), trim(p ->> 'body'), v_files, coalesce((p ->> 'comments_open')::boolean, true),
            v_flow, v_status, case when v_status = 'published' then now() end)
    returning * into v_row;
  else
    update public.posts
    set category = coalesce(p ->> 'category', category), title = trim(p ->> 'title'), body = trim(p ->> 'body'), files = v_files,
        comments_open = coalesce((p ->> 'comments_open')::boolean, comments_open), flow = v_flow, status = v_status,
        published_at = coalesce(published_at, case when v_status = 'published' then now() end),
        edited_at = case when status = 'published' then now() end, edited_by = case when status = 'published' or author_id <> v_me.id then app.signature() end,
        decision_note = case when v_status = 'rejected' then decision_note else '' end
    where id = v_old.id
    returning * into v_row;
  end if;

  if v_row.status = 'published' and v_old.status is distinct from 'published' then
    perform app.announce_post(v_row, v_me.id);
  elsif v_row.status = 'pending' and v_old.status is distinct from 'pending' then
    perform app.notify_step(v_row.flow, v_me.id, 'Informasi Menunggu Persetujuan', v_me.full_name || ', ' || v_row.title, '#/informasi/' || v_row.id);
  end if;
  return v_row;
end
$$;

create or replace function public.decide_post(p_post uuid, p_approve boolean, p_note text default '')
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me public.employees := app.current_employee();
  v_note text := trim(coalesce(p_note, ''));
  v_link text := '#/informasi/' || p_post;
  v_row public.posts;
  v_flow jsonb;
  v_status text;
begin
  if not p_approve and length(v_note) < 3 then
    raise exception 'Tulis alasan penolakan supaya penulisnya tahu.';
  end if;
  select * into v_row from public.posts where id = p_post and status = 'pending' for update;
  if v_row.id is null then
    raise exception 'Tulisan ini sudah diputuskan atau dihapus.';
  end if;
  v_flow := app.decide_flow(v_row.flow, v_row.author_id, p_approve, v_note);
  v_status := case app.flow_result(v_flow) when 'approved' then 'published' else app.flow_result(v_flow) end;
  update public.posts
  set flow = v_flow, status = v_status, published_at = case when v_status = 'published' then now() end,
      decided_by = case when v_status <> 'pending' then v_me.id end, decided_at = case when v_status <> 'pending' then now() end, decision_note = v_note
  where id = p_post returning * into v_row;

  update public.notifications set read_at = now() where link = v_link and employee_id <> v_row.author_id and read_at is null;
  if v_status = 'pending' then
    perform app.notify_step(v_flow, v_row.author_id, 'Informasi Menunggu Persetujuan', v_row.title, v_link);
  elsif v_row.author_id <> v_me.id then
    perform app.notify(v_row.author_id, case when p_approve then 'Informasi Anda Sudah Tampil' else 'Informasi Ditolak' end,
      v_row.title || case when p_approve then '. Disetujui ' else '. Oleh ' end || app.last_signer(v_flow) || case when v_note <> '' then '. ' || v_note else '' end, v_link);
  end if;
  if v_status = 'published' then
    perform app.announce_post(v_row, v_me.id);
  end if;
end
$$;

-- Sematkan di atas sampai waktu tertentu atau selamanya, atau tutup komentarnya
create or replace function public.set_post(p_post uuid, p_pinned boolean default null, p_comments_open boolean default null, p_until timestamptz default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_pinned and p_until <= now() then
    raise exception 'Batas waktu sematan harus setelah sekarang.';
  end if;
  update public.posts
  set pinned = coalesce(p_pinned, pinned), pinned_until = case when p_pinned is null then pinned_until when p_pinned then p_until end,
      pinned_by = case when p_pinned is null then pinned_by when p_pinned then app.signature() end,
      comments_open = coalesce(p_comments_open, comments_open),
      closed_by = case when p_comments_open is null then closed_by when not p_comments_open then app.signature() end
  where id = p_post;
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

-- Lampiran pengajuan terbaca oleh orang yang ikut menyetujuinya
create or replace function app.is_request_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.leave_requests r where r.attachment_path = p_path and app.in_flow(r.flow, r.employee_id, app.me()))
$$;

-- File yang masih dipakai tulisan atau komentar tidak bisa dihapus pengunggahnya
create or replace function app.is_used_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p where p.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
    or exists (select 1 from public.post_comments c where c.files @> jsonb_build_array(jsonb_build_object('path', p_path)))
$$;

-- Payroll -----------------------------------------------------------------------------------------------------------------------
--  Tambahkan satu langkah ke jejak periode. Hitung ulang berturut-turut oleh orang yang sama cukup dicatat sekali.
create or replace function app.add_trail(p_trail jsonb, p_act text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_trail -> -1 ->> 'act' = p_act and p_trail -> -1 ->> 'id' = (app.me())::text then p_trail - -1 else p_trail end
         || (app.signature() || jsonb_build_object('act', p_act))
$$;

create or replace function public.open_payroll_period(p_month date, p_start date, p_end date, p_pay_date date default null)
returns public.payroll_periods language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row public.payroll_periods;
begin
  perform app.require_admin();
  insert into public.payroll_periods (period_month, start_date, end_date, pay_date, trail)
  values (date_trunc('month', p_month)::date, p_start, p_end, p_pay_date, app.add_trail('[]'::jsonb, 'open'))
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

  insert into public.payslips (period_id, employee_id, employee, attendance, overtime, income, deductions, employer, tax, overrides, notes, lines)
  select p_period, r.employee_id, r.employee, r.attendance, coalesce(r.overtime, '[]'::jsonb), r.income, r.deductions,
         coalesce(r.employer, '{}'::jsonb), coalesce(r.tax, '{}'::jsonb), coalesce(r.overrides, '{}'::jsonb), coalesce(r.notes, ''), coalesce(r.lines, '[]'::jsonb)
  from jsonb_to_recordset(p_rows) as r (
    employee_id uuid, employee jsonb, attendance jsonb, overtime jsonb, income jsonb, deductions jsonb, employer jsonb, tax jsonb, overrides jsonb, notes text, lines jsonb
  )
  on conflict (period_id, employee_id) do update
    set employee = excluded.employee, attendance = excluded.attendance, overtime = excluded.overtime, income = excluded.income,
        deductions = excluded.deductions, employer = excluded.employer, tax = excluded.tax, overrides = excluded.overrides, notes = excluded.notes, lines = excluded.lines;
  get diagnostics v_count = row_count;

  if p_replace then
    delete from public.payslips
    where period_id = p_period and employee_id not in (select (x ->> 'employee_id')::uuid from jsonb_array_elements(p_rows) x);
    update public.payroll_periods set calculated_at = now(), trail = app.add_trail(trail, 'count') where id = p_period;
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
    set status = 'final', finalized_at = now(), finalized_by = v_me.id, pay_date = coalesce(p_pay_date, pay_date), trail = app.add_trail(trail, 'final')
    where id = p_period returning * into v_period;
    insert into public.notifications (employee_id, title, body, link)
    select s.employee_id, 'Slip Gaji ' || app.fmt_month(v_period.period_month), 'Slip gaji Anda sudah terbit. Diterbitkan ' || v_me.full_name || ', HR.', '#/slip/' || s.id
    from public.payslips s join public.employees e on e.id = s.employee_id
    where s.period_id = p_period and e.user_id is not null;
  elsif v_period.status = 'final' and p_status = 'paid' then
    update public.payroll_periods set status = 'paid', paid_at = now(), pay_date = coalesce(p_pay_date, pay_date), trail = app.add_trail(trail, 'paid')
    where id = p_period returning * into v_period;
  elsif v_period.status = 'paid' and p_status = 'final' then
    update public.payroll_periods set status = 'final', paid_at = null, trail = app.add_trail(trail, 'unpaid') where id = p_period returning * into v_period;
  elsif v_period.status = 'final' and p_status = 'draft' then
    update public.overtime_requests set period_id = null where period_id = p_period;
    update public.payroll_periods set status = 'draft', finalized_at = null, finalized_by = null, trail = app.add_trail(trail, 'reopen') where id = p_period returning * into v_period;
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
                    and d.basic_salary + d.position_allowance + d.performance + d.housing + d.meal + d.service = 0 and d.extra = '{}'::jsonb),
    -- Keluar sebelum hak cutinya terbit, padahal sudah memakai cuti pinjaman
    'borrowed_leave', (select count(*) from public.employees e cross join public.company_settings c
                       where c.id = 1 and e.resign_date between p.start_date and p.end_date
                         and e.resign_date < e.join_date + make_interval(months => c.leave_min_service_months)
                         and exists (select 1 from public.attendance a join public.leave_types t on t.code = a.leave_type
                                     where a.employee_id = e.id and t.uses_quota and a.is_workday)),
    'earlier_draft', (select count(*) from public.payroll_periods x
                      where x.status = 'draft' and x.period_month < p.period_month and extract(year from x.period_month) = extract(year from p.period_month)),
    'stale', p.calculated_at is not null and (
      coalesce(p.calendar_at > p.calculated_at, false)
      or exists (select 1 from public.attendance a where a.work_date between p.start_date and p.end_date and a.updated_at > p.calculated_at)
      or exists (select 1 from public.overtime_requests r where r.work_date <= p.end_date and r.decided_at > p.calculated_at)
      or exists (select 1 from public.employees e where e.updated_at > p.calculated_at)
      or exists (select 1 from public.employee_salaries e where e.updated_at > p.calculated_at)
      or exists (select 1 from public.employee_details e where e.updated_at > p.calculated_at)
      or (select r.updated_at > p.calculated_at from public.payroll_rules r where r.start_month <= p.period_month order by r.start_month desc limit 1)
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
alter table public.payroll_rules          enable row level security;
alter table public.approval_flows         enable row level security;
alter table public.day_plans              enable row level security;
alter table public.employee_days          enable row level security;

revoke all on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads,
  public.payroll_rules, public.approval_flows, public.day_plans, public.employee_days
from public, anon, authenticated;

grant select on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads,
  public.payroll_rules, public.approval_flows, public.day_plans
to authenticated;
grant update on public.company_settings to authenticated;
grant insert, update, delete on public.departments, public.holidays, public.leave_types, public.leave_quotas, public.payroll_rules to authenticated;
grant delete on public.attendance to authenticated;
grant insert, delete on public.employee_documents to authenticated;
grant update (read_at) on public.notifications to authenticated;

grant all on
  public.company_settings, public.departments, public.employees, public.employee_details, public.employee_salaries, public.employee_documents,
  public.work_schedules, public.work_hours, public.holidays, public.leave_types, public.leave_quotas, public.leave_requests, public.attendance, public.attendance_corrections,
  public.payroll_periods, public.overtime_requests, public.payslips, public.notifications, public.audit_logs, public.posts, public.post_comments, public.post_reads,
  public.payroll_rules, public.approval_flows, public.day_plans, public.employee_days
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

-- Aturan gaji terbaca semua karyawan, supaya slip dan perkiraan lemburnya bisa dijelaskan
drop policy if exists baca on public.payroll_rules;
create policy baca on public.payroll_rules for select to authenticated using ((select app.me()) is not null);
drop policy if exists tambah on public.payroll_rules;
create policy tambah on public.payroll_rules for insert to authenticated with check ((select app.is_admin()));
drop policy if exists ubah on public.payroll_rules;
create policy ubah on public.payroll_rules for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));
drop policy if exists hapus on public.payroll_rules;
create policy hapus on public.payroll_rules for delete to authenticated
  using ((select app.is_admin()) and start_month > (select app.first_rules()));

-- Template persetujuan: HR membaca, Super Admin mengubah lewat save_flow
-- Hari khusus tiap orang dibaca lewat special_days, yang menyaring milik siapa
drop policy if exists baca on public.day_plans;
create policy baca on public.day_plans for select to authenticated using ((select app.is_admin()));
drop policy if exists baca on public.approval_flows;
create policy baca on public.approval_flows for select to authenticated using ((select app.is_admin()));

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
grant execute on function app.today(), app.workdays(date, date), app.calendar(date, date, uuid[]), app.quota_days(date, date, uuid[]), app.me(), app.is_admin(), app.team_ids(), app.is_public_file(text), app.is_used_file(text), app.is_request_file(text), app.first_rules() to authenticated;

do $grants$
declare
  f regprocedure;
  c_public constant text[] := array['app_status', 'check_activation'];
  c_user constant text[] := array[
    'bootstrap', 'update_my_profile', 'clock_in', 'clock_out', 'leave_balances', 'submit_leave', 'submit_overtime', 'submit_correction',
    'request_feed', 'open_request', 'decide_request', 'cancel_request', 'save_flow', 'delete_flow', 'preview_flow',
    'feedback_feed', 'open_feedback', 'send_feedback', 'reply_feedback', 'set_feedback', 'delete_feedback', 'hr_names', 'save_attendance', 'missing_attendance', 'mark_absent', 'attendance_summary', 'attendance_matrix',
    'daily_stats', 'special_days', 'save_day_plan', 'delete_day_plan', 'place_employees', 'save_schedule', 'delete_schedule', 'save_employee', 'import_employees', 'delete_employee', 'issue_activation_codes', 'reset_access', 'open_payroll_period',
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
    or app.is_request_file(name)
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

-- Logo perusahaan. Bucket ini publik karena logonya juga tampil di layar masuk, dan hanya HR yang bisa mengisinya.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('merek', 'merek', true, 1048576, array['image/png'])
on conflict (id) do nothing;
drop policy if exists peoplehub_merek on storage.objects;
create policy peoplehub_merek on storage.objects for all to authenticated
  using (bucket_id = 'merek' and (select app.is_admin())) with check (bucket_id = 'merek' and (select app.is_admin()));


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
  foreach t in array array['attendance', 'leave_requests', 'overtime_requests', 'attendance_corrections', 'notifications', 'payroll_periods', 'company_settings', 'work_schedules', 'holidays', 'posts', 'post_comments', 'payroll_rules', 'departments', 'day_plans'] loop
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

-- Aturan gaji awal memakai angka resmi pemerintah, isinya sama dengan OFFICIAL di assets/js/domain/rules.js. Tahun 2026
-- hanya berbeda upah minimumnya.
insert into public.payroll_rules (start_month, rules)
select x.start_month, r.rules || jsonb_build_object('wage', r.rules -> 'wage' || x.wage)
from (values
  (date '2026-01-01', '{"minimum": 2880798, "label": "UMK Kabupaten Cirebon 2026"}'::jsonb),
  (date '2027-01-01', '{}'::jsonb)
) as x (start_month, wage)
cross join (select $json${
  "cutoff_day": 0,
  "components": [
    {"key": "basicSalary", "label": "Basic Salary", "note": "Gaji Pokok", "group": "income", "active": true, "tax": true, "method": "monthly", "source": "basic_salary", "fixed": true},
    {"key": "positionAllowance", "label": "Position Allow.", "note": "Tunjangan Jabatan", "group": "income", "active": true, "tax": true, "method": "monthly", "source": "position_allowance", "fixed": true},
    {"key": "performance", "label": "Performance", "note": "Tunjangan Performa", "group": "income", "active": true, "tax": true, "method": "monthly", "source": "performance"},
    {"key": "housing", "label": "Housing", "note": "Tunjangan Perumahan", "group": "income", "active": true, "tax": true, "method": "monthly", "source": "housing", "fixed": true},
    {"key": "meal", "label": "Meal Allow.", "note": "Uang Makan", "group": "income", "active": true, "tax": true, "method": "daily", "source": "meal", "days": ["hadir", "setengah_hari", "dinas", "training"]},
    {"key": "attendance", "label": "Attendance", "note": "Premi Kehadiran", "group": "income", "active": true, "tax": true, "method": "premium", "source": "attendance_premium", "void_absent": true, "void_late": false},
    {"key": "service", "label": "Service Allow.", "note": "Tunjangan Service", "group": "income", "active": true, "tax": true, "method": "monthly", "source": "service"},
    {"key": "overtime", "label": "Overtime", "note": "Lembur Hari Kerja", "group": "income", "active": true, "tax": true, "method": "system"},
    {"key": "holidayWork", "label": "Holiday Work", "note": "Lembur Hari Libur", "group": "income", "active": true, "tax": true, "method": "system"},
    {"key": "holidayOT", "label": "Holiday OT", "note": "Lembur Hari Libur Di Atas Jam Normal", "group": "income", "active": true, "tax": true, "method": "system"},
    {"key": "otMeal", "label": "OT Meal", "note": "Uang Makan Lembur", "group": "income", "active": true, "tax": true, "method": "system"},
    {"key": "lateComing", "label": "Late Coming", "note": "", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "bizTrip", "label": "Biz Trip", "note": "Perjalanan Dinas", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "incentive", "label": "Incentive", "note": "Insentif", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "bonus", "label": "Bonus", "note": "", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "thr", "label": "THR", "note": "Tunjangan Hari Raya", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "reimbursement", "label": "Reimbursement", "note": "Penggantian Biaya", "group": "income", "active": true, "tax": false, "method": "manual"},
    {"key": "adjustment", "label": "Adjustment", "note": "Penyesuaian", "group": "income", "active": true, "tax": true, "method": "manual", "signed": true},
    {"key": "emben", "label": "EMBEN", "note": "", "group": "income", "active": true, "tax": true, "method": "manual"},
    {"key": "taxAllowance", "label": "Tax Allowance", "note": "Tunjangan PPh 21 Dari Perusahaan", "group": "income", "active": true, "tax": true, "method": "system"},
    {"key": "taxGovernment", "label": "PPh 21 DTP", "note": "PPh 21 Ditanggung Pemerintah", "group": "income", "active": true, "tax": false, "method": "system"},
    {"key": "bpjsHealth", "label": "BPJS Health", "note": "BPJS Kesehatan", "group": "deduction", "active": true, "method": "system"},
    {"key": "bpjsJht", "label": "BPJS JHT", "note": "Jaminan Hari Tua", "group": "deduction", "active": true, "method": "system"},
    {"key": "bpjsJp", "label": "BPJS JP", "note": "Jaminan Pensiun", "group": "deduction", "active": true, "method": "system"},
    {"key": "pph21", "label": "Income Tax (PPh21)", "note": "Pajak Penghasilan", "group": "deduction", "active": true, "method": "system", "signed": true},
    {"key": "absenceDed", "label": "Absence Deduction", "note": "Alfa Dan Izin Tidak Dibayar", "group": "deduction", "active": true, "method": "system", "wage": true},
    {"key": "lateDed", "label": "Late Deduction", "note": "Potongan Telat", "group": "deduction", "active": true, "method": "system", "wage": true},
    {"key": "attendanceDed", "label": "Attendance Ded.", "note": "Potongan Kehadiran Lain", "group": "deduction", "active": true, "method": "manual", "wage": true},
    {"key": "otherDed", "label": "Other", "note": "Potongan Lain", "group": "deduction", "active": true, "method": "manual"}
  ],
  "wage": {"minimum": 3181908, "label": "UMK Kabupaten Cirebon 2027", "basic_share": 75, "deduction_cap": 50},
  "overtime": {"base": "fixed", "divisor": 173, "floor": 75, "workday": [[1, 1.5], [null, 2]], "holiday5": [[8, 2], [1, 3], [null, 4]], "holiday6": [[7, 2], [1, 3], [null, 4]], "holiday6_short": [[5, 2], [1, 3], [null, 4]], "step": 0, "max_day": 4, "max_week": 18, "limit": "warn", "meal_amount": 15000, "meal_hours": 2},
  "attendance": {"absence": true, "divisor": 0, "late": "none", "late_amount": 0},
  "bpjs": {"health": 1, "health_company": 4, "health_cap": 12000000, "health_floor": true, "jht": 2, "jht_company": 3.7, "jp": 1, "jp_company": 2, "jp_cap": 11086300, "jkk_company": 0.24, "jkm_company": 0.3},
  "thr": {"from_months": 1, "full_months": 12},
  "tax": {"method": "auto", "bearer": "employee", "policy": "pmk168", "custom": []},
  "slip": {"calendar": true, "employer": true, "note": ""}
}$json$::jsonb as rules) r
where not exists (select 1 from public.payroll_rules);

-- Template persetujuan bawaan. Tahapnya bisa diubah Super Admin, tetapi templatenya tidak bisa dihapus.
insert into public.approval_flows (name, kinds, steps, built_in)
select x.name, x.kinds, x.steps::jsonb, true
from (values
  ('Semua Pengajuan', '{}'::text[], '[{"name": "Atasan Atau HR", "mode": "any", "approvers": [{"type": "manager"}, {"type": "hr"}]}]'),
  ('Pinjam Cuti', '{pinjam_cuti}', '[{"name": "HR", "mode": "any", "approvers": [{"type": "hr"}]}]'),
  ('Informasi', '{informasi}', '[{"name": "HR", "mode": "any", "approvers": [{"type": "hr"}]}]')
) as x (name, kinds, steps)
where not exists (select 1 from public.approval_flows f where f.built_in);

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
insert into app.meta (schema_version) values (3)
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
