'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const sharp = require('sharp');
const { kucukResimEkle } = require('./kucuk-resim-ekle');

const jpg = (w, h, r) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g: 10, b: 10 } } })
  .jpeg().toBuffer();

async function sahteZip(dizin, { sayfa = 3, thumbVar = [] } = {}) {
  const z = new AdmZip();
  z.addFile('data/BookContent.xml', Buffer.from('<x/>'));
  for (let i = 1; i <= sayfa; i++) z.addFile(`pages/${i}.jpg`, await jpg(1000, 1250, i * 40));
  for (const i of thumbVar) z.addFile(`thumbs/${i}.jpg`, Buffer.from(`eski-${i}`));
  const yol = path.join(dizin, 'g.zip');
  z.writeZip(yol);
  return yol;
}

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kre-'));

test('3 sayfa: 3 küçük resim 624 px genişlikte eklenir, öteki girdiler aynen', async () => {
  const d = gecici();
  const g = await sahteZip(d);
  const c = path.join(d, 'c.zip');
  assert.deepEqual(await kucukResimEkle(g, c), { eklendi: 3, varOlan: 0, sayfa: 3 });
  const z = new AdmZip(c);
  for (let i = 1; i <= 3; i++) {
    const m = await sharp(z.getEntry(`thumbs/${i}.jpg`).getData()).metadata();
    assert.equal(m.width, 624);
    assert.equal(m.height, 780);
    assert.equal(m.format, 'jpeg');
  }
  const k = new AdmZip(g);
  for (const e of k.getEntries()) assert.ok(e.getData().equals(z.getEntry(e.entryName).getData()), e.entryName);
  assert.deepEqual(z.getEntries().slice(0, 4).map((e) => e.entryName), k.getEntries().map((e) => e.entryName));
});

test('var olan thumbs/2.jpg dokunulmaz', async () => {
  const d = gecici();
  const g = await sahteZip(d, { thumbVar: [2] });
  const c = path.join(d, 'c.zip');
  assert.deepEqual(await kucukResimEkle(g, c), { eklendi: 2, varOlan: 1, sayfa: 3 });
  assert.equal(new AdmZip(c).getEntry('thumbs/2.jpg').getData().toString(), 'eski-2');
});

test('sayfasız zip hata verir', async () => {
  const d = gecici();
  const z = new AdmZip();
  z.addFile('data/BookContent.xml', Buffer.from('<x/>'));
  const g = path.join(d, 'g.zip');
  z.writeZip(g);
  await assert.rejects(kucukResimEkle(g, path.join(d, 'c.zip')), /pages\/N/);
});

test('girdi = çıktı reddedilir', async () => {
  const d = gecici();
  const g = await sahteZip(d);
  await assert.rejects(kucukResimEkle(g, g), /aynı olamaz/);
});

function kodla(b) {
  const c = Buffer.from(b);
  for (let i = 0; i < Math.min(100, c.length); i++) c[i] = (256 - c[i]) & 0xff;
  return c;
}

test('kodlu PNG sayfa: düz JPEG küçük resim 624 px; zip\'teki sayfa kodlu hâliyle kalır', async () => {
  const d = gecici();
  const png = await sharp({ create: { width: 800, height: 1000, channels: 3, background: { r: 9, g: 99, b: 9 } } })
    .png().toBuffer();
  const kodlu = kodla(png);
  assert.notDeepEqual([...kodlu.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const z = new AdmZip();
  z.addFile('data/BookContent.xml', Buffer.from('<x/>'));
  z.addFile('pages/1.png', kodlu);
  const g = path.join(d, 'g.zip');
  z.writeZip(g);
  const c = path.join(d, 'c.zip');
  assert.deepEqual(await kucukResimEkle(g, c), { eklendi: 1, varOlan: 0, sayfa: 1 });
  const cz = new AdmZip(c);
  const t = cz.getEntry('thumbs/1.jpg').getData();
  assert.deepEqual([...t.subarray(0, 2)], [0xff, 0xd8]);
  assert.equal((await sharp(t).metadata()).width, 624);
  assert.ok(cz.getEntry('pages/1.png').getData().equals(kodlu));
});

test('tanınmayan sayfa baytı: dosya adıyla açık hata', async () => {
  const d = gecici();
  const z = new AdmZip();
  z.addFile('pages/1.png', Buffer.from('bu bir resim degil, yeterince uzun bir metin'));
  const g = path.join(d, 'g.zip');
  z.writeZip(g);
  await assert.rejects(kucukResimEkle(g, path.join(d, 'c.zip')), /pages\/1\.png/);
});
