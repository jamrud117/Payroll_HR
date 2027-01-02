// Realtime: perubahan yang disimpan pengguna lain langsung terdengar di sini

import { db } from './api.js';
import { app, isAdmin, isLead } from './store.js';

const listeners = new Set();
let channel = null;
let changed = new Set();
let timer = null;

/** Panggil fn(tables) saat salah satu tabel berubah. Mengembalikan fungsi untuk berhenti. */
export function onChange(tables, fn) {
  const entry = { tables, fn };
  listeners.add(entry);
  return () => listeners.delete(entry);
}

function announce(table) {
  changed.add(table);
  clearTimeout(timer);
  timer = setTimeout(() => {
    const batch = changed;
    changed = new Set();
    for (const { tables, fn } of listeners) if (tables.some((t) => batch.has(t))) fn(batch);
  }, 250);
}

export function startLive(onNotification) {
  stopLive();
  const mine = { filter: `employee_id=eq.${app.me.id}` };
  const listen = (table, extra = {}, fn) => channel.on('postgres_changes', { event: '*', schema: 'public', table, ...extra }, (payload) => {
    fn?.(payload);
    announce(table);
  });
  channel = db.channel('peoplehub');
  // Karyawan hanya mendengar datanya sendiri, supaya server tidak bekerja sia-sia.
  const scope = isLead() ? {} : mine;
  for (const table of ['attendance', 'leave_requests', 'overtime_requests', 'attendance_corrections']) listen(table, scope);
  listen('notifications', mine, (payload) => payload.eventType === 'INSERT' && onNotification(payload.new));
  for (const table of ['payroll_periods', 'company_settings', 'work_schedules', 'holidays', 'posts', 'post_comments', 'payroll_rules', 'departments']) listen(table);
  if (isAdmin()) listen('day_plans');
  channel.subscribe();
}

export function stopLive() {
  if (channel) db.removeChannel(channel);
  channel = null;
}
