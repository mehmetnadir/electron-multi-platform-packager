'use strict';

// hzip-kaynaktan — set paketinin `build.zip`'inden tek kitabın H zip'ini (data/, pages/, thumbs/ …) çıkarır.
// (19.12, Nadir: "web kopyası olmayanlar için SCORM paketten biz üretelim".)
// Okuma `yerelKaynak` ile girdi girdi yapılır (tüm zip belleğe alınmaz); yazma adm-zip ile.
//
// Kullanım: node src/webz-v2/hzip-kaynaktan.js --girdi <build.zip> --kimlik <assetId> --cikti <dizin/<id>-<vs>.zip>

const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { yerelKaynak } = require('./webz-derle');

// `…/assets/<id>/` önekleri (kök ya da herhangi bir derinlikte). Döner: benzersiz öneklerin listesi.
function onekleriBul(adlar, kimlik) {
  const m = `assets/${kimlik}/`;
  const onekler = new Set();
  for (const ad of adlar) {
    const i = ad.startsWith(m) ? 0 : ad.indexOf(`/${m}`) + 1;
    if (ad.startsWith(m) || i > 0) onekler.add(ad.slice(0, i + m.length));
  }
  return [...onekler].sort();
}

async function hzipKaynaktan(girdi, kimlik, cikti) {
  if (!girdi || !kimlik || !cikti) throw new Error('girdi, kimlik ve çıktı gerekli');
  if (!/^\d+$/.test(String(kimlik))) throw new Error(`kimlik sayı olmalı: ${kimlik}`);
  if (path.resolve(girdi) === path.resolve(cikti)) throw new Error('çıktı yolu girdiyle aynı olamaz');
  const kaynak = yerelKaynak(girdi);
  const dizin = await kaynak.dizin();
  const onekler = onekleriBul([...dizin.values()].map((g) => g.ad), String(kimlik));
  if (onekler.length !== 1) {
    throw new Error(`assets/${kimlik}/ öneki ${onekler.length === 0 ? 'bulunamadı' : 'birden çok'}: `
      + `[${onekler.join(', ')}]`);
  }
  const onek = onekler[0];
  const secilen = [...dizin.values()].filter((g) => g.ad.startsWith(onek) && !g.dizin && g.ad.length > onek.length);
  const adlar = secilen.map((g) => g.ad.slice(onek.length));
  if (!adlar.includes('data/BookContent.xml')) throw new Error(`data/BookContent.xml yok (önek ${onek})`);
  if (!adlar.some((a) => /^pages\/[^/]+$/.test(a))) throw new Error(`pages/ altında dosya yok (önek ${onek})`);

  const hedef = new AdmZip();
  let bayt = 0;
  for (const g of secilen) {
    const veri = await kaynak.oku(g);
    hedef.addFile(g.ad.slice(onek.length), veri);
    bayt += veri.length;
  }
  fs.mkdirSync(path.dirname(path.resolve(cikti)), { recursive: true });
  hedef.writeZip(cikti);
  return {
    onek, girdi: secilen.length, bayt,
    pages: adlar.filter((a) => a.startsWith('pages/')).length,
    thumbs: adlar.filter((a) => a.startsWith('thumbs/')).length,
  };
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
  if (!a.girdi || !a.kimlik || !a.cikti) {
    throw new Error('kullanım: hzip-kaynaktan --girdi <build.zip> --kimlik <assetId> --cikti <zip>');
  }
  const r = await hzipKaynaktan(a.girdi, a.kimlik, a.cikti);
  console.log(`önek ${r.onek} · girdi ${r.girdi} · bayt ${r.bayt} · pages ${r.pages} · thumbs ${r.thumbs}`);
}

module.exports = { hzipKaynaktan, onekleriBul };

if (require.main === module) {
  ana(process.argv.slice(2)).catch((e) => { console.error(`HATA: ${e.message}`); process.exit(1); });
}
