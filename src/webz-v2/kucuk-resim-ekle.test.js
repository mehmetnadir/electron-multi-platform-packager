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
