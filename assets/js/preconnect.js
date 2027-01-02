// Buka sambungan ke Supabase selagi berkas lain masih diunduh, supaya data pertama datang lebih cepat

import { SUPABASE_URL } from './config.js';

document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: SUPABASE_URL, crossOrigin: 'anonymous' }));
