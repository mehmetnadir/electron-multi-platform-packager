'use strict';

/**
 * YÜKLEME BEKLİYOR DEPOSU — "gece üret, ofiste yükle" (Nadir 10.11: "paketleri gece ben uyurken
 * yürütün, ofise gidince upload ederiz"). windows-hazir.js'in (imza-bekliyor) mac/android aynası.
 *
 * Evde, gece penceresinde üretilen mac/android paketi kapılardan (noter, başsız kabul) geçince R2'ye
 * YÜKLENMEZ; buraya konur, sunucuya `durum:'yukleme-bekliyor'` bildirilir (sunucu satırı TUTAR).
 * Ofiste (ya da `gece-yukle-simdi.istek` varken) runner boştayken bekçi (`bekciAdim`) depodakileri
 * normal yükleme yolunun AYNI fonksiyonlarıyla (postResultSuccess: çok parçalı + /result) yükler.
 *
 * Yerleşim (`~/.empp-agent/yukleme-bekliyor/`, env EMPP_YUKLEME_BEKLIYOR_KOK):
 *   <bookId>-<platform>-<sürüm>/           bekleyen: paket dosyası + manifest.json
 *   yuklendi/<...>-<damga>/                bekçinin yüklediği (taşınır, silinmez)
 *   tutulmadi/<...>-<damga>/               sunucu tutmadı / 409 lease_not_held / sha uyuşmaz
 *   suresi-doldu/<...>-<damga>/            72 saatten eski (sunucuya olağan bırakma yapıldı)
 *   eskiler/<...>-<damga>/                 aynı kimlik yeniden gelince yerinden edilen eski kopya
 * Hiçbir şey silinmez, taşınır.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MANIFEST = 'manifest.json';
const ALT_DIZINLER = ['yuklendi', 'tutulmadi', 'suresi-doldu', 'eskiler'];
/** Sunucuya giden ara durum (current_phase). VARCHAR(32) sığar. */
const YUKLEME_BEKLIYOR_FAZI = 'yukleme-bekliyor';
const SEBEP_METNI = '[yukleme-bekliyor] gece üretimi, ofiste yüklenecek';
const OMUR_VARSAYILAN_MS = 72 * 3600 * 1000;

function ayarlar(env = process.env) {
  return {
    yuklemeBekleyenKok: env.EMPP_YUKLEME_BEKLIYOR_KOK
      || path.join(os.homedir(), '.empp-agent', 'yukleme-bekliyor'),
    yuklemeBekleyenOmurMs: Number(env.EMPP_YUKLEME_BEKLIYOR_OMUR_SA) > 0
      ? Number(env.EMPP_YUKLEME_BEKLIYOR_OMUR_SA) * 3600 * 1000 : OMUR_VARSAYILAN_MS,
  };
}

