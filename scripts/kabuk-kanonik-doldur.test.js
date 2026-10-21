'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { mainAdlari, parcaAdlari } = require('./kabuk-kanonik-doldur');

const H = (c) => c.repeat(20);

test('mainAdlari: index.html\'den main.js ve main.css', () => {
  const html = `<script defer="defer" src="./${H('a')}.main.js"></script><link href="./${H('b')}.main.css" rel="stylesheet">`;
  assert.deepEqual(mainAdlari(html), { js: `${H('a')}.main.js`, css: `${H('b')}.main.css` });
  assert.deepEqual(mainAdlari('<html></html>'), { js: null, css: null });
});

test('parcaAdlari: ilk harita js, sonraki css (webpack 5 sırası, 73768 ölçümü)', () => {
  const m = `a={0:"${H('1')}",923:"${H('2')}"};b={907:"${H('3')}"}`;
  assert.deepEqual(parcaAdlari(m), [`${H('1')}.0.js`, `${H('2')}.923.js`, `${H('3')}.907.css`]);
});

test('cekirdekBasvurulari: core/ varlıkları tekil+sıralı, .. reddedilir', () => {
  const { cekirdekBasvurulari } = require('./kabuk-kanonik-doldur');
  assert.deepEqual(cekirdekBasvurulari(['a="core/icons/B.svg";b="core/j.png";c="core/j.png"', 'core/../x.png']),
    ['core/icons/B.svg', 'core/j.png']);
});

test('ana: kabuk kanonik.json yazımı ATOMİK (geçici ad + rename) — yarım kanonik.json hiçbir okuyucuya görünmez', async () => {
  const http = require('node:http');
  const os = require('node:os');
  const path = require('node:path');
  const fs = require('fs-extra');
  const { ana } = require('./kabuk-kanonik-doldur');
  const ana20 = H('a');
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.endsWith('/index.html')) { res.end(`<script defer="defer" src="./${ana20}.main.js"></script>`); return; }
    if (u.endsWith('.LICENSE.txt')) { res.statusCode = 404; res.end(); return; }
    res.end(u.endsWith('.main.js') ? 'x;e.exports={i8:"9.9.9"};y' : 'x');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const hedef = await fs.mkdtemp(path.join(os.tmpdir(), 'kabuk-atomik-'));
  const nihai = path.join(hedef, 'kanonik.json');
  const yazilan = [];
  const orijinal = fs.writeFile;
  fs.writeFile = async (yol, ...a) => { yazilan.push(String(yol)); return orijinal.call(fs, yol, ...a); };
  const log = console.log;
  console.log = () => {};
  try {
    await ana(['--url', `http://127.0.0.1:${srv.address().port}/WebZKitap/index.html`, '--hedef', hedef]);
  } finally {
    fs.writeFile = orijinal;
    console.log = log;
    await new Promise((r) => { if (srv.closeAllConnections) srv.closeAllConnections(); srv.close(r); });
  }
  assert.ok(yazilan.length > 0, 'yazım izlendi');
  assert.ok(!yazilan.includes(nihai), `kanonik.json nihai adına doğrudan yazılmamalı: ${yazilan.filter((y) => y.includes('kanonik'))}`);
  const j = JSON.parse(await fs.readFile(nihai, 'utf8'));
  assert.equal(j.surum, '9.9.9');
  assert.deepEqual((await fs.readdir(hedef)).filter((a) => a.startsWith('kanonik.json')), ['kanonik.json'], 'geçici dosya kalmadı');
  await fs.remove(hedef);
});

// Yerel HTTP sunucuya karşı gerçek ana(); enjekte: fs.writeFile / fs.rename davranışı. Geçici dosya kalmamalı.
async function kabukDoldurHatali(enjekte) {
  const http = require('node:http');
  const os = require('node:os');
  const path = require('node:path');
  const fs = require('fs-extra');
  const { ana } = require('./kabuk-kanonik-doldur');
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.endsWith('/index.html')) { res.end(`<script defer="defer" src="./${H('a')}.main.js"></script>`); return; }
    if (u.endsWith('.LICENSE.txt')) { res.statusCode = 404; res.end(); return; }
    res.end(u.endsWith('.main.js') ? 'x;e.exports={i8:"9.9.9"};y' : 'x');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const hedef = await fs.mkdtemp(path.join(os.tmpdir(), 'kabuk-hata-'));
  const orj = { writeFile: fs.writeFile, rename: fs.rename };
  const log = console.log;
  console.log = () => {};
  let hata = null;
  try {
    enjekte(fs, orj);
    await ana(['--url', `http://127.0.0.1:${srv.address().port}/WebZKitap/index.html`, '--hedef', hedef]);
  } catch (e) { hata = e; } finally {
    fs.writeFile = orj.writeFile;
    fs.rename = orj.rename;
    console.log = log;
    await new Promise((r) => { if (srv.closeAllConnections) srv.closeAllConnections(); srv.close(r); });
  }
  const kalan = (await fs.readdir(hedef)).filter((a) => a.startsWith('kanonik.json'));
  await fs.remove(hedef);
  return { hata, kalan };
}

test('ikinci tur Y7: kanonik.json rename düşerse geçici dosya KALMAZ, hata yukarı çıkar, nihai kanonik.json yazılmaz', async () => {
  const { hata, kalan } = await kabukDoldurHatali((fs, orj) => {
    fs.rename = async (a, b, ...r) => {
      if (String(b).endsWith('kanonik.json')) throw new Error('RENAME-ENJEKTE');
      return orj.rename.call(fs, a, b, ...r);
    };
  });
  assert.ok(hata && /RENAME-ENJEKTE/.test(hata.message), `hata yukarı çıkmalı: ${hata && hata.message}`);
  assert.deepEqual(kalan, [], `geçici dosya kalmamalı: ${kalan}`);
});

test('ikinci tur Y7: kanonik.json geçici yazımı yarıda düşerse (ENOSPC benzeri) yarım geçici dosya KALMAZ', async () => {
  const { hata, kalan } = await kabukDoldurHatali((fs, orj) => {
    fs.writeFile = async (yol, ...r) => {
      if (/kanonik\.json\.tmp-/.test(String(yol))) {
        await orj.writeFile.call(fs, yol, '{yarim'); // yarım içerik diske düştü
        throw new Error('YAZMA-ENJEKTE');
      }
      return orj.writeFile.call(fs, yol, ...r);
    };
  });
  assert.ok(hata && /YAZMA-ENJEKTE/.test(hata.message));
  assert.deepEqual(kalan, [], `yarım geçici dosya kalmamalı: ${kalan}`);
});
