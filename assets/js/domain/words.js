// Angka menjadi kata: 3675844 -> 'tiga juta enam ratus tujuh puluh lima ribu delapan ratus empat puluh empat'

const DIGITS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
const SCALES = [[1e12, 'triliun'], [1e9, 'miliar'], [1e6, 'juta'], [1e3, 'ribu'], [100, 'ratus']];

function spell(n) {
  if (n < 12) return DIGITS[n];
  if (n < 20) return `${DIGITS[n - 10]} belas`;
  if (n < 100) return `${DIGITS[Math.floor(n / 10)]} puluh ${DIGITS[n % 10]}`;
  const [size, name] = SCALES.find(([s]) => n >= s);
  const count = Math.floor(n / size);
  // Seratus dan seribu, bukan satu ratus dan satu ribu
  const head = count === 1 && size <= 1000 ? `se${name}` : `${spell(count)} ${name}`;
  return `${head} ${spell(n % size)}`;
}

export function inWords(value) {
  const n = Math.round(Math.abs(value));
  return `${value < 0 ? 'minus ' : ''}${n ? spell(n) : 'nol'}`.replace(/\s+/g, ' ').trim();
}
