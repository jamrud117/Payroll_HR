// Lokasi perangkat, hanya diminta bila perusahaan mewajibkan absen di lokasi kantor

import { AppError } from './api.js';

const REASONS = {
  1: 'Izin lokasi ditolak. Izinkan akses lokasi untuk situs ini di pengaturan browser, lalu coba lagi.',
  2: 'Lokasi tidak terbaca. Nyalakan GPS, lalu coba lagi.',
  3: 'Lokasi terlalu lama terbaca. Pindah ke tempat yang lebih terbuka, lalu coba lagi.',
};

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new AppError('Perangkat ini tidak mendukung lokasi.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: Math.round(coords.accuracy) }),
      (error) => reject(new AppError(REASONS[error.code] ?? REASONS[2])),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
