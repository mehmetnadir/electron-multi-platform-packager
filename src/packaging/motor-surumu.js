'use strict';

/**
 * MOTOR SÜRÜM DAMGASI — paketlenen ağaçtaki `43e23fce2b7009474555a77.js`
 * (Impark etkinlik motoru) kopyalarının kanonikle kıyası.
 *
 * NEDEN (plan: `.claude/docs/tek-kabuk-ve-guncelleme-plani-2026-09-24.md` §Faz 3,
 * `player-guncelle` SKILL.md §1c): motor iki koldan gider — yayınevi sunucuları
 * (player-guncelle skill'in işi) ve BİZİM ürettiğimiz çevrimdışı paketler (bu
 * modülün işi). 2026-09-24 ölçümü: paketleyici bugün motora HİÇ dokunmuyor —
 * pakete giren motor = yayıncı kaynak exe'sindeki motor, ne kadar eski olursa
 * olsun. Bu modül önce "hangisi güncel" sorusuna dürüst bir cevap üretir
 * (KANONİK bilinmiyorsa `bilinmiyor` — asla sahte yeşil).
 *
 * KANONİK KAYNAK: srv21 `preview/build/<bundle>` bu Mac'ten erişilemeyebilir,
 * o yüzden kanonik burada YEREL bir önbellek dosyasından okunur:
 * `~/.empp-agent/motor/kanonik.json` → `{ sha12, boyut, mtime, not }`. Bu dosyayı
 * bu modül YAZMAZ (player-guncelle dağıtım akışının bir parçası, ayrı iş) —
 * yalnız OKUR; yoksa/bozuksa kıyas yapılmaz, `durum: 'bilinmiyor'`.
 *
 * SAF/I-O AYRIMI: `motorDamgasi` ve `kanonikOku` diskle konuşur (I/O). `rozet`
 * ve `paketJsonDamgasi` SAF fonksiyonlardır — girdi nesnesini MUTASYONA UĞRATMAZ.
 *
 * YAZAN TEK FONKSİYON: `motorDegistir` (Faz 3b, dosyanın sonunda) — eski kopyayı
 * kanonikle değiştirir + `paket.json.motorSurumu` yazar. Diğerleri salt okur.
 * `packagingService.js`'e bağlantı yama olarak: `scratchpad/faz3/packagingService-motor.patch`.
 *
 * KANCA + EŞLİK (2026-10-21, k-kanalı 2b111): sayfa-katman kancası 43e23'ün SONUNA eklenir
 * (kancalı 43e23) ve katman motorunu (`2b111a3aee86ed32e95ac48.js`) AYNI klasörden yükler.
 * İki sonuç:
 *   1. Kancalı kopya haritada olmadığı için eskiden "eski" sayılıp kancasız kanonikle
 *      değiştiriliyordu — katman sessizce kapanıyor, damga `guncel` diyordu. Artık kanonik
 *      kancasızsa kancalı kopyaya DOKUNULMAZ (`bilinmiyor`, neden `kancali`).
 *   2. Kanonik kancalıysa `kanonik.json` bir EŞLİK listesi taşır (`eslik: [{ad, sha12, boyut}]`,
 *      dosyalar kanonik klasöründe). `motorDegistir` eşliği okuyucu köküne (ANA kopya) yazar;
 *      kitap-içi `htmletk/…/etk/` kopyalarına YAZMAZ (kanca üst pencerede çalışır). Eşlik
 *      eksik/bozuksa kanonik YOK sayılır (`kanonikYukle` null) — eşliksiz kancalı motor,
 *      katmanı sessizce kapatan durumun kendisidir.
 */

const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs-extra');

/** Motor dosyasının ADI — hiçbir koşulda değişmez (index.html referansı buna bağlı). */
const MOTOR_DOSYA_ADI = '43e23fce2b7009474555a77.js';

/**
 * Kanca imzası: kancalı 43e23, kendi eşlik dosyasının adını içerir (kanca onu yükler) ve kanca
 * nesnesini adlandırır. Kaynak: `~/etk-calisma/sayfa-katman/arac/uretim-adlar.json`
 * (`motorDosya`, `kancaNesne`; 21.10). Kancasız kanonikte ikisi de 0 kez geçer (ölçüldü).
 */
const ESLIK_AD_VARSAYILAN = '2b111a3aee86ed32e95ac48.js';
const KANCA_IMZALARI = [ESLIK_AD_VARSAYILAN, '__q8h'];

/** Motor taraması sırasında ASLA inilmeyen dizinler (performans + yanlış-pozitif önleme). */
const TARAMA_ATLA = new Set(['node_modules', '.git', '_graveyard']);

/**
 * Kanonik önbellek dosyasının varsayılan yolu. MAKİNE-YEREL (review #15): srv21 ile bu Mac'te
 * farklı dosya okunursa aynı paket iki makinede farklı rozet alır — üretim hattında
 * `EMPP_MOTOR_KANONIK` ile tek bir paylaşılan yola sabitlenmeli.
 */
const KANONIK_YOLU_VARSAYILAN = process.env.EMPP_MOTOR_KANONIK
  || path.join(os.homedir(), '.empp-agent', 'motor', 'kanonik.json');

/** Kapı: varsayılan AÇIK. Kapatmak için EMPP_MOTOR_SURUMU=0 (Şef entegrasyonu içindir;
 *  bu modül tek başına çağrılmadığı için üretimde henüz bir etkisi yoktur — PLAN). */
function acikMi(env = process.env) {
  return (env && env.EMPP_MOTOR_SURUMU) !== '0';
}

/**
 * `rootPath` içinde (kök dahil + her alt-kitapta) `MOTOR_DOSYA_ADI` adlı dosyaları
 * bulur. Kök-göreli, POSIX ayraçlı ('/') yol döner, sıralı.
 * @param {string} rootPath
 * @param {{maxDepth?: number}} [opts]
 * @returns {Promise<string[]>}
 */
