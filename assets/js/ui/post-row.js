import { html } from '../core/dom.js';
import { ago } from '../core/format.js';
import { POST_CATEGORY, POST_STATUS, unitOf } from '../domain/status.js';
import { icon } from './icon.js';
import { pill } from './parts.js';
import { pinText } from './pin.js';

export const POST_ICON = { libur: 'calendar', peraturan: 'rule', acara: 'party', umum: 'chat' };

/** Satu tulisan di daftar Informasi. brief = tanpa cuplikan isi, untuk panel yang sempit. */
export const postRow = (p, { brief = false } = {}) => html`<a class="post ${p.status === 'published' && !p.read && 'is-new'}" href="#/informasi/${p.id}">
  <span class="row-icon">${icon(POST_ICON[p.category])}</span>
  <div><h3>${p.title}${p.pinned && html`<span class="pinned" title="${pinText(p)}">${icon('stick', 'icon-sm')}<span class="sr-only">${pinText(p)}</span></span>`}</h3>
    <p class="post-meta"><span>${POST_CATEGORY[p.category]}</span><span>${p.author.full_name}${!brief && `, ${unitOf(p.author)}`}</span><span>${ago(p.published_at ?? p.created_at)}</span></p>
    ${!brief && html`<p class="post-text clip">${p.excerpt}</p>
    <p class="post-meta">${p.status !== 'published' && pill(POST_STATUS[p.status].label, POST_STATUS[p.status].tone)}<span>${icon('chat', 'icon-sm')}${p.comments} komentar</span>${p.attached > 0 && html`<span>${icon('paperclip', 'icon-sm')}${p.attached} lampiran</span>`}</p>`}</div></a>`;
