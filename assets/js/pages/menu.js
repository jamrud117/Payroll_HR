// Menu lengkap untuk layar HP

import { html } from '../core/dom.js';
import { db } from '../core/api.js';
import { app } from '../core/store.js';
import { ROLE } from '../domain/status.js';
import { NAV } from '../routes.js';
import { icon } from '../ui/icon.js';
import { pageHead, person } from '../ui/parts.js';

export default {
  view: () => html`${pageHead('Menu')}
    <a class="row" href="#/profil" style="padding-top:0;border-bottom:0"><span class="row-main">${person(app.me, { note: [ROLE[app.me.role], app.me.department].filter(Boolean).join(', ') })}</span><span class="link">Profil</span></a>
    <div class="list">${NAV.filter((n) => !n.roles || n.roles.includes(app.me.role)).map((n) => html`<a class="row" href="#/${n.key}"><span class="row-icon">${icon(n.icon)}</span><span class="row-main"><b>${n.label}</b></span>${icon('right')}</a>`)}</div>
    <p style="margin-top:22px"><button class="btn btn-quiet btn-block" data-do="keluar">${icon('logout')}Keluar</button></p>`,

  actions: { keluar: () => db.auth.signOut() },
};
