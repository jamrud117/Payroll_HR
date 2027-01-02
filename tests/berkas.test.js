// Tes kerapian berkas: impor yang putus, fungsi yang tidak dipakai, ikon yang hilang, daftar muat awal, dan kunci di config.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(path, 'utf8');
const files = readdirSync(join(ROOT, 'assets/js'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => join(ROOT, 'assets/js', f));
const name = (path) => relative(ROOT, path).replaceAll('\\', '/');

const IMPORT = /^import (?:(?:([\w$]+)|\{([^}]*)\})\s+from\s+)?'(\.[^']+)'/gm;
const importsOf = (path) => [...read(path).matchAll(IMPORT)].map(([, main, list, from]) => ({
  target: resolve(dirname(path), from),
  names: main ? ['default'] : (list ?? '').split(',').map((n) => n.trim().split(' as ')[0]).filter(Boolean),
}));
const lazyOf = (path) => [...read(path).matchAll(/import\('(\.[^']+)'\)/g)].map(([, from]) => resolve(dirname(path), from));
function exportsOf(path) {
  const text = read(path);
  const names = [...text.matchAll(/^export (?:async )?(?:const|function|class) ([\w$]+)/gm)].map((m) => m[1]);
  return new Set(/^export default/m.test(text) ? [...names, 'default'] : names);
}

test('semua impor menunjuk ke berkas dan nama yang ada', () => {
  for (const file of files) {
    for (const target of lazyOf(file)) assert.ok(existsSync(target), `${name(file)} memuat ${name(target)} yang tidak ada`);
    for (const { target, names } of importsOf(file)) {
      assert.ok(existsSync(target), `${name(file)} mengimpor ${name(target)} yang tidak ada`);
      const available = exportsOf(target);
      for (const n of names) assert.ok(available.has(n), `${name(file)} mengimpor ${n}, tidak ada di ${name(target)}`);
    }
  }
});

// Elemen halaman dengan id="app" juga bisa dipanggil sebagai app, jadi impor yang lupa tidak langsung terasa
test('berkas yang memakai app mengimpornya dari store.js', () => {
  for (const file of files.filter((f) => !f.endsWith('store.js'))) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    if (/(?<![\w$.'"`/-])app\./.test(text)) assert.match(text, /import \{[^}]*\bapp\b[^}]*\} from '[^']*store\.js'/, `${name(file)} memakai app tanpa impor`);
  }
});

test('tidak ada fungsi atau impor yang menganggur', () => {
  const used = new Set();
  const idle = [];
  const count = (text, word) => text.match(new RegExp(`(?<![\\w$])(?<!(?<!\\.\\.)\\.)${word.replaceAll('$', '\\$')}(?![\\w$])`, 'g'))?.length ?? 0;
  for (const file of files) {
    const text = read(file);
    for (const target of lazyOf(file)) used.add(`${target}:default`);
    for (const { target, names } of importsOf(file)) for (const n of names) used.add(`${target}:${n}`);
    for (const [, list] of text.matchAll(/^import \{([^}]*)\}/gm)) {
      for (const n of list.split(',').map((x) => x.trim().split(' as ').at(-1)).filter(Boolean)) if (count(text, n) < 2) idle.push(`${name(file)}: impor ${n}`);
    }
  }
  const tested = readdirSync(join(ROOT, 'tests')).filter((f) => f !== 'berkas.test.js').map((f) => read(join(ROOT, 'tests', f))).join('\n');
  for (const file of files) for (const n of exportsOf(file)) if (!used.has(`${file}:${n}`) && !count(tested, n)) idle.push(`${name(file)}: ekspor ${n}`);
  assert.deepEqual(idle, []);
});

test('ikon yang dipakai ada di sprite, dan tidak ada ikon sisa', () => {
  const sprite = new Set([...read(join(ROOT, 'assets/img/icons.svg')).matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  const code = files.map(read).join('\n');
  const missing = [...code.matchAll(/icon\('([a-z-]+)'/g)].map((m) => m[1]).filter((icon) => !sprite.has(icon));
  assert.deepEqual(missing, [], 'ikon belum ada di icons.svg');
  assert.deepEqual([...sprite].filter((icon) => !code.includes(`'${icon}'`)), [], 'ikon tidak dipakai');
});

test('daftar muat awal di index.html sama dengan modul yang dibutuhkan', () => {
  const eager = new Set();
  const walk = (file) => {
    if (eager.has(file)) return;
    eager.add(file);
    importsOf(file).forEach(({ target }) => walk(target));
  };
  walk(join(ROOT, 'assets/js/main.js'));
  walk(join(ROOT, 'assets/js/pages/home.js')); // hampir semua orang mulai dari Beranda
  const listed = [...read(join(ROOT, 'index.html')).matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...eager].map(name).filter((f) => f !== 'assets/js/main.js').sort());
});

test('config.js aman untuk repositori publik', () => {
  const config = read(join(ROOT, 'assets/js/config.js'));
  assert.doesNotMatch(config, /'sb_secret_/, 'ganti secret key dengan publishable key');
  for (const [, payload] of config.matchAll(/'eyJ[\w-]+\.([\w-]+)\./g)) {
    assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).role, 'anon', 'kunci service_role tidak boleh ada di sini');
  }
});
