#!/usr/bin/env node
'use strict';
/**
 * KANONİK MOTOR ÖNBELLEĞİNİ DOLDURUR — `~/.empp-agent/motor/{kanonik.json, 43e…js, eşlik…}`.
 *
 * Kaynak (varsayılan): player-guncelle skill'inin `scripts/sync-engine.sh` çıktısı
 * (`~/01dev/etkinlik-creator-yeniden/build/43e23fce2b7009474555a77.js`) — srv21
 * `preview/build/` ile byte-aynı olması gereken dosya (KANCASIZ). `--srv21` verilirse srv21'deki
 * kopyanın sha'sı SALT OKUMA ile kıyaslanır; kancasız kaynakta uyuşmazsa önbellek YAZILMAZ.
 *
 * KANCALI KAYNAK (21.10, k-kanalı 2b111): sayfa-katman kancası 43e23'ün sonuna eklenir ve katman
 * motorunu (`2b111a3aee86ed32e95ac48.js`) aynı klasörden yükler. Canlı WebZKitap kopyası kancalıdır
 * (srv21 preview/build kancasızdır — ölçüldü). `--kaynak-url <https>` canlı kopyayı indirir; kaynak
 * KANCALIysa eşlik dosyası ZORUNLUDUR (`--eslik`/`--eslik-url`; verilmezse kaynağın yanından türetilir:
 * URL'de aynı klasör, yerel dosyada aynı dizin). Eşlik `node --check` + sha12 ile doğrulanır,
 * `kanonik.json`'a `eslik: [{ad, sha12, boyut}]` olarak yazılır; `motorDegistir` onu okuyucu köküne koyar.
 * Kancasız kaynağa eşlik verilemez. Kanca imzası: `motor-surumu.js` `KANCA_IMZALARI`.
 *
 * Sürüm: motor dosyasında sürüm dizgesi yok (ölçüldü) → derleme tarihi `YYYY.M.D`
 * (release bundle mtime'ı), aynı gün ikinci farklı derleme `YYYY.M.D.N`. İndirilen kaynakta derleme
 * tarihi yoktur → `--surum <a.b.c>` ile açık verilir. Yeni kanonik, öncekinden kesin YÜKSEK sürüm
 * almazsa YAZILMAZ (bayat dosya yeni kanonik olamaz). Her yazımda önceki kanonik `surumler`
 * haritasına eklenir (sha12 → surum) — motorDegistir "kanonikten yeni" kopyayı bu haritadan tanır.
 *
 * TESLİM KLASÖRÜ (21.10, tek kanonik — Etkinlik K155): `--teslim <dizin>` Etkinlik'in teslim klasöründen
 * 43e23 + eşliği alır ve `SHA256SUMS` (+ varsa `MD5SUMS`) ile DOĞRULAR: iki dosya da özet dosyasında
 * listelenmeli, hash'ler tutmalı; tutmazsa hiçbir şey yazılmaz. `--kaynak`/`--eslik` ile birlikte verilmez.
 * Tek komut: `node scripts/motor-kanonik-doldur.js --teslim <dizin> [--surum a.b.c]`.
 *
 * Yazım sırası: 43e23 → eşlik → kanonik.json (her biri geçici dosya + yeniden adlandırma). Ara
 * durumda `kanonikYukle` sha12 uyuşmazlığı görür ve null döner (hiçbir şey değişmez).
 *
 * Kullanım: node scripts/motor-kanonik-doldur.js [--kaynak <js> | --kaynak-url <https>]
 *   [--eslik <js> | --eslik-url <https>] [--surum <a.b.c>] [--hedef <dir>] [--srv21]
 *   node scripts/motor-kanonik-doldur.js --teslim <dizin> [--surum <a.b.c>] [--hedef <dir>]
 */
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const fs = require('fs-extra');
const M = require('../src/packaging/motor-surumu');

const AD = M.MOTOR_DOSYA_ADI;
const ETK = path.join(os.homedir(), '01dev', 'etkinlik-creator-yeniden');
const VARSAYILAN_KAYNAK = path.join(ETK, 'build', AD);
const RELEASE = path.join(ETK, 'Activities_Player-main', 'release', 'impark-activity.bundle.js');
const VARSAYILAN_HEDEF = path.join(os.homedir(), '.empp-agent', 'motor');
/** Sağlamlık simgeleri (player-guncelle §3) — biri 0 ise kaynak kırık sayılır. */
const SIMGELER = ['createKeyboardWriteActivity', 'kbwrite', 'completionAction', 'regions',
  'answerKeysVisible'];

