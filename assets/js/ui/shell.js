// Kerangka aplikasi setelah masuk: menu samping, bilah atas, menu bawah di HP, dan notifikasi

import { $, html, paint } from '../core/dom.js';
import { db, run } from '../core/api.js';
import { clockParts, everySecond, minuteOf, today } from '../core/clock.js';
import { dateTime } from '../core/format.js';
import { app, dayOn, holidayOn, isApprover, isWorkday, onAppChange } from '../core/store.js';
import { describeDay } from '../domain/workday.js';
import { ROLE, unitOf } from '../domain/status.js';
import { NAV } from '../routes.js';
import { avatar } from './parts.js';
import { icon } from './icon.js';
import { openPop } from './popover.js';
import { miniRail, moveNeedle } from './rail.js';

const allowed = (item) => !item.roles || item.roles.includes(app.me.role);
/** Jumlah yang perlu dilihat: pengajuan dan tulisan yang menunggu keputusan, serta informasi yang belum dibaca */
export const badge = (key) => ({ persetujuan: app.pending, informasi: app.pendingPosts + app.unreadPosts }[key] ?? 0);

function navLink(item) {
  return html`<a class="nav-link" href="#/${item.key}" data-nav="${item.key}">${icon(item.icon)}<span>${item.label}</span><span class="count" data-badge="${item.key}" hidden></span></a>`;
}

function tabItems() {
  const keys = isApprover() ? ['beranda', 'persetujuan', 'kehadiran', 'informasi'] : ['beranda', 'absensi', 'pengajuan', 'informasi'];
  return [...keys.map((key) => NAV.find((n) => n.key === key)), { key: 'menu', label: 'Menu', icon: 'menu' }];
}
const SHORT = { absensi: 'Absensi', persetujuan: 'Setujui' };

export function renderShell(host, { onSignOut }) {
  const groups = [undefined, 'kelola', 'bantuan'].map((group) => NAV.filter((n) => n.group === group && allowed(n))).filter((g) => g.length);
  paint(host, html`
    <a class="sr-only" href="#isi">Lewati Ke Isi</a>
    <div class="shell">
      <aside class="nav">
        <a class="brand" href="#/beranda"><img src="assets/img/logo.svg" alt="" width="32" height="32"><span><span class="brand-name">PeopleHub</span><span class="brand-org" data-company></span></span></a>
        <nav aria-label="Menu Utama">${groups.map((items) => html`<div class="nav-group">${items.map(navLink)}</div>`)}</nav>
      </aside>
      <div class="main">
        <header class="topbar">
          <a class="brand" href="#/beranda"><img src="assets/img/logo.svg" alt="" width="28" height="28"><span class="brand-name">PeopleHub</span></a>
          <div class="topbar-day"><span class="topbar-time" data-top-time></span><span data-top-rail></span><span class="topbar-state" data-top-state></span></div>
          <button class="icon-btn" data-bell aria-expanded="false">${icon('bell')}<span class="sr-only">Notifikasi</span><span class="count" data-unread hidden></span></button>
          <button class="me-btn" data-me aria-expanded="false">${avatar(app.me.full_name)}<span class="sr-only">Menu Akun</span><span class="me-text" data-me-text></span></button>
        </header>
        <div class="outlet" data-outlet></div>
      </div>
      <nav class="tabbar" aria-label="Menu Bawah">${tabItems().map((item) => html`<a href="#/${item.key}" data-nav="${item.key}">${icon(item.icon)}${SHORT[item.key] ?? item.label}<span class="count" data-badge="${item.key}" hidden></span></a>`)}</nav>
    </div>`);

  $('[data-bell]', host).addEventListener('click', (e) => showNotifications(e.currentTarget));
  $('[data-me]', host).addEventListener('click', (e) => showAccount(e.currentTarget, onSignOut));

  let lastMinute = null;

  function refresh() {
    $('[data-company]', host).textContent = app.settings.company_name;
    paint($('[data-me-text]', host), html`<b>${app.me.full_name}</b><small>${unitOf(app.me)}</small>`);
    const unread = $('[data-unread]', host);
    unread.hidden = !app.unread;
    unread.textContent = app.unread > 9 ? '9+' : app.unread;
    host.querySelectorAll('[data-badge]').forEach((el) => {
      const n = badge(el.dataset.badge);
      el.hidden = !n;
      el.textContent = n > 99 ? '99+' : n;
    });
    paint($('[data-top-rail]', host), miniRail(null, { live: true }));
    lastMinute = null;
    tick();
  }

  function tick() {
    const [h, m] = clockParts();
    if (m === lastMinute) return;
    lastMinute = m;
    const minute = minuteOf();
    const day = dayOn(today());
    const off = isWorkday(today()) ? null : holidayOn(today()) ?? {};
    $('[data-top-time]', host).textContent = `${h}.${m}`;
    $('[data-top-state]', host).textContent = describeDay(day, minute, off);
    moveNeedle($('.topbar', host), day, minute);
  }
  refresh();
  const stopData = onAppChange(refresh);
  const stopClock = everySecond(tick);

  return {
    outlet: $('[data-outlet]', host),
    highlight(route) {
      $('.shell', host).dataset.page = route.nav;
      host.querySelectorAll('[data-nav]').forEach((el) => {
        const active = el.dataset.nav === route.nav;
        if (active) el.setAttribute('aria-current', 'page');
        else el.removeAttribute('aria-current');
      });
    },
    destroy() {
      stopData();
      stopClock();
    },
  };
}

async function showNotifications(anchor) {
  const box = openPop(anchor, html`<header><h3>Notifikasi</h3></header><div data-notes><p class="empty">Memuat...</p></div>`, { type: 'notes' });
  if (!box) return;
  const rows = await run(db.from('notifications').select('id, title, body, link, read_at, created_at').order('id', { ascending: false }).limit(30));
  paint($('[data-notes]', box), rows.length
    ? rows.map((n) => html`<a class="note ${!n.read_at && 'unread'}" href="${n.link || '#/beranda'}"><i></i><span><b>${n.title}</b>${n.body && html`<small>${n.body}</small>`}<small>${dateTime(n.created_at)}</small></span></a>`)
    : html`<div class="empty">${icon('bell')}<b>Belum Ada Notifikasi</b><p>Kabar pengajuan dan slip gaji muncul di sini.</p></div>`);
  if (app.unread) {
    app.unread = 0;
    $('[data-unread]').hidden = true;
    await run(db.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null));
  }
}

function showAccount(anchor, onSignOut) {
  const box = openPop(anchor, html`
    <div class="pop-head"><b>${app.me.full_name}</b><br><small class="muted">${app.me.email}<br>${ROLE[app.me.role]}${app.me.department && `, ${app.me.department}`}</small></div><hr>
    <a href="#/profil">${icon('user')}Profil Saya</a>
    <a href="#/panduan">${icon('manual')}Panduan</a><hr>
    <button type="button" data-out>${icon('logout')}Keluar</button>`);
  $('[data-out]', box)?.addEventListener('click', onSignOut);
}

