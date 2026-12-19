'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');
const { hzipKaynaktan } = require('./hzip-kaynaktan');

// Sistem `zip` ile gerçek (deflate) zip kurar; yerelKaynak yerel başlık okur.
function zipKur(dosyalar) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hzk-'));
  const kok = path.join(d, 'kok');
  for (const [rel, icerik] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, rel)), { recursive: true });
    fs.writeFileSync(path.join(kok, rel), icerik);
  }
  const z = path.join(d, 'build.zip');
  execFileSync('zip', ['-q', '-r', '-X', z, '.'], { cwd: kok });
  return { d, z };
}

const kitap = (k, id) => ({
  [`assets/public/${k}/assets/${id}/data/BookContent.xml`]: `<book id="${id}"/>`,
  [`assets/public/${k}/assets/${id}/pages/1.png`]: `sayfa-${id}`,
  [`assets/public/${k}/assets/${id}/thumbs/1.jpg`]: `kucuk-${id}`,
  [`assets/public/${k}/assets/${id}/audio/a.mp3`]: `ses-${id}`,
});

test('iki kitaplı build.zip: yalnız 222 çıkar, adlar önekten arınmış', async () => {
  const { d, z } = zipKur({ ...kitap('book1', '111'), ...kitap('book2', '222'), 'assets/public/index.html': 'x' });
  const c = path.join(d, 'out', '222-1.zip');
  const r = await hzipKaynaktan(z, '222', c);
  assert.equal(r.onek, 'assets/public/book2/assets/222/');
  assert.deepEqual([r.girdi, r.pages, r.thumbs], [4, 1, 1]);
  const cz = new AdmZip(c);
  assert.deepEqual(cz.getEntries().map((e) => e.entryName).sort(),
    ['audio/a.mp3', 'data/BookContent.xml', 'pages/1.png', 'thumbs/1.jpg']);
  assert.equal(cz.getEntry('pages/1.png').getData().toString(), 'sayfa-222');
});

test('önek bulunamazsa hata; birden çok önek listelenir', async () => {
  const { d, z } = zipKur({ ...kitap('book1', '111') });
  await assert.rejects(hzipKaynaktan(z, '999', path.join(d, 'c.zip')), /bulunamadı/);
  const iki = zipKur({ ...kitap('book1', '111'), ...kitap('book2', '111') });
  await assert.rejects(hzipKaynaktan(iki.z, '111', path.join(iki.d, 'c.zip')), /birden çok.*book1.*book2/);
});

test('BookContent.xml ya da sayfa yoksa hata', async () => {
  const a = zipKur({ 'assets/111/pages/1.png': 'p' });
  await assert.rejects(hzipKaynaktan(a.z, '111', path.join(a.d, 'c.zip')), /BookContent/);
  const b = zipKur({ 'assets/111/data/BookContent.xml': '<b/>' });
  await assert.rejects(hzipKaynaktan(b.z, '111', path.join(b.d, 'c.zip')), /pages/);
});