/** Derleme tarihinden sürüm üretir; aynı gün başka sha varsa .N eki. SAF. */
function surumUret(tarih, sha12, onceki) {
  const taban = `${tarih.getFullYear()}.${tarih.getMonth() + 1}.${tarih.getDate()}`;
  const harita = { ...((onceki && onceki.surumler) || {}) };
  if (onceki && onceki.sha12) harita[onceki.sha12] = onceki.surum;
  if (harita[sha12]) return harita[sha12];
  const ayniGun = Object.values(harita).filter((s) => s === taban || s.startsWith(`${taban}.`));
  return ayniGun.length ? `${taban}.${ayniGun.length}` : taban;
}

/**
 * Yazılacak sürümü seçer ve geriye gitmeyi engeller. SAF.
 * @param {{elle?: string|null, tarih: Date, sha12: string, onceki: object|null}} g
 */
function surumSec({ elle, tarih, sha12, onceki }) {
  const harita = { ...((onceki && onceki.surumler) || {}) };
  if (onceki && onceki.sha12 && onceki.surum) harita[onceki.sha12] = onceki.surum;
  let surum;
  if (elle) {
    if (!M.surumParcala(elle)) throw new Error(`--surum geçersiz: ${elle}`);
    if (harita[sha12] && harita[sha12] !== elle) {
      throw new Error(`bu içerik (${sha12}) zaten ${harita[sha12]} sürümünde kayıtlı; --surum ${elle} çelişir`);
    }
    const baska = Object.entries(harita).find(([s, v]) => v === elle && s !== sha12);
    if (baska) throw new Error(`sürüm ${elle} başka bir motora (${baska[0]}) ait`);
    surum = elle;
  } else {
    surum = surumUret(tarih, sha12, onceki);
  }
  if (onceki && onceki.sha12 && onceki.surum && sha12 !== onceki.sha12
      && M.surumKiyasla(surum, onceki.surum) !== 1) {
    throw new Error(`yeni kanonik (${sha12}) sürümü ${surum}, öncekinden (${onceki.sha12} ${onceki.surum}) `
      + 'yüksek değil — bayat dosya yeni kanonik olamaz (--surum ile açık ver)');
  }
  return surum;
}

/**
 * Yeni kanonik.json gövdesi. `eslik` yalnız doluysa yazılır. SAF.
 * Önceki `gManifest` (kasa eşitlemesinin yeniden oynatma çapası, `src/agent/kanonik-esitle.js` O4)
 * AYNEN taşınır (2. inceleme Ö1): elle doldurma ya da eşitleme ortasında çökme çapayı silerse aynı
 * setin eski imzalı manifesti yeniden kabul edilirdi. Çapayı yalnız kanonik-esitle ilerletir.
 */
function kanonikKur({ sha12, boyut, surum, surumKaynagi, kaynak, onceki, zaman, eslik }) {
  const surumler = { ...((onceki && onceki.surumler) || {}) };
  if (onceki && onceki.sha12 && onceki.surum) surumler[onceki.sha12] = onceki.surum;
  surumler[sha12] = surum;
  const govde = { sha12, surum, surumKaynagi: surumKaynagi || 'derleme-tarihi', boyut, kaynak,
    yazildi: zaman, surumler };
  if (Array.isArray(eslik) && eslik.length) govde.eslik = eslik;
  if (onceki && onceki.gManifest && typeof onceki.gManifest === 'object') govde.gManifest = onceki.gManifest;
  return govde;
}