async function motorDosyalariniBul(rootPath, opts = {}) {
  const maxDepth = opts.maxDepth != null ? opts.maxDepth : 8;
  const bulunanlar = [];

  async function walk(absDir, relDir, depth) {
    let girisler;
    try {
      girisler = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      return; // okunamayan dizin — sessizce atla (ölçüm durmasın)
    }
    for (const g of girisler) {
      const childRel = relDir ? `${relDir}/${g.name}` : g.name;
      if (g.isDirectory()) {
        if (TARAMA_ATLA.has(g.name)) continue;
        if (depth < maxDepth) await walk(path.join(absDir, g.name), childRel, depth + 1);
      } else if (g.isFile() && g.name === MOTOR_DOSYA_ADI) {
        bulunanlar.push(childRel);
      }
    }
  }

  await walk(rootPath, '', 0);
  bulunanlar.sort();
  return bulunanlar;
}

/** Tek dosyanın sha256 ilk-12 + boyut + mtime damgası. I/O — fırlatabilir. */
async function dosyaDamgasiHesapla(tamYol) {
  const [icerik, st] = await Promise.all([fs.readFile(tamYol), fs.stat(tamYol)]);
  return {
    sha12: crypto.createHash('sha256').update(icerik).digest('hex').slice(0, 12),
    boyut: st.size,
    mtime: st.mtime.toISOString(),
  };
}

/** İçeriğin sha256 ilk-12'si. SAF. */
function sha12Hesapla(icerik) {
  return crypto.createHash('sha256').update(icerik).digest('hex').slice(0, 12);
}

/**
 * İçerikte kanca imzası var mı (kancalı 43e23)? SAF.
 * @param {Buffer|string} icerik
 * @param {string[]} [ekAdlar] kanonik eşlik dosya adları (imza listesine eklenir)
 */
function kancaVarMi(icerik, ekAdlar = []) {
  const metin = Buffer.isBuffer(icerik) ? icerik.toString('latin1') : String(icerik);
  return [...KANCA_IMZALARI, ...ekAdlar].some((imza) => metin.includes(imza));
}

/** Dosya kancalı mı? Okunamazsa false (sha12 ölçümü zaten aynı dosyada ayrıca düşer). I/O. */
async function dosyaKancaliMi(tamYol, ekAdlar = []) {
  try {
    return kancaVarMi(await fs.readFile(tamYol), ekAdlar);
  } catch {
    return false;
  }
}

/** Eşlik dosya adı güvenli mi: düz dosya adı (yol ayracı yok), `.js`, motorla/json ile çakışmaz. SAF. */
function eslikAdGecerli(ad) {
  return typeof ad === 'string' && ad === path.basename(ad) && /^[A-Za-z0-9_.-]+\.js$/.test(ad)
    && ad !== MOTOR_DOSYA_ADI;
}

/**
 * Kanonik önbelleği okur. Yoksa/bozuksa/şekli geçersizse `null` — ŞÜPHEDE DAİMA
 * `null` (sahte "kanonikle aynı" üretmemek için).
 * @param {string} [yol]
 * @returns {Promise<{sha12:string, boyut?:number, mtime?:string, not?:string}|null>}
 */
