// Informasi: tulisan, persetujuan HR, dan komentar

import { rpc } from '../core/api.js';

/** scope: 'published' yang sudah tampil, 'pending' yang menunggu HR, 'mine' tulisan sendiri. Hasilnya { total, rows }. */
export const listPosts = ({ scope = 'published', category = null, search = '', limit = 20 } = {}) => rpc('post_feed', { p_scope: scope, p_category: category || null, p_search: search, p_limit: limit });

/** Isi satu tulisan beserta komentarnya. Tulisannya sekaligus ditandai sudah dibaca. */
export const openPost = (id) => rpc('open_post', { p_post: id });

export const savePost = (post) => rpc('save_post', { p: post });
export const decidePost = (id, approve, note = '') => rpc('decide_post', { p_post: id, p_approve: approve, p_note: note });
/** until: batas waktu sematan; kosong berarti selamanya */
export const setPost = (id, { pinned = null, until = null, comments = null }) => rpc('set_post', { p_post: id, p_pinned: pinned, p_until: until, p_comments_open: comments });
export const deletePost = (id) => rpc('delete_post', { p_post: id });
export const addComment = (id, body, files) => rpc('add_comment', { p_post: id, p_body: body, p_files: files });
export const deleteComment = (id) => rpc('delete_comment', { p_comment: id });