/** https adresini dosyaya indirir (curl). Test enjekte eder. */
function indir(url, hedefDosya) {
  if (!/^https:\/\//.test(url)) throw new Error(`yalnız https adresi indirilir: ${url}`);
  execFileSync('curl', ['-fsS', '--max-time', '120', '-o', hedefDosya, url]);
}

/** Geçici dosya + yeniden adlandırma; yazılan içerik geri okunup sha12 doğrulanır. */
function atomikKopya(kaynakDosya, hedefDosya) {
  const gecici = `${hedefDosya}.tmp-${process.pid}`;
  fs.copyFileSync(kaynakDosya, gecici);
  if (M.sha12Hesapla(fs.readFileSync(gecici)) !== M.sha12Hesapla(fs.readFileSync(kaynakDosya))) {
    throw new Error(`geri okuma tutmadı: ${hedefDosya}`);
  }
  fs.renameSync(gecici, hedefDosya);
}

/** Eşlik kaynağını çözer: açık bayrak > kaynağın yanı. Bulunamazsa null. */
function eslikKaynagi({ al, kaynak, indirFn, gecici }) {
  const url = al('--eslik-url', null);
  const yerel = al('--eslik', null);
  if (url && yerel) throw new Error('--eslik ve --eslik-url birlikte verilemez');
  const ad = M.ESLIK_AD_VARSAYILAN;
  if (yerel) return { yol: yerel, etiket: yerel };
  const hedef = path.join(gecici, ad);
  if (url) {
    indirFn(url, hedef);
    return { yol: hedef, etiket: url };
  }
  if (kaynak.url) {
    const turetilmis = kaynak.url.replace(/[^/]+$/, ad);
    indirFn(turetilmis, hedef);
    return { yol: hedef, etiket: turetilmis };
  }
  const yan = path.join(path.dirname(kaynak.yol), ad);
  return fs.existsSync(yan) ? { yol: yan, etiket: yan } : null;
}

/**
 * Teslim klasöründeki özet dosyalarını doğrular. `SHA256SUMS` ZORUNLU; `MD5SUMS` varsa o da tutmalı.
 * Hedef dosyalar (43e23 + eşlik) her özet dosyasında listelenmeli; özet dosyasındaki VAR olan her
 * dosya da tutmalı (bir başka dosyanın bozuk olması teslimi şüpheli yapar). Satır biçimi:
 * `<hex>  <yol>`, `<hex> *<yol>` ya da tek boşluklu `<hex> <yol>` (Etkinlik teslimi); yol teslim klasörüne göre.
 * @returns {{kaynak:string, eslik:string}} doğrulanmış yollar
 */
function teslimDogrula(dizin) {
  if (!fs.existsSync(dizin)) throw new Error(`teslim klasörü yok: ${dizin}`);
  const hedefler = [AD, M.ESLIK_AD_VARSAYILAN];
  for (const ad of hedefler) {
    if (!fs.existsSync(path.join(dizin, ad))) throw new Error(`teslimde ${ad} yok: ${dizin}`);
  }
  const takimlar = [['SHA256SUMS', 'sha256', true], ['MD5SUMS', 'md5', false]];
  for (const [dosyaAd, algo, zorunlu] of takimlar) {
    const yol = path.join(dizin, dosyaAd);
    if (!fs.existsSync(yol)) {
      if (zorunlu) throw new Error(`teslimde ${dosyaAd} yok — doğrulanamayan dosya kanonik olamaz`);
      continue;
    }
    const kayitli = new Map();
    for (const satir of fs.readFileSync(yol, 'utf8').split(/\r?\n/)) {
      // GNU: `<hex>  <yol>` (iki boşluk) ya da `<hex> *<yol>`; BSD/Etkinlik: `<hex> <yol>` (tek boşluk).
      const m = satir.match(/^([0-9a-fA-F]{32,64})(?: \*| {1,2})(\S.*)$/);
      if (m) kayitli.set(path.normalize(m[2]), m[1].toLowerCase());
    }
    for (const ad of hedefler) {
      if (!kayitli.has(ad)) throw new Error(`${dosyaAd} içinde ${ad} listelenmemiş`);
    }
    for (const [goreli, beklenen] of kayitli) {
      const tam = path.join(dizin, goreli);
      if (!fs.existsSync(tam)) continue; // listede olup teslimde olmayan dosya bu doldurmayı ilgilendirmez
      const gercek = crypto.createHash(algo).update(fs.readFileSync(tam)).digest('hex');
      if (gercek !== beklenen) {
        throw new Error(`${dosyaAd} tutmuyor: ${goreli} (beklenen ${beklenen.slice(0, 12)}, gerçek ${gercek.slice(0, 12)})`);
      }
    }
  }
  return { kaynak: path.join(dizin, AD), eslik: path.join(dizin, M.ESLIK_AD_VARSAYILAN) };
}

function ana(argv, bag = {}) {
  const indirFn = bag.indir || indir;
  let al = (ad, vars) => { const i = argv.indexOf(ad); return i >= 0 ? argv[i + 1] : vars; };
  const teslim = al('--teslim', null);
  if (teslim) {
    if (['--kaynak', '--kaynak-url', '--eslik', '--eslik-url'].some((b) => argv.includes(b))) {
      throw new Error('--teslim ile --kaynak/--kaynak-url/--eslik/--eslik-url birlikte verilemez');
    }
    const t = teslimDogrula(teslim);
    const ilk = al;
    al = (ad, vars) => (ad === '--kaynak' ? t.kaynak : ad === '--eslik' ? t.eslik : ilk(ad, vars));
  }
  const hedef = al('--hedef', VARSAYILAN_HEDEF);
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-doldur-'));
  try {
    const url = al('--kaynak-url', null);
    const yerel = al('--kaynak', null);
    if (url && yerel) throw new Error('--kaynak ve --kaynak-url birlikte verilemez');
    const kaynak = url
      ? { yol: path.join(gecici, AD), etiket: url, url }
      : { yol: yerel || VARSAYILAN_KAYNAK, etiket: yerel || VARSAYILAN_KAYNAK, url: null };
    if (url) indirFn(url, kaynak.yol);

    const buf = fs.readFileSync(kaynak.yol);
    const sha12 = M.sha12Hesapla(buf);
    execFileSync(process.execPath, ['--check', kaynak.yol]); // parse edilemezse fırlatır
    const metin = buf.toString('latin1');
    const eksik = SIMGELER.filter((s) => !metin.includes(s));
    if (eksik.length) throw new Error(`kaynak sağlamlık simgesi eksik: ${eksik.join(', ')}`);

    // EŞLİK: kaynak kancalıysa zorunlu, kancasızsa yasak.
    const kancali = M.kancaVarMi(buf);
    const eslikVerildi = !!(al('--eslik', null) || al('--eslik-url', null));
    let eslik = null;
    if (kancali) {
      const ek = eslikKaynagi({ al, kaynak, indirFn, gecici });
      if (!ek) {
        throw new Error('kaynak KANCALI ama eşlik dosyası bulunamadı '
          + `(${M.ESLIK_AD_VARSAYILAN}) — --eslik <js> ya da --eslik-url <https> ver`);
      }
      const ad = M.ESLIK_AD_VARSAYILAN;
      const eb = fs.readFileSync(ek.yol);
      if (!eb.length) throw new Error(`eşlik dosyası boş: ${ek.etiket}`);
      try {
        execFileSync(process.execPath, ['--check', ek.yol], { stdio: 'pipe' });
      } catch {
        throw new Error(`eşlik dosyası geçerli JS değil: ${ek.etiket}`);
      }
      if (!metin.includes(ad)) throw new Error(`kancalı kaynak eşlik adını (${ad}) anmıyor`);
      eslik = { ad, yol: ek.yol, sha12: M.sha12Hesapla(eb), boyut: eb.length, etiket: ek.etiket };
    } else if (eslikVerildi) {
      throw new Error('kaynak kancasız — eşlik dosyası verilemez (kanca imzası yok)');
    }

    if (argv.includes('--srv21')) {
      const uzak = execFileSync('ssh', ['-p', '2222', '-o', 'ConnectTimeout=10', 'root@100.117.187.26',
        `sha256sum /var/www/interactive/preview/build/${AD}`]).toString().slice(0, 12);
      if (kancali) {
        // srv21 preview/build kancasızdır; kancalı kaynakla bayt-eşitlik beklenmez (yalnız bilgi).
        console.log(`bilgi: srv21 preview/build sha ${uzak} (kaynak kancalı ${sha12}; kıyas yalnız kancasızda zorunlu)`);
      } else if (uzak !== sha12) {
        throw new Error(`srv21 preview/build sha ${uzak} ≠ yerel ${sha12} — önce sync-engine.sh --push`);
      }
    }

    let onceki = null;
    try { onceki = JSON.parse(fs.readFileSync(path.join(hedef, 'kanonik.json'), 'utf8')); } catch { /* ilk */ }
    const tarih = fs.existsSync(RELEASE) && kaynak.yol === VARSAYILAN_KAYNAK
      ? fs.statSync(RELEASE).mtime : fs.statSync(kaynak.yol).mtime;
    const elle = al('--surum', null);
    const surum = surumSec({ elle, tarih, sha12, onceki });
    const govde = kanonikKur({
      sha12, boyut: buf.length, surum, surumKaynagi: elle ? 'elle' : 'derleme-tarihi',
      kaynak: kaynak.etiket, onceki, zaman: new Date().toISOString(),
      eslik: eslik ? [{ ad: eslik.ad, sha12: eslik.sha12, boyut: eslik.boyut }] : null,
    });
    fs.ensureDirSync(hedef);
    atomikKopya(kaynak.yol, path.join(hedef, AD));
    if (eslik) atomikKopya(eslik.yol, path.join(hedef, eslik.ad));
    const jsonGecici = path.join(hedef, `kanonik.json.tmp-${process.pid}`);
    fs.writeFileSync(jsonGecici, `${JSON.stringify(govde, null, 2)}\n`);
    fs.renameSync(jsonGecici, path.join(hedef, 'kanonik.json'));
    console.log(`kanonik motor: ${sha12} sürüm ${surum} (${buf.length} B)`
      + `${eslik ? ` KANCALI + eşlik ${eslik.ad} ${eslik.sha12} (${eslik.boyut} B)` : ' kancasız'} → ${hedef}`);
    return govde;
  } finally {
    fs.removeSync(gecici);
  }
}

if (require.main === module) {
  try { ana(process.argv.slice(2)); } catch (e) { console.error(`HATA: ${e.message}`); process.exit(1); }
}

module.exports = { surumUret, surumSec, kanonikKur, teslimDogrula, SIMGELER, ana };
