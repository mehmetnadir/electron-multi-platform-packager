'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { dakikaOku, zamanAsimiKur } = require('./eb-zaman-asimi');

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const yasiyor = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (hata) {
    return hata.code === 'EPERM';
  }
};
const kapanisBekle = (child) => new Promise((r) => child.once('close', r));

test('dakikaOku: yok/geçersiz/negatif → 60, "5" → 5', () => {
  assert.strictEqual(dakikaOku({}), 60);
  assert.strictEqual(dakikaOku({ EMPP_EB_ZAMAN_ASIMI_DK: 'abc' }), 60);
  assert.strictEqual(dakikaOku({ EMPP_EB_ZAMAN_ASIMI_DK: '-3' }), 60);
  assert.strictEqual(dakikaOku({ EMPP_EB_ZAMAN_ASIMI_DK: '0' }), 60);
  assert.strictEqual(dakikaOku({ EMPP_EB_ZAMAN_ASIMI_DK: '' }), 60);
  assert.strictEqual(dakikaOku({ EMPP_EB_ZAMAN_ASIMI_DK: '5' }), 5);
});

test('asılı süreç öldürülür, zamanAsimi() true', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'],
    { detached: true, stdio: 'ignore' });
  const kapandi = kapanisBekle(child);
  const z = zamanAsimiKur(child, 1, { ms: 200, killMs: 2000, log: () => {} });
  await kapandi;
  assert.strictEqual(z.zamanAsimi(), true);
  assert.strictEqual(yasiyor(child.pid), false);
});

test('torun süreç de ölür (grup kill)', async () => {
  const kod = `
    const { spawn } = require('child_process');
    const t = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
    console.log(t.pid);
    setInterval(()=>{},1000);
  `;
  const child = spawn(process.execPath, ['-e', kod],
    { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const torunPid = await new Promise((resolve) => {
    child.stdout.once('data', (d) => resolve(Number(String(d).trim())));
  });
  assert.ok(yasiyor(torunPid), 'torun başlangıçta yaşıyor olmalı');
  const kapandi = kapanisBekle(child);
  const z = zamanAsimiKur(child, 1, { ms: 200, killMs: 2000, log: () => {} });
  await kapandi;
  await bekle(300);
  assert.strictEqual(z.zamanAsimi(), true);
  const yasadi = yasiyor(torunPid);
  if (yasadi) process.kill(torunPid, 'SIGKILL');
  assert.strictEqual(yasadi, false, 'torun öldürülmeli');
});

test('SIGTERM yok sayan süreç SIGKILL ile ölür', async () => {
  const child = spawn(process.execPath,
    ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],
    { detached: true, stdio: 'ignore' });
  await bekle(300);
  const kapandi = kapanisBekle(child);
  const z = zamanAsimiKur(child, 1, { ms: 200, killMs: 500, log: () => {} });
  await kapandi;
  assert.strictEqual(z.zamanAsimi(), true);
  assert.strictEqual(yasiyor(child.pid), false);
});

test('lider SIGTERM ile çıkar, SIGTERM yok sayan torun yine SIGKILL ile ölür', async () => {
  const kod = `
    const { spawn } = require('child_process');
    const t = spawn(process.execPath,
      ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], { stdio: 'ignore' });
    console.log(t.pid);
    setInterval(()=>{},1000);
  `;
  const child = spawn(process.execPath, ['-e', kod],
    { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const torunPid = await new Promise((resolve) => {
    child.stdout.once('data', (d) => resolve(Number(String(d).trim())));
  });
  await bekle(300);
  const cikti = new Promise((r) => child.once('exit', r));
  const z = zamanAsimiKur(child, 1, { ms: 200, killMs: 600, log: () => {} });
  await cikti;
  z.temizle();
  assert.ok(yasiyor(torunPid), 'lider çıktıktan hemen sonra torun hâlâ yaşıyor olmalı');
  await bekle(1200);
  const yasadi = yasiyor(torunPid);
  if (yasadi) process.kill(torunPid, 'SIGKILL');
  assert.strictEqual(yasadi, false, 'exit/temizle SIGKILL adımını iptal etmemeli');
});

test('normal biten süreçte zamanAsimi() false, zamanlayıcı temizlenir', async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'],
    { detached: true, stdio: 'ignore' });
  const kapandi = kapanisBekle(child);
  const loglar = [];
  const z = zamanAsimiKur(child, 1, { ms: 400, killMs: 400, log: (m) => loglar.push(m) });
  await kapandi;
  await bekle(800);
  assert.strictEqual(z.zamanAsimi(), false);
  assert.deepStrictEqual(loglar, []);
});

test('kaynak sentinel: packagingService spawn bloğunda detached + yardımcı çağrısı', () => {
  const kaynak = fs.readFileSync(path.join(__dirname, 'packagingService.js'), 'utf8');
  const bas = kaynak.indexOf('async runElectronBuilder(');
  assert.ok(bas > 0);
  const blok = kaynak.slice(bas, bas + 9000);
  assert.match(blok, /spawn\(electronBuilderBin\.command[\s\S]*?detached: true/);
  assert.match(blok, /require\('\.\/eb-zaman-asimi'\)/);
  assert.match(blok, /zamanAsimiKur\(child/);
  assert.match(blok, /ebZaman\.zamanAsimi\(\)/);
});
