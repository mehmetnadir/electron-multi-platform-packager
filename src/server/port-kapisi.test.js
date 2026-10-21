'use strict';
// PORT KAPISI (21.10) — port 3000 YASAK; PORT yoksa 3001. Gerçek sunucu AÇILMAZ:
// varsayılan yol saf işlevle, yasak yol gerçek `node app.js` çıkışıyla ölçülür
// (kapı her require'dan önce çalıştığı için o koşu hiçbir yan etki başlatmaz).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const K = require('./port-kapisi');

const APP = path.join(__dirname, 'app.js');

test('portCoz: PORT yok/boş → 3001 (3000 DEĞİL)', () => {
  for (const env of [{}, { PORT: '' }, { PORT: '  ' }, { PORT: undefined }, null, undefined]) {
    assert.equal(K.portCoz(env), 3001, JSON.stringify(env));
    assert.notEqual(K.portCoz(env), 3000);
  }
});

test('portCoz: verilen port aynen geçer (3001, 3091 srv21, 3421)', () => {
  assert.equal(K.portCoz({ PORT: '3001' }), 3001);
  assert.equal(K.portCoz({ PORT: '3091' }), 3091);
  assert.equal(K.portCoz({ PORT: 3421 }), 3421);
});

test('portCoz: 3000 her yazımda yasak ("port 3000 yasak")', () => {
  for (const ham of ['3000', ' 3000 ', '03000', 3000, '3e3', '3000.0', '0xBB8', '+3000', '3E3', '0x0bb8']) {
    assert.throws(() => K.portCoz({ PORT: ham }), /port 3000 yasak/, String(ham));
  }
});

test('portCozVeyaCik: yasak portta stderr + exit(1), sonraki kod koşmaz', () => {
  const yazilan = [];
  const cikis = [];
  const proc = { stderr: { write: (s) => yazilan.push(s) }, exit: (k) => cikis.push(k) };
  K.portCozVeyaCik({ PORT: '3000' }, proc);
  assert.deepEqual(cikis, [1]);
  assert.match(yazilan.join(''), /port 3000 yasak/);
  const temiz = { stderr: { write: () => assert.fail('yazmamalı') }, exit: () => assert.fail('çıkmamalı') };
  assert.equal(K.portCozVeyaCik({}, temiz), 3001);
});

test('GERÇEK app.js: PORT=3000 → çıkış ≠ 0, "port 3000 yasak", dinleme yok [GERİLEME]', () => {
  // Emniyet: kapı bozulsa bile bu test 3000'e BAĞLANMAZ ve başlangıç süpürmesini koşmaz —
  // ön yükleme `listen`'i 99 ile çıkışa çevirir; HOME geçici dizindir (21.10: kapısız
  // mutant koşusu 3000'i 20 sn dinledi).
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'port-kapisi-'));
  const onYukleme = path.join(ev, 'listen-yok.js');
  fs.writeFileSync(onYukleme, "require('net').Server.prototype.listen = function () { process.exit(99); };\n");
  const r = spawnSync(process.execPath, ['-r', onYukleme, APP], {
    env: { ...process.env, PORT: '3000', HOME: ev }, encoding: 'utf8', timeout: 20000,
  });
  assert.notEqual(r.status, 0, `çıkış ${r.status} sinyal ${r.signal}`);
  assert.notEqual(r.status, 99, 'kapı çalışmadı: app.js listen\'e kadar geldi');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /port 3000 yasak/);
  assert.doesNotMatch(r.stdout, /çalışıyor|ConfigManager/, 'kapıdan önce hiçbir başlangıç kodu koşmamalı');
});

test('app.js kaynağı: kapı ilk kod satırı, 3000 varsayılanı geri gelmedi, listen kapının PORT\'unu kullanır', () => {
  const src = fs.readFileSync(APP, 'utf8');
  const ilkKod = src.split('\n').find((s) => s.trim() && !s.trim().startsWith('//'));
  assert.equal(ilkKod, "const PORT = require('./port-kapisi').portCozVeyaCik(process.env);");
  assert.doesNotMatch(src, /\|\|\s*3000\b/);
  assert.equal((src.match(/^const PORT\b/gm) || []).length, 1);
  assert.match(src, /server\.listen\(PORT,/);
});

test('run-agent.sh paketleyiciyi PORT=3001 ile açar (kapı bu portu değiştirmez)', (t) => {
  const yol = path.join(process.env.HOME || '', '.empp-agent', 'run-agent.sh');
  if (!fs.existsSync(yol)) { t.skip('bu makinede run-agent.sh yok'); return; }
  const s = fs.readFileSync(yol, 'utf8');
  const m = s.match(/PORT=(\d+) nohup node src\/server\/app\.js/);
  assert.ok(m, 'paketleyici_baslat satırı bulunamadı');
  assert.equal(K.portCoz({ PORT: m[1] }), 3001);
});
