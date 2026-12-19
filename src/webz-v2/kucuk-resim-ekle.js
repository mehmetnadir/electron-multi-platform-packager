'use strict';

// kucuk-resim-ekle — zip'te `thumbs/N.jpg` olmayan her `pages/N.<uzantı>` için küçük resim üretir.
// (19.12, Nadir: kitap 11840 zip'inde thumbs/ boş; küçük resimler sayfalardan üretilsin.)
// Var olan küçük resme dokunmaz; öteki girdileri aynen kopyalar (sıra korunur); yeniler sona eklenir.
//
// Kullanım: `node src/webz-v2/kucuk-resim-ekle.js --girdi <zip> --cikti <zip>`

const path = require('path');
const AdmZip = require('adm-zip');

const GENISLIK = 624;
const KALITE = 80;
const SAYFA_RE = /^pages\/(\d+)\.(jpe?g|png|webp)$/i;

const PNG_IMZA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ILK_BAYT = 100;

function resimMi(b) {
  const png = b.length >= 8 && b.subarray(0, 8).equals(PNG_IMZA);
  const jpg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return png || jpg;
}

// Kodlu sayfa (Web-Z): ilk 100 bayt `b = (256 - b) & 0xFF` ile çevrilmiş. Düz sayfa aynen döner.
function sayfaCoz(ad, ham) {
  if (resimMi(ham)) return ham;
  const c = Buffer.from(ham);
  const sinir = Math.min(ILK_BAYT, c.length);
  for (let i = 0; i < sinir; i++) c[i] = (256 - c[i]) & 0xff;
  if (!resimMi(c)) throw new Error(`sayfa ne PNG/JPEG ne de kodlu PNG/JPEG: ${ad}`);
  return c;
}

// girdi: kaynak zip; cikti: hedef zip (girdiden farklı). Döner {eklendi, varOlan, sayfa}.
async function kucukResimEkle(girdi, cikti) {
  if (!girdi || !cikti) throw new Error('girdi ve çıktı yolu gerekli');
  if (path.resolve(girdi) === path.resolve(cikti)) throw new Error('çıktı yolu girdiyle aynı olamaz');
  const sharp = require('sharp');
  const kaynak = new AdmZip(girdi);
  const girdiler = kaynak.getEntries();
  const adlar = new Set(girdiler.map((e) => e.entryName));
  const sayfalar = girdiler.filter((e) => !e.isDirectory && SAYFA_RE.test(e.entryName));
  if (sayfalar.length === 0) throw new Error(`zip içinde pages/N resmi yok: ${girdi}`);

  const hedef = new AdmZip();
  for (const e of girdiler) {
    if (e.isDirectory) hedef.addFile(e.entryName, Buffer.alloc(0));
    else hedef.addFile(e.entryName, e.getData());
  }
  let eklendi = 0;
  let varOlan = 0;
  for (const e of sayfalar) {
    const no = e.entryName.match(SAYFA_RE)[1];
    const ad = `thumbs/${no}.jpg`;
    if (adlar.has(ad)) { varOlan++; continue; }
    let buf;
    try {
      buf = await sharp(sayfaCoz(e.entryName, e.getData())).resize({ width: GENISLIK }).jpeg({ quality: KALITE }).toBuffer();
    } catch (err) {
      throw new Error(`küçük resim üretilemedi (${e.entryName}): ${err.message}`);
    }
    hedef.addFile(ad, buf);
    eklendi++;
  }
  hedef.writeZip(cikti);
  return { eklendi, varOlan, sayfa: sayfalar.length };
}

function argumanlar(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`beklenmeyen argüman: ${argv[i]}`);
    a[argv[i].slice(2)] = argv[i + 1];
  }
  return a;
}

async function ana(argv) {
  const a = argumanlar(argv);
  if (!a.girdi || !a.cikti) throw new Error('kullanım: kucuk-resim-ekle --girdi <zip> --cikti <zip>');
  const r = await kucukResimEkle(a.girdi, a.cikti);
  console.log(`eklendi ${r.eklendi} · var olan ${r.varOlan} · sayfa ${r.sayfa}`);
}

module.exports = { kucukResimEkle, GENISLIK, KALITE };

if (require.main === module) {
  ana(process.argv.slice(2)).catch((e) => { console.error(`HATA: ${e.message}`); process.exit(1); });
}