async function kanonikOku(yol = KANONIK_YOLU_VARSAYILAN) {
  try {
    const ham = await fs.readFile(yol, 'utf8');
    const j = JSON.parse(ham);
    if (j && typeof j === 'object' && typeof j.sha12 === 'string' && j.sha12.length === 12) {
      return j;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Bir tek dosya damgasını kanonikle kıyaslayıp `durum` ekler. SAF.
 * @param {{sha12:string}} damga
 * @param {{sha12:string}|null} kanonik
 * 'farkli' (review #15): sha farkı YÖN bildirmez — paketteki motor kanonikten YENİ de olabilir
 * (kanonik önbellek bayatsa). 'eski' demek yanlış bir kesinlik olurdu.
 * @returns {'ayni'|'farkli'|'bilinmiyor'}
 */
function durumHesapla(damga, kanonik) {
  if (!kanonik || typeof kanonik.sha12 !== 'string') return 'bilinmiyor';
  return damga.sha12 === kanonik.sha12 ? 'ayni' : 'farkli';
}

/**
 * Paketlenen ağaçtaki TÜM motor kopyalarının damgasını çıkarır (kök + her
 * alt-kitap). Her girdi kanonikle kıyaslanmış hâlde döner.
 *
 * @param {string} kokDizin  Paket kökü (örn. açılmış build.zip)
 * @param {{kanonikYolu?: string, kanonik?: object|null, maxDepth?: number}} [opts]
 *   `opts.kanonik` verilirse disk okunmaz (test/enjeksiyon için) — `undefined`
 *   verilirse `kanonikOku(opts.kanonikYolu)` çağrılır.
 * @returns {Promise<Array<{dosya:string, sha12:string, boyut:number, mtime:string,
 *            kanonikSha12:string|null, durum:'ayni'|'farkli'|'bilinmiyor'}>>}
 */
async function motorDamgasi(kokDizin, opts = {}) {
  const kanonik = opts.kanonik !== undefined ? opts.kanonik : await kanonikOku(opts.kanonikYolu);
  const bulunanlar = await motorDosyalariniBul(kokDizin, opts);

  const sonuc = [];
  for (const rel of bulunanlar) {
    let d;
    try {
      d = await dosyaDamgasiHesapla(path.join(kokDizin, rel));
    } catch {
      continue; // okunamayan dosya ölçümü durdurmaz, listeye girmez
    }
    sonuc.push({
      dosya: rel,
      sha12: d.sha12,
      boyut: d.boyut,
      mtime: d.mtime,
      kanonikSha12: (kanonik && typeof kanonik.sha12 === 'string') ? kanonik.sha12 : null,
      durum: durumHesapla(d, kanonik),
    });
  }
  return sonuc;
}

/**
 * `paket.json` gövdesine `motorSurumu` alanını SAF şekilde ekler — girdi nesnesi
 * MUTASYONA UĞRAMAZ, yeni bir nesne döner.
 *
 * @param {object} paketJson  Mevcut paket.json gövdesi (bkz. `paket-manifesti.js`)
 * @param {Array|object} damga  `motorDamgasi()` çıktısı (liste) ya da tek bir kayıt
 * @returns {object} yeni nesne — `{...paketJson, motorSurumu: damga}`
 */
function paketJsonDamgasi(paketJson, damga) {
  const taban = (paketJson && typeof paketJson === 'object') ? paketJson : {};
  return { ...taban, motorSurumu: damga };
}

/**
 * Operatör için tek satır Türkçe durum metni. SAF.
 * Tek bir damga kaydı ya da `motorDamgasi()` listesi (0 veya N eleman) kabul eder.
 *
 * @param {{sha12:string, durum:string, kanonikSha12?:string|null}|Array} damga
 * @returns {string}
 */
function rozet(damga) {
  if (Array.isArray(damga)) {
    if (damga.length === 0) return 'motor: bulunamadı';
    return damga.map((d) => rozetSatiri(d)).join('; ');
  }
  return rozetSatiri(damga);
}

/** `rozet()`'in tek-kayıt iç işi. */
function rozetSatiri(d) {
  if (!d || typeof d.sha12 !== 'string') return 'motor: ölçülemedi';
  if (d.durum === 'ayni') return `motor: ${d.sha12} (kanonikle AYNI)`;
  if (d.durum === 'farkli') return `motor: ${d.sha12} (FARKLI: kanonik ${d.kanonikSha12})`;
  return `motor: ${d.sha12} (bilinmiyor)`;
}

// ---------------------------------------------------------------------------
// FAZ 3b — "ESKİYSE DEĞİŞTİR" (2026-09-24, Nadir: "bizim derlediğimiz motor kanoniktir")
//
// SÜRÜM NEREDEN GELİR (ölçüm 2026-09-24): motor dosyasının İÇİNDE sürüm dizgesi YOK —
// ne yayıncı kopyasında (210542 B, sha ba539fb50c60) ne bizim derlememizde (548196 B,
// sha 03e8af70a0f3). Dosyaya damga gömmek sha'yı kanonikten ayırırdı. Bu yüzden
// sürüm, kanonik önbelleğin `surumler` haritasından okunur: `{sha12: surum}` —
// bizim derlediğimiz her motorun sha'sı ve sürümü. Haritada OLMAYAN sha = bizim
// hattımızdan geçmemiş yabancı/eski soy (yayıncı exe'sinden gelen kopya) →
// "eski" sayılır. Rationale: kanonik = bizim derleme (player-guncelle §1c); yabancı
// soyun kanonikten YENİ olduğunu gösteren hiçbir damga yoktur ve Nadir'in tanımı
// "hangisi güncelse" değil "bizimki" dir.
// Haritada olan ve kanonikten YÜKSEK sürümlü kopya (kanonik önbellek bayat) DEĞİŞMEZ.
// ---------------------------------------------------------------------------

/** 'a.b.c[.d]' → sayı dizisi; geçersizse null. */
function surumParcala(s) {
  if (typeof s !== 'string' || !/^\d+(\.\d+)*$/.test(s.trim())) return null;
  return s.trim().split('.').map((x) => Number(x));
}

/** Semver benzeri kıyas: a<b → -1, eşit → 0, a>b → 1; geçersiz girdi → null. SAF. */
function surumKiyasla(a, b) {
  const x = surumParcala(a);
  const y = surumParcala(b);
  if (!x || !y) return null;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i += 1) {
    const p = x[i] || 0;
    const q = y[i] || 0;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

/** Bir kopyanın sürümü: kanonik `surumler` haritasından (sha12 → surum). Yoksa null. */
function kopyaSurumu(sha12, kanonik) {
  const harita = kanonik && kanonik.surumler && typeof kanonik.surumler === 'object'
    ? kanonik.surumler : {};
  if (kanonik && sha12 === kanonik.sha12) return kanonik.surum || null;
  return typeof harita[sha12] === 'string' ? harita[sha12] : null;
}

/**
 * Tek kopya için değiştirme kararı. SAF.
 * @param {string} sha12 kopyanın sha12'si
 * @param {object|null} kanonik `kanonikYukle` çıktısı (`kancali` alanı: kanonik kancalı mı)
 * @param {{kancali?: boolean}} [ctx] kopyanın içeriğinden ölçülen bilgi (SAF kalsın diye dışarıdan)
 * @returns {{karar:'ayni'|'eski'|'yeni'|'bilinmiyor', kopyaSurumu:string|null, neden?:'kancali'}}
 *   'eski' → değiştirilir; diğerleri dokunulmaz.
 *   EMNİYET (21.10): kopya KANCALI, kanonik KANCASIZ ise 'eski' demek katmanı sessizce kapatır
 *   (yayıncı kancalı 43e23'ü haritada olmadığı için "yabancı soy" görünürdü) → 'bilinmiyor',
 *   `neden: 'kancali'`; dosyaya dokunulmaz, kapı düşer, operatör görür.
 */
function degistirmeKarari(sha12, kanonik, ctx = {}) {
  const aday = adayKarar(sha12, kanonik);
  if (aday.karar === 'eski' && ctx && ctx.kancali === true && !(kanonik && kanonik.kancali)) {
    return { karar: 'bilinmiyor', kopyaSurumu: aday.kopyaSurumu, neden: 'kancali' };
  }
  return aday;
}

/** `degistirmeKarari`nın sha/sürüm kıyası (kanca emniyetinden ÖNCE). SAF. */
function adayKarar(sha12, kanonik) {
  if (!kanonik || typeof kanonik.sha12 !== 'string' || !surumParcala(kanonik.surum)) {
    return { karar: 'bilinmiyor', kopyaSurumu: null };
  }
  if (sha12 === kanonik.sha12) return { karar: 'ayni', kopyaSurumu: kanonik.surum };
  const ks = kopyaSurumu(sha12, kanonik);
  if (ks === null) return { karar: 'eski', kopyaSurumu: null }; // bizim soyda değil
  const k = surumKiyasla(ks, kanonik.surum);
  if (k === null) return { karar: 'bilinmiyor', kopyaSurumu: ks };
  return { karar: k < 0 ? 'eski' : 'yeni', kopyaSurumu: ks };
}

/**
 * Kanonik önbelleği DOĞRULAYARAK yükler: kanonik.json + yanındaki motor dosyası,
 * dosyanın sha12'si json'daki ile eşleşmeli. Herhangi bir şüphede null (sahte yeşil yok).
 *
 * EŞLİK (21.10): json'da `eslik: [{ad, sha12, boyut?}]` varsa her dosya kanonik klasöründe
 * bulunmalı, sha12 (ve verilmişse boyut) tutmalı, ad düz dosya adı olmalı; biri tutmazsa null.
 * Kanonik motor KANCALIysa (imza) en az bir eşlik şart — eşliksiz kancalı kanonik null.
 * @param {string} [kanonikYol] kanonik.json yolu (varsayılan KANONIK_YOLU_VARSAYILAN)
 * @returns {Promise<{sha12:string, surum:string, dosya:string, surumler?:object,
 *   kancali:boolean, eslikDosyalar:Array<{ad:string, sha12:string, boyut:number, dosya:string}>}|null>}
 */
async function kanonikYukle(kanonikYol = KANONIK_YOLU_VARSAYILAN) {
  return kanonikDogrulaEsz(kanonikYol);
}

/**
 * `kanonikYukle`nin SENKRON çekirdeği — doğrulama kuralı TEK yerde (21.10): `kanonikYukle` (async) ve
 * `kanonikOzetEsz` (nabız, ProBook, G yayın aracı) bunu çağırır; `arsiv-esle.sh` `MOTOR_JS` bağımlılıksız
 * eşidir (testle çivili). Şüphede null.
 */
function kanonikDogrulaEsz(kanonikYol) {
  let k;
  try {
    k = JSON.parse(fs.readFileSync(kanonikYol, 'utf8'));
  } catch {
    return null;
  }
  if (!k || typeof k !== 'object' || typeof k.sha12 !== 'string' || k.sha12.length !== 12) return null;
  if (!surumParcala(k.surum)) return null;
  const dizin = path.dirname(kanonikYol);
  const dosya = path.join(dizin, MOTOR_DOSYA_ADI);
  let icerik;
  try {
    icerik = fs.readFileSync(dosya);
  } catch {
    return null;
  }
  if (icerik.length <= 0 || sha12Hesapla(icerik) !== k.sha12) return null;

  const eslikDosyalar = [];
  if (k.eslik !== undefined) {
    if (!Array.isArray(k.eslik)) return null;
    for (const e of k.eslik) {
      if (!e || !eslikAdGecerli(e.ad) || typeof e.sha12 !== 'string' || e.sha12.length !== 12) return null;
      if (eslikDosyalar.some((x) => x.ad === e.ad)) return null;
      const yol = path.join(dizin, e.ad);
      let b;
      try {
        b = fs.readFileSync(yol);
      } catch {
        return null;
      }
      if (b.length <= 0 || sha12Hesapla(b) !== e.sha12) return null;
      if (e.boyut !== undefined && e.boyut !== b.length) return null;
      eslikDosyalar.push({ ad: e.ad, sha12: e.sha12, boyut: b.length, dosya: yol });
    }
  }
  const kancali = kancaVarMi(icerik, eslikDosyalar.map((e) => e.ad));
  if (kancali && eslikDosyalar.length === 0) return null; // eşliksiz kancalı kanonik = sessiz kapanma
  return { ...k, dosya, kancali, eslikDosyalar };
}

/**
 * "ANA" kopya mı (Nadir 26.09, sözleşme O4): tek kitapta kök, SET'te doğrudan `bookN/` altı
 * (kök kopya da sayılır). `bookN/…/htmletk/…/etk/` gibi iç kopyalar ANA DEĞİL. SAF.
 * @param {string} rel kök-göreli POSIX yol
 */
function anaKopyaMi(rel) {
  const p = String(rel || '').split('/');
  return p[p.length - 1] === MOTOR_DOSYA_ADI && p.length <= 2;
}

/** ANA kopyaların son sha12'si: hepsi aynıysa o değer, yoksa/karışıksa null. SAF. */
function anaSha12(kopyalar) {
  const set = new Set((kopyalar || []).filter((k) => anaKopyaMi(k.dosya)).map((k) => k.sonraSha12));
  return set.size === 1 ? [...set][0] : null;
}

/**
 * `kanonikYukle`'nin SENKRON eşi (2026-09-26, iki Pardus şeridi): ProBook nabzı ve Mac şerit
 * denetçisi olay döngüsünde bunu okur. Ölçüt `kanonikDogrulaEsz` ile AYNI (21.10): json sha12 +
 * geçerli `surum` + motor dosyasının sha12'si + EŞLİK dosyalarının sha12/boyutu + kancalıysa eşlik
 * şartı. Şüphede null. `tools/probook/arsiv-esle.sh` içindeki `MOTOR_JS` bu fonksiyonun bağımlılıksız
 * eşidir (ProBook'taki eski depo sürümünde de koşsun diye); eşlik testle çivili.
 * @param {string} [kanonikYol]
 * @returns {{sha12:string, surum:string, eslik?:string[], imza?:string}|null}
 *   `sha12`/`surum`: eski tüketiciler yalnız bunu okur. Kanonik eşlikliyse `eslik` (eşlik dosyalarının
 *   sha12'leri) ve `imza` (`sha12+eslikSha12,…`) eklenir; eşleyici ProBook ile `imza ?? sha12` kıyaslar.
 */
function kanonikOzetEsz(kanonikYol = KANONIK_YOLU_VARSAYILAN) {
  try {
    const k = kanonikDogrulaEsz(kanonikYol);
    if (!k) return null;
    const sonuc = { sha12: k.sha12, surum: k.surum };
    if (k.eslikDosyalar.length) {
      sonuc.eslik = k.eslikDosyalar.map((e) => e.sha12);
      sonuc.imza = `${k.sha12}+${sonuc.eslik.join(',')}`;
    }
    return sonuc;
  } catch {
    return null;
  }
}

/**
 * Paketleyicinin log'una basılan TEK makine-okur satır — Pardus derleme betikleri bunu
 * `tools/pardus/motor-kanonik.js son` ile okuyup ajan log'una aktarır. SAF.
 * `null` damga = kapı kapalı (`EMPP_MOTOR_SURUMU=0`).
 */
function damgaSatiri(damga) {
  const d = damga && typeof damga === 'object' ? damga : { durum: 'kapali' };
  const a = [
    `durum=${d.durum || 'olculmedi'}`, `sha12=${d.sha12 || '-'}`, `kanonik=${d.kanonikSha12 || 'YOK'}`,
  ];
  if (d.kanonikSurum) a.push(`surum=${d.kanonikSurum}`);
  if (Number.isFinite(d.degisen)) a.push(`degisen=${d.degisen}`);
  // Eşlik (21.10): yazılan (eklenen+değişen) sayı; kanonik eşliksizse alan hiç basılmaz.
  if (d.eslik && Number.isFinite(d.eslik.eklenen)) a.push(`eslik=${d.eslik.eklenen + d.eslik.degisen}`);
  if (Number.isFinite(d.kancaliKorunan) && d.kancaliKorunan > 0) a.push(`kancali-korunan=${d.kancaliKorunan}`);
  return `EMPP_MOTOR ${a.join(' ')}`;
}

/** Metindeki SON `EMPP_MOTOR ...` satırını `{durum, sha12, kanonik, ...}`e çevirir; yoksa null. */
function damgaSatiriAyristir(metin) {
  const satirlar = String(metin || '').split(/\r?\n/).filter((l) => /(^|\s)EMPP_MOTOR\s/.test(l));
  if (!satirlar.length) return null;
  const govde = satirlar[satirlar.length - 1].replace(/^.*?EMPP_MOTOR\s+/, '');
  const o = {};
  for (const parca of govde.trim().split(/\s+/)) {
    const i = parca.indexOf('=');
    if (i > 0) o[parca.slice(0, i)] = parca.slice(i + 1);
  }
  return o.durum ? o : null;
}

/**
 * `paket.json`'a `motorSurumu` alanını birleştirir (diğer alanlar korunur). Dosya yoksa
 * yalnız `{motorSurumu}` ile oluşturur. I/O.
 */
async function paketJsonaDamgaYaz(kokDizin, damga) {
  const hedef = path.join(kokDizin, 'paket.json');
  let govde = {};
  try { govde = JSON.parse(await fs.readFile(hedef, 'utf8')); } catch { govde = {}; }
  const yeni = paketJsonDamgasi(govde, damga);
  // Atomik: geçici ad + rename (kesilen yazım yarım paket.json bırakmaz; eşzamanlı okuyucu ya eskiyi ya yeniyi görür).
  const gecici = `${hedef}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(gecici, `${JSON.stringify(yeni, null, 2)}\n`, 'utf8');
    await fs.rename(gecici, hedef);
  } catch (e) {
    await fs.remove(gecici).catch(() => {});
    throw e;
  }
  return yeni;
}

/**
 * PAKETTEKİ HER MOTOR KOPYASINI (kök + alt kitaplar + kitap-içi gömülü `htmletk/.../etk/`)
 * kanonikle kıyaslar; ESKİ olanı kanonikle değiştirir. Eski dosya SİLİNMEZ — paket
 * ağacının DIŞINA (`<kokDizin'in üstü>/.empp-eski/<kök adı>/<göreli yol>`) taşınır;
 * ağacın içine koymak onu pakete (ve manifest parmak izine) sokardı.
 * Kanonik yok/doğrulanamıyorsa HİÇBİR ŞEY değişmez, damga `durum: 'bilinmiyor'`.
 *
 * @param {string} kokDizin paket kökü
 * @param {string} [kanonikYol] kanonik.json yolu
 * @param {{kanonik?:object|null, yedekKok?:string, paketJsonYaz?:boolean, log?:Function}} [opts]
 *   `opts.kanonik` verilirse (test) `{sha12, surum, dosya, surumler}` doğrudan kullanılır.
 * @returns {Promise<object>} damga (paket.json.motorSurumu ile aynı nesne)
 */
async function motorDegistir(kokDizin, kanonikYol = KANONIK_YOLU_VARSAYILAN, opts = {}) {
  const log = opts.log || (() => {});
  const kanonik = opts.kanonik !== undefined ? opts.kanonik : await kanonikYukle(kanonikYol);
  const yedekKok = opts.yedekKok
    || path.join(path.dirname(path.resolve(kokDizin)), '.empp-eski', path.basename(kokDizin));
  const bulunanlar = await motorDosyalariniBul(kokDizin, opts);
  const eslikAdlari = eslikAdlariOku(kanonik);
  const kopyalar = [];

  for (const rel of bulunanlar) {
    const tam = path.join(kokDizin, rel);
    let once;
    try { once = await dosyaDamgasiHesapla(tam); } catch { continue; }
    const ctx = await kopyaBaglami(tam, once.sha12, kanonik, eslikAdlari);
    const { karar, kopyaSurumu: ks, neden } = degistirmeKarari(once.sha12, kanonik, ctx);
    const kayit = { dosya: rel, onceSha12: once.sha12, onceSurum: ks, karar, sonraSha12: once.sha12 };
    if (neden) {
      kayit.neden = neden;
      log(`   motor ${rel}: ${once.sha12} KANCALI, kanonik kancasız — DOKUNULMADI (${neden})`);
    }
    if (karar === 'eski') {
      const yedek = path.join(yedekKok, rel);
      await fs.ensureDir(path.dirname(yedek));
      await fs.move(tam, yedek, { overwrite: true });
      await fs.copy(kanonik.dosya, tam);
      const sonra = await dosyaDamgasiHesapla(tam);
      if (sonra.sha12 !== kanonik.sha12) {
        // geri okuma tutmadı — eskiyi geri koy, kaydı hata olarak işaretle
        await fs.move(yedek, tam, { overwrite: true });
        kayit.karar = 'hata';
      } else {
        kayit.karar = 'degisti';
        kayit.sonraSha12 = sonra.sha12;
        kayit.yedek = yedek;
      }
      log(`   motor ${rel}: ${once.sha12} → ${kayit.sonraSha12} (${kayit.karar})`);
    }
    kopyalar.push(kayit);
  }

  // EŞLİK: okuyucu köküne (ANA kopya) kanonik eşlik dosyaları — yalnız kanonikle aynı olan
  // (ya da az önce kanonikle değişen) kopyanın yanına; etk/ iç kopyalarına yazılmaz.
  const eslik = await eslikUygula(kokDizin, kopyalar, kanonik, yedekKok, log);

  let durum;
  if (!kanonik) durum = 'bilinmiyor';
  else if (kopyalar.length === 0) durum = 'motor-yok';
  else if (kopyalar.some((k) => k.karar === 'hata' || k.karar === 'bilinmiyor') || eslik.hata > 0) {
    durum = 'karisik';
  } else durum = kopyalar.every((k) => k.sonraSha12 === kanonik.sha12 || k.karar === 'yeni')
    ? 'guncel' : 'karisik';

  const damga = {
    durum,
    // `sha12` (2026-09-26, E3/T6): kitapların ANA klasöründeki kopyaların SON hâli — hepsi aynıysa
    // o değer, karışık ya da yoksa null. Kanonik bilinmiyorsa da dolar (değişmemiş eski motorun
    // izi); `paket.json.motorSurumu.sha12` kabulde kanonikle kıyaslanır.
    sha12: anaSha12(kopyalar),
    kanonikSha12: kanonik ? kanonik.sha12 : null,
    kanonikSurum: kanonik ? kanonik.surum : null,
    degisen: kopyalar.filter((k) => k.karar === 'degisti').length,
    // Kancalı olduğu için DOKUNULMAYAN kopya sayısı (kanonik kancasızken); >0 ise durum 'karisik'.
    kancaliKorunan: kopyalar.filter((k) => k.neden === 'kancali').length,
    kopyalar,
    zaman: new Date().toISOString(),
  };
  if (eslik.beklenen) damga.eslik = eslik;
  if (opts.paketJsonYaz !== false) await paketJsonaDamgaYaz(kokDizin, damga);
  return damga;
}

/** Kanonik eşlik dosya adları (yoksa []). SAF. */
function eslikAdlariOku(kanonik) {
  return kanonik && Array.isArray(kanonik.eslikDosyalar) ? kanonik.eslikDosyalar.map((e) => e.ad) : [];
}

/**
 * Bir kopyanın içeriğinden ölçülen karar bağlamı. Kanca yalnız kopya kanonikten FARKLIYSA ve kanonik
 * KANCASIZSA sorulur (aksi halde sonuç kararı etkilemez; 800 KB'ı boşuna okumayız). I/O.
 */
async function kopyaBaglami(tam, sha12, kanonik, eslikAdlari) {
  if (!kanonik || sha12 === kanonik.sha12 || kanonik.kancali) return {};
  return { kancali: await dosyaKancaliMi(tam, eslikAdlari) };
}

/**
 * Tek eşlik dosyasını okuyucu köküne yazar: önce yanına geçici (geri okuma sha12), sonra varsa eski
 * dosya AĞAÇ DIŞINA taşınır (silme yok), geçici asıl adına yeniden adlanır. Hata → eski geri konur.
 * @returns {Promise<{dosya:string, ad:string, karar:'ayni'|'eklendi'|'degisti'|'hata', sha12:string,
 *   onceSha12?:string, yedek?:string, hata?:string}>}
 */
async function tekEslikYaz(kokDizin, rel, e, yedekKok) {
  const hedef = path.join(kokDizin, rel);
  const kayit = { dosya: rel, ad: e.ad, karar: 'ayni', sha12: e.sha12 };
  let mevcut = null;
  try { mevcut = (await dosyaDamgasiHesapla(hedef)).sha12; } catch { mevcut = null; }
  if (mevcut === e.sha12) return kayit;
  const gecici = `${hedef}.empp-gecici`;
  const yedek = path.join(yedekKok, rel);
  let tasindi = false;
  try {
    await fs.copy(e.dosya, gecici, { overwrite: true });
    if ((await dosyaDamgasiHesapla(gecici)).sha12 !== e.sha12) throw new Error('eşlik geri okuma tutmadı');
    if (mevcut !== null) {
      await fs.ensureDir(path.dirname(yedek));
      await fs.move(hedef, yedek, { overwrite: true });
      tasindi = true;
      kayit.onceSha12 = mevcut;
      kayit.yedek = yedek;
    }
    await fs.move(gecici, hedef);
    kayit.karar = mevcut === null ? 'eklendi' : 'degisti';
  } catch (err) {
    kayit.karar = 'hata';
    kayit.hata = err.message;
    if (tasindi) {
      try { await fs.move(yedek, hedef, { overwrite: true }); delete kayit.yedek; } catch { /* yedek yerinde kalır */ }
    }
    try {
      if (await fs.pathExists(gecici)) {
        await fs.ensureDir(path.dirname(yedek));
        await fs.move(gecici, `${yedek}.hatali`, { overwrite: true });
      }
    } catch { /* geçici dosya kalırsa kapı eksik eşlik olarak yakalar */ }
  }
  return kayit;
}

/**
 * Kanonik eşlik dosyalarını ANA kopyaların yanına yazar. SIRA: `motorDegistir` döngüsünden SONRA.
 * @returns {Promise<{beklenen:boolean, adlar:string[], eklenen:number, degisen:number, ayni:number,
 *   hata:number, kayitlar:Array<object>}>}
 */
async function eslikUygula(kokDizin, kopyalar, kanonik, yedekKok, log) {
  const liste = kanonik && Array.isArray(kanonik.eslikDosyalar) ? kanonik.eslikDosyalar : [];
  const ozet = { beklenen: liste.length > 0, adlar: liste.map((e) => e.ad),
    eklenen: 0, degisen: 0, ayni: 0, hata: 0, kayitlar: [] };
  if (!ozet.beklenen) return ozet;
  const sayac = { eklendi: 'eklenen', degisti: 'degisen', ayni: 'ayni', hata: 'hata' };
  for (const k of kopyalar) {
    if (!anaKopyaMi(k.dosya) || k.sonraSha12 !== kanonik.sha12) continue;
    const dizin = path.posix.dirname(k.dosya);
    for (const e of liste) {
      const rel = dizin === '.' ? e.ad : `${dizin}/${e.ad}`;
      const kayit = await tekEslikYaz(kokDizin, rel, e, yedekKok);
      ozet[sayac[kayit.karar]] += 1;
      ozet.kayitlar.push(kayit);
      if (kayit.karar !== 'ayni') log(`   eşlik ${rel}: ${kayit.karar}${kayit.hata ? ` (${kayit.hata})` : ''}`);
    }
  }
  return ozet;
}

/**
 * Kapı için eşlik denetimi (YAZMAZ): kanonikle AYNI olan her ANA kopyanın yanında kanonik eşlik
 * dosyaları aynı sha12 ile var mı? `yeni` (kanonikten yüksek sürüm) kopya kendi soyunu taşır, istenmez.
 */
async function eslikDenetle(kokDizin, kopyalar, kanonik) {
  const liste = kanonik && Array.isArray(kanonik.eslikDosyalar) ? kanonik.eslikDosyalar : [];
  const eksik = [];
  if (!liste.length) return { beklenen: false, eksik };
  for (const k of kopyalar) {
    if (!anaKopyaMi(k.dosya) || k.karar !== 'ayni') continue;
    const dizin = path.posix.dirname(k.dosya);
    for (const e of liste) {
      const rel = dizin === '.' ? e.ad : `${dizin}/${e.ad}`;
      let sha = null;
      try { sha = (await dosyaDamgasiHesapla(path.join(kokDizin, rel))).sha12; } catch { sha = null; }
      if (sha !== e.sha12) eksik.push({ dosya: rel, durum: sha === null ? 'yok' : 'farkli' });
    }
  }
  return { beklenen: true, eksik };
}

/**
 * KAPI (üretim sonrası, dosyadan): paketteki her motor kopyası kanonikle AYNI ya da
 * haritada kanonikten YENİ mi? `damga.durum` yerine GERÇEK dosyalar ölçülür.
 * @returns {Promise<{gecti:boolean|null, kopyalar:Array, sebep:string}>}
 *   gecti=null → kanonik bilinmiyor (yeşil sayılmaz).
 */
async function motorKapisi(kokDizin, kanonik) {
  if (!kanonik || !surumParcala(kanonik.surum)) {
    return { gecti: null, kopyalar: [], sebep: 'kanonik bilinmiyor' };
  }
  const bulunanlar = await motorDosyalariniBul(kokDizin);
  const eslikAdlari = eslikAdlariOku(kanonik);
  const kopyalar = [];
  for (const rel of bulunanlar) {
    const tam = path.join(kokDizin, rel);
    const d = await dosyaDamgasiHesapla(tam);
    const ctx = await kopyaBaglami(tam, d.sha12, kanonik, eslikAdlari);
    const { karar, neden } = degistirmeKarari(d.sha12, kanonik, ctx);
    kopyalar.push({ dosya: rel, sha12: d.sha12, karar, ...(neden ? { neden } : {}) });
  }
  if (kopyalar.length === 0) return { gecti: false, kopyalar, sebep: 'motor bulunamadı' };
  const kotu = kopyalar.filter((k) => k.karar !== 'ayni' && k.karar !== 'yeni');
  const eslik = await eslikDenetle(kokDizin, kopyalar, kanonik);
  const sebepler = [];
  if (kotu.length) {
    const kancali = kotu.filter((k) => k.neden === 'kancali').length;
    sebepler.push(`${kotu.length} kopya kanonikten eski/bilinmiyor`
      + (kancali ? ` (${kancali} kancalı, kanonik kancasız)` : ''));
  }
  if (eslik.eksik.length) sebepler.push(`${eslik.eksik.length} eşlik dosyası eksik/farklı`);
  return {
    gecti: kotu.length === 0 && eslik.eksik.length === 0,
    kopyalar,
    eslik,
    sebep: sebepler.length ? sebepler.join(' · ') : 'tümü ≥ kanonik',
  };
}

/**
 * "SAĞ ALT SÜRÜM ROZETİ" — OCR'sız, dosyadan. Rozet MOTORDAN DEĞİL okuyucu kabuğundan
 * gelir (ölçüm 2026-09-24): `index.html` → `<hash>.main.js` (eski kabukta `<hash>.js`) → parça haritası →
 * `e.exports={i8:"X"}` taşıyan parça (webpack'in package.json `version` modülü).
 * @param {string} kitapDizini kabuk dosyalarının (main.js + parçalar) bulunduğu dizin
 * @param {string} [indexGoreli] okuyucu sayfası, kitapDizini'ne göreli (varsayılan `index.html`;
 *   A1 düzeninde `kapak/index.html` — sayfa <base href="../"> ile main.js'i köke çözer, 06.10 45496)
 * @returns {Promise<{surum:string|null, main:string|null, parca:string|null}>}
 */
async function rozetSurumuOku(kitapDizini, indexGoreli) {
  return rozetSurumuOkuEsz(kitapDizini, indexGoreli);
}

/**
 * ESKİ KABUK ANA GİRİŞİ (2026-10-05, 45550 book4, kabuk 1.9.12.5): index.html ana dosyayı
 * `.main` eki OLMADAN çağırır (`./6c71fd02299e4d22e9ea.js`, css `./b80bbf50f85d24a5f179.css`).
 * Kural: önce `<h20>.main.<uz>`; yoksa index'te TEK bir `<h20>.<uz>` referansı varsa o.
 * Birden çok eksiz aday = belirsiz → ana giriş YOK (dokunma; değişim rozet doğrulamasında
 * düşer, geri alınır). Webpack parçası `<h20>.<id>.js` bu desene girmez.
 * @param {string} html
 * @param {'src'|'href'} nitelik
 * @param {'js'|'css'} uz
 * @returns {string|null} eksiz taban ad
 */
function tekEksizAnaAd(html, nitelik, uz) {
  const re = new RegExp(`${nitelik}\\s*=\\s*["'](?:\\.?\\/)?([0-9a-f]{20}\\.${uz})(?:[?#][^"']*)?["']`, 'g');
  const adlar = [...new Set([...String(html).matchAll(re)].map((m) => m[1]))];
  return adlar.length === 1 ? adlar[0] : null;
}

/**
 * `rozetSurumuOku`'nun SENKRON gövdesi — TEK KAYNAK (2026-09-26). Senkron çağıran:
 * `src/agent/publisher-update.js` (SET dalında her bookN'in okuyucu sürümü; o fonksiyon
 * üç çağıranda senkron kullanılıyor). Algoritma burada bir kez yazılır; async sürüm
 * yalnız sarmalayıcıdır — iki ayrı kopya ayrışamaz.
 * @param {string} kitapDizini
 * @param {string} [indexGoreli] okuyucu sayfası (varsayılan `index.html`); main.js yine kitapDizini'nde aranır
 * @returns {{surum:string|null, main:string|null, parca:string|null}}
 */
function rozetSurumuOkuEsz(kitapDizini, indexGoreli = 'index.html') {
  const bos = { surum: null, main: null, parca: null };
  let html;
  try { html = fs.readFileSync(path.join(kitapDizini, indexGoreli), 'utf8'); } catch { return bos; }
  // Önce `<h20>.main.js`; eski kabukta (1.9.x) TEK eksiz `<h20>.js` girişi (45550 book4).
  const mainM = html.match(/src="\.?\/?([0-9a-f]{20}\.main\.js)"/);
  const eksiz = mainM ? null : tekEksizAnaAd(html, 'src', 'js');
  const m = mainM || (eksiz ? [null, eksiz] : null);
  if (!m) return bos;
  let main;
  try { main = fs.readFileSync(path.join(kitapDizini, m[1]), 'latin1'); } catch {
    return { ...bos, main: m[1] };
  }
  const direkt = main.match(/e\.exports=\{i8:"([0-9.]+)"\}/);
  if (direkt) return { surum: direkt[1], main: m[1], parca: m[1] };
  const parcalar = [...main.matchAll(/(\d+):"([0-9a-f]{20})"/g)];
  for (const [, id, hash] of parcalar) {
    const ad = `${hash}.${id}.js`;
    let icerik;
    try { icerik = fs.readFileSync(path.join(kitapDizini, ad), 'latin1'); } catch { continue; }
    const v = icerik.match(/e\.exports=\{i8:"([0-9.]+)"\}/);
    if (v) return { surum: v[1], main: m[1], parca: ad };
  }
  return { ...bos, main: m[1] };
}

module.exports = {
  MOTOR_DOSYA_ADI,
  ESLIK_AD_VARSAYILAN,
  KANCA_IMZALARI,
  KANONIK_YOLU_VARSAYILAN,
  sha12Hesapla,
  kancaVarMi,
  dosyaKancaliMi,
  eslikAdGecerli,
  eslikDenetle,
  surumParcala,
  surumKiyasla,
  kopyaSurumu,
  degistirmeKarari,
  kanonikYukle,
  kanonikDogrulaEsz,
  paketJsonaDamgaYaz,
  motorDegistir,
  motorKapisi,
  anaKopyaMi,
  anaSha12,
  kanonikOzetEsz,
  damgaSatiri,
  damgaSatiriAyristir,
  rozetSurumuOku,
  rozetSurumuOkuEsz,
  tekEksizAnaAd,
  acikMi,
  motorDosyalariniBul,
  dosyaDamgasiHesapla,
  kanonikOku,
  durumHesapla,
  motorDamgasi,
  paketJsonDamgasi,
  rozet,
};
