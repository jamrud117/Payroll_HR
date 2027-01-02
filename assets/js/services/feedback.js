// Kritik dan saran untuk HR. Server tidak pernah mengirim nama pengirimnya ke aplikasi.

import { rpc } from '../core/api.js';

/** scope: 'inbox' yang masuk untuk HR ini, 'mine' yang pernah saya kirim. closed: true selesai, false masih terbuka. */
export const listFeedback = ({ scope = 'mine', category, closed = null, search = '' } = {}) => rpc('feedback_feed', { p_scope: scope, p_category: category || null, p_closed: closed, p_search: search });
/** Isi percakapan. Membukanya sekaligus menandai sudah dibaca. */
export const openFeedback = (id) => rpc('open_feedback', { p_id: id });
export const sendFeedback = ({ category, title, body, recipient }) => rpc('send_feedback', { p_category: category, p_title: title, p_body: body, p_recipient: recipient || null });
export const replyFeedback = (id, body) => rpc('reply_feedback', { p_id: id, p_body: body });
export const setFeedback = (id, { closed = null, pinned = null, until = null }) => rpc('set_feedback', { p_id: id, p_closed: closed, p_pinned: pinned, p_until: until });
export const deleteFeedback = (id) => rpc('delete_feedback', { p_id: id });
/** HR yang bisa dipilih sebagai penerima: [{ id, name }] */
export const hrNames = () => rpc('hr_names');