function damga(t = new Date()) {
  const iki = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}${iki(t.getMonth() + 1)}${iki(t.getDate())}-${iki(t.getHours())}${iki(t.getMinutes())}${iki(t.getSeconds())}`;
}

/** Bekleyen kaydın dizin adı: `<bookId>-<platform>-<sürüm>`. Saf. */
function anahtar(bookId, platform, surum) {
  const temiz = (s) => String(s == null ? '' : s).replace(/[^A-Za-z0-9._-]+/g, '-');
  return `${temiz(bookId)}-${temiz(platform)}-${temiz(surum)}`;
}

/** Kayıt sürümü: claim G sürümü, yoksa kaynak sürümü, yoksa 'surumsuz'. Saf. */
function surumOf(job) {
  const j = job || {};
  return String(j.surum || j.kaynakSurumu || 'surumsuz');
}

/**
 * /result gövdesini kurmak için gereken claim alanları (postResultSuccess'in okuduğu her şey).
 * windows-hazir.jobOzeti + kanonikSurum + atlananUyeler (+ icerikUyeleri/icerikSurumleri zaten orada). Saf.
 */
function jobOzeti(job) {
  const o = require('./windows-hazir').jobOzeti(job);
  for (const a of ['kanonikSurum', 'atlananUyeler']) if (job && job[a] !== undefined) o[a] = job[a];
  return o;
}

/**
 * Sunucuya giden kira bırakma gövdesinin `ek` alanları + sebep (releaseJobYanit'e verilir). Saf.
 * @returns {{sebep:string, ek:{durum:string, hazir:string}}}
 */
function bildirimGovdesi(dizin) {
  const ad = path.basename(dizin);
  return { sebep: `${SEBEP_METNI} — hazır: ${ad}`, ek: { durum: YUKLEME_BEKLIYOR_FAZI, hazir: ad } };
}

async function manifestOku(dizin) {
  try { return JSON.parse(await fsp.readFile(path.join(dizin, MANIFEST), 'utf8')); } catch (_) { return null; }
}

async function manifestYaz(dizin, manifest) {
  const yol = path.join(dizin, MANIFEST);
  const gecici = `${yol}.tmp-${process.pid}`;
  await fsp.writeFile(gecici, `${JSON.stringify(manifest, null, 2)}\n`);
  await fsp.rename(gecici, yol);
}

async function sha256Dosya(yol) {
  const h = crypto.createHash('sha256');
  await new Promise((res, rej) => {
    fs.createReadStream(yol).on('data', (c) => h.update(c)).on('error', rej).on('end', res);
  });
  return h.digest('hex');
}

/** Yerinden edilen dizini silmeden `<alt>/<ad>-<damga>`'ya taşır. */
async function kenaraTasi(cfg, dizin, alt) {
  const hedefKok = path.join(cfg.yuklemeBekleyenKok, alt);
  await fsp.mkdir(hedefKok, { recursive: true });
  let hedef = path.join(hedefKok, `${path.basename(dizin)}-${damga()}`);
  for (let i = 2; fs.existsSync(hedef); i += 1) hedef = path.join(hedefKok, `${path.basename(dizin)}-${damga()}-${i}`);
  await fsp.rename(dizin, hedef);
  return hedef;
}

/**
 * Üretilmiş paketi depoya koy: kopya + sha256 doğrulama (kaynakla aynı değilse YAZILMAZ, hata),
 * manifest tamamlanınca tek rename ile görünür (yarım kayıt bekçiye görünmez). Aynı kimlik varsa
 * eskisi `eskiler/`'e taşınır. Kaynak dosyaya dokunulmaz: iş dizinini runner iş sonunda kendisi siler.
 * @returns {Promise<{dizin:string, manifest:object}>}
 */
async function koy({ paket, job, surum, cfg, kanit, sebep }) {
  const anah = anahtar(job.bookId, job.platform, surum);
  const hedef = path.join(cfg.yuklemeBekleyenKok, anah);
  await fsp.mkdir(cfg.yuklemeBekleyenKok, { recursive: true });
  const gecici = path.join(cfg.yuklemeBekleyenKok, `.${anah}.tmp-${process.pid}-${Date.now()}`);
  await fsp.mkdir(gecici, { recursive: true });
  const ad = path.basename(paket);
  try {
    await fsp.copyFile(paket, path.join(gecici, ad));
    const [kaynakSha, kopyaSha] = await Promise.all([sha256Dosya(paket), sha256Dosya(path.join(gecici, ad))]);
    if (kaynakSha !== kopyaSha) throw new Error(`yükleme-bekliyor kopyası sha256 uyuşmuyor (${ad})`);
    const st = await fsp.stat(path.join(gecici, ad));
    const manifest = {
      bookId: String(job.bookId), platform: String(job.platform), surum, dosya: ad,
      sha256: kopyaSha, boyut: st.size,
      job: jobOzeti(job),
      kanit: kanit || null,
      zaman: new Date().toISOString(),
      durum: YUKLEME_BEKLIYOR_FAZI,
      sebep: sebep || SEBEP_METNI,
    };
    await manifestYaz(gecici, manifest);
    if (fs.existsSync(hedef)) await kenaraTasi(cfg, hedef, 'eskiler');
    await fsp.rename(gecici, hedef);
    return { dizin: hedef, manifest };
  } catch (e) {
    // Yarım geçici dizin yetim kalmasın: silme yok, eskiler/'e taşı.
    await kenaraTasi(cfg, gecici, 'eskiler').catch(() => {});
    throw e;
  }
}

/** Bekleyenler, en eskiden yeniye. Alt dizinler, geçiciler ve manifestsiz/yanlış durumlu dizinler sayılmaz. */
async function liste(cfg) {
  let girdiler = [];
  try { girdiler = await fsp.readdir(cfg.yuklemeBekleyenKok, { withFileTypes: true }); } catch (_) { return []; }
  const out = [];
  for (const g of girdiler) {
    if (!g.isDirectory() || g.name.startsWith('.') || ALT_DIZINLER.includes(g.name)) continue;
    const dizin = path.join(cfg.yuklemeBekleyenKok, g.name);
    const manifest = await manifestOku(dizin);
    if (!manifest || manifest.durum !== YUKLEME_BEKLIYOR_FAZI || !manifest.dosya) continue;
    out.push({ dizin, manifest, paketYolu: path.join(dizin, manifest.dosya) });
  }
  out.sort((a, b) => String(a.manifest.zaman).localeCompare(String(b.manifest.zaman)));
  return out;
}

/** Kaydı manifest'e durum/sebep yazıp `<alt>/`'ye taşır (silmez). @returns {Promise<string>} yeni dizin */
async function sonuclandir(cfg, giris, alt, ek = {}) {
  const m = { ...(giris.manifest || (await manifestOku(giris.dizin)) || {}), ...ek, durum: ek.durum || alt };
  try { await manifestYaz(giris.dizin, m); } catch (_) { /* dizin yoksa taşıma da düşer */ }
  return kenaraTasi(cfg, giris.dizin, alt);
}

/** Aynı kayıt iki yerde işlenmesin diye bekçi içi tekil kilit (süreç içi). */
const _isleniyor = new Set();

/**
 * Bekçi kayıt kararı. SAF.
 *  - 72 sa (ya da cfg ömrü) aşıldıysa → 'suresi-doldu' (önce)
 *  - dosya yok / sha256 manifestle farklı → 'tutulmadi'
 *  - değilse → 'yukle'
 * @returns {{eylem:'yukle'|'tutulmadi'|'suresi-doldu', sebep?:string}}
 */
function kayitKarari({ manifest, dosyaVar, shaUyuyor, simdiMs, omurMs = OMUR_VARSAYILAN_MS }) {
  const t = Date.parse(manifest && manifest.zaman);
  if (Number.isFinite(t) && simdiMs - t > omurMs) {
    return { eylem: 'suresi-doldu', sebep: `${Math.round((simdiMs - t) / 3600000)} saatten eski bekleyen` };
  }
  if (!dosyaVar) return { eylem: 'tutulmadi', sebep: 'paket dosyası yok' };
  if (!shaUyuyor) return { eylem: 'tutulmadi', sebep: 'sha256 manifestle uyuşmuyor' };
  return { eylem: 'yukle' };
}

/**
 * Yükleme/result hatasının sınıfı. SAF. 409 (lease_not_held: kira bizde değil) → 'tutulmadi'
 * (başka ajan/stale-recovery işi aldı; yüklemeyi bırak). Ağ/5xx/diğer her şey → 'bekle' (yerinde kalır,
 * sonraki nabızda yeniden; 72 sa sınırı döngüyü keser).
 * @param {unknown} e
 * @returns {'tutulmadi'|'bekle'}
 */
function yuklemeHatasiKarari(e) {
  const mesaj = String((e && (e.message || e)) || '');
  const st = e && e.response && e.response.status;
  if (st === 409 || /HTTP 409\b/.test(mesaj) || /lease_not_held/.test(mesaj)) return 'tutulmadi';
  return 'bekle';
}

/**
 * Bekçi adımı: bir nabızda en çok BİR yükleme. Kayıtlar en eskiden sırayla; yükleme gerektirmeyen
 * kararlar (süresi doldu, tutulmadı) taşınıp bir sonraki kayda geçilir.
 * @param {object} p
 * @param {object} p.cfg                {yuklemeBekleyenKok, yuklemeBekleyenOmurMs}
 * @param {(job:object, paketYolu:string)=>Promise<object>} p.yukle  postResultSuccess sarmalayıcısı (fırlatır)
 * @param {(job:object, sebep:string)=>Promise<unknown>} p.olaganBirak  sunucuya olağan kira bırakma (fırlatmaz)
 * @param {number} [p.simdiMs]
 * @param {(...a:unknown[])=>void} [p.log]
 * @param {(...a:unknown[])=>void} [p.warn]
 * @returns {Promise<{islenen:number, yuklenen:string|null, bekleyen:number, olaylar:Array<object>}>}
 */
async function bekciAdim({ cfg, yukle, olaganBirak, simdiMs = Date.now(), log = () => {}, warn = () => {} }) {
  const olaylar = [];
  const kayitlar = await liste(cfg);
  let yuklenen = null;
  let bekleyen = 0;
  for (const giris of kayitlar) {
    const ad = path.basename(giris.dizin);
    if (_isleniyor.has(giris.dizin)) { bekleyen += 1; continue; }
    _isleniyor.add(giris.dizin);
    try {
      const m = giris.manifest;
      let dosyaVar = false;
      let shaUyuyor = false;
      const suresi = Number.isFinite(Date.parse(m.zaman)) && simdiMs - Date.parse(m.zaman) > cfg.yuklemeBekleyenOmurMs;
      if (!suresi) {
        try {
          const st = await fsp.stat(giris.paketYolu);
          dosyaVar = st.isFile();
          shaUyuyor = dosyaVar && (m.boyut == null || st.size === m.boyut) && (await sha256Dosya(giris.paketYolu)) === m.sha256;
        } catch (_) { dosyaVar = false; }
      }
      const karar = kayitKarari({ manifest: m, dosyaVar, shaUyuyor, simdiMs, omurMs: cfg.yuklemeBekleyenOmurMs });
      if (karar.eylem === 'suresi-doldu' || karar.eylem === 'tutulmadi') {
        // Olağan bırakma: sunucu satırı kuyruğa döndürsün (yeniden üretilir). Fırlatmaz.
        try { await olaganBirak(m.job || { bookId: m.bookId, platform: m.platform }, `[yukleme-bekliyor] ${karar.sebep}`); } catch (_) { /* en iyi çaba */ }
        const yeni = await sonuclandir(cfg, giris, karar.eylem, { sebep: karar.sebep, zamanSonuc: new Date().toISOString() });
        warn(`yükleme bekçisi: ${ad} ${karar.eylem.toUpperCase()} (${karar.sebep}) → ${yeni}`);
        olaylar.push({ ad, eylem: karar.eylem, sebep: karar.sebep });
        continue;
      }
      if (yuklenen) { bekleyen += 1; continue; } // nabız başına tek yükleme
      log(`yükleme bekçisi: ${ad} yükleniyor (${(m.boyut / 1e6).toFixed(0)} MB)`);
      try {
        const yayin = await yukle(m.job, giris.paketYolu);
        const yeni = await sonuclandir(cfg, giris, 'yuklendi', {
          zamanSonuc: new Date().toISOString(),
          r2ObjectKey: (yayin && yayin.r2ObjectKey) || null,
          yenidenKuyruk: (yayin && yayin.yenidenKuyruk) || null,
        });
        log(`yükleme bekçisi: ${ad} YÜKLENDİ → ${yeni}`);
        olaylar.push({ ad, eylem: 'yuklendi' });
        yuklenen = ad;
      } catch (e) {
        const sinif = yuklemeHatasiKarari(e);
        const ozet = String((e && e.message) || e).slice(0, 300);
        if (sinif === 'tutulmadi') {
          const yeni = await sonuclandir(cfg, giris, 'tutulmadi', { sebep: `409 lease_not_held: ${ozet}`, zamanSonuc: new Date().toISOString() });
          warn(`yükleme bekçisi: ${ad} TUTULMADI (kira bizde değil) → ${yeni}`);
          olaylar.push({ ad, eylem: 'tutulmadi', sebep: '409' });
        } else {
          warn(`yükleme bekçisi: ${ad} yüklenemedi, yerinde kaldı (sonraki nabız): ${ozet}`);
          olaylar.push({ ad, eylem: 'bekle', sebep: ozet });
          bekleyen += 1;
          break; // ağ düşükken sıradakilere de denemeyelim
        }
      }
    } finally {
      _isleniyor.delete(giris.dizin);
    }
  }
  return { islenen: olaylar.length, yuklenen, bekleyen, olaylar };
}

module.exports = {
  YUKLEME_BEKLIYOR_FAZI, SEBEP_METNI, ALT_DIZINLER, OMUR_VARSAYILAN_MS,
  ayarlar, anahtar, surumOf, jobOzeti, bildirimGovdesi,
  manifestOku, manifestYaz, sha256Dosya, kenaraTasi, koy, liste, sonuclandir,
  kayitKarari, yuklemeHatasiKarari, bekciAdim,
};
