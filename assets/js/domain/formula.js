// Rumus komponen gaji buatan sendiri, misalnya: nilai * min(hadir; 20) atau upah_tetap * 2%
// Ditafsirkan sendiri, tanpa eval, jadi aman dan pesan salahnya bisa dimengerti.

const FUNCTIONS = {
  min: [1, Infinity, (...n) => Math.min(...n)],
  max: [1, Infinity, (...n) => Math.max(...n)],
  bulat: [1, 2, (n, step = 1) => Math.round(n / step) * step],
  bulat_bawah: [1, 2, (n, step = 1) => Math.floor(n / step + 1e-9) * step],
  bulat_atas: [1, 2, (n, step = 1) => Math.ceil(n / step - 1e-9) * step],
  jika: [3, 3, (test, yes, no) => (test ? yes : no)],
};
const COMPARE = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '<>': (a, b) => a !== b };
const TOKEN = /\s*(?:(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)|([a-z_][a-z0-9_]*)|(<=|>=|<>|[-+*/%()<>=;,]))/iy;

const toNumber = (text) => Number(/^\d{1,3}(\.\d{3})+/.test(text) ? text.replaceAll('.', '').replace(',', '.') : text.replace(',', '.'));

function tokenize(text) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (text.slice(TOKEN.lastIndex).trim()) {
    const at = TOKEN.lastIndex;
    const found = TOKEN.exec(text);
    if (!found) throw new Error(`Tanda "${text.slice(at).trim()[0]}" tidak dikenal.`);
    tokens.push(found[1] ? { number: toNumber(found[1]) } : found[2] ? { name: found[2].toLowerCase() } : { sign: found[3] });
  }
  return tokens;
}

/**
 * Ubah teks rumus menjadi fungsi (nilai) => angka. Melempar Error berbahasa Indonesia bila rumusnya salah.
 * @param names nama yang boleh dipakai di dalam rumus
 */
export function compileFormula(text, names) {
  const tokens = tokenize(String(text ?? ''));
  const known = new Set(names);
  let at = 0;
  const peek = (sign) => tokens[at]?.sign === sign;
  const word = (name) => tokens[at]?.name === name && ++at;
  const expect = (sign) => {
    if (!peek(sign)) throw new Error(`Kurang tanda "${sign}".`);
    at++;
  };

  const chain = (next, operators) => () => {
    let left = next();
    for (let op; (op = tokens[at]?.sign) && operators[op];) {
      at++;
      const [a, b, run] = [left, next(), operators[op]];
      left = (v) => run(a(v), b(v));
    }
    return left;
  };

  function primary() {
    const token = tokens[at++];
    if (!token) throw new Error('Rumusnya belum selesai.');
    if (token.number != null) return () => token.number;
    if (token.sign === '(') {
      const inside = either();
      expect(')');
      return inside;
    }
    if (!token.name) throw new Error(`Tanda "${token.sign}" salah tempat.`);
    if (!peek('(')) {
      if (!known.has(token.name)) throw new Error(`"${token.name}" tidak dikenal.`);
      return (v) => Number(v[token.name]) || 0;
    }
    const [least, most, run] = FUNCTIONS[token.name] ?? [];
    if (!run) throw new Error(`Fungsi "${token.name}" tidak dikenal.`);
    at++;
    const args = [either()];
    while (peek(';') || peek(',')) {
      at++;
      args.push(either());
    }
    expect(')');
    if (args.length < least || args.length > most) throw new Error(`Isian ${token.name}(...) kurang atau berlebih. Pisahkan dengan titik koma.`);
    return (v) => run(...args.map((arg) => arg(v)));
  }
  function percent() {
    let value = primary();
    while (peek('%')) {
      at++;
      const whole = value;
      value = (v) => whole(v) / 100;
    }
    return value;
  }
  function signed() {
    if (!peek('-')) return percent();
    at++;
    const value = signed();
    return (v) => -value(v);
  }
  const product = chain(signed, { '*': (a, b) => a * b, '/': (a, b) => (b ? a / b : 0) });
  const sum = chain(product, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const compare = chain(sum, COMPARE);
  function both() {
    let left = compare();
    while (word('dan')) {
      const [a, b] = [left, compare()];
      left = (v) => a(v) && b(v);
    }
    return left;
  }
  function either() {
    let left = both();
    while (word('atau')) {
      const [a, b] = [left, both()];
      left = (v) => a(v) || b(v);
    }
    return left;
  }

  const run = either();
  if (at < tokens.length) throw new Error(`"${tokens[at].name ?? tokens[at].number ?? tokens[at].sign}" salah tempat.`);
  return (values) => {
    const result = Number(run(values));
    return Number.isFinite(result) ? result : 0;
  };
}
