'use strict';
/**
 * WINDOWS ÜRETİMİ ÖNCESİ KANONİK EŞİTLEME (21.10) — kasa kendi kendini eşitler.
 *
 * NEDEN (ölçüldü 21.10): Windows paketlerinin 42/42'si motor 03e8af70a0f3 (2026.9.12) taşıyordu;
 * kasanın `~/.empp-agent/motor/kanonik.json`'u eşitlenmiyordu (ProBook'un arsiv-esle.sh'ı var,
 * kasanın yok; kasa Mac'ten erişilemez). Kural: her Windows üretiminden önce motor + eşlik
 * CDN'den BİR KEZ alınır, geçici dosyaya yazılır ve `scripts/motor-kanonik-doldur.js --kaynak <dosya>
 * --eslik <dosya>` ile kanonik yazılır (D3: doldur yeniden indirmez; kıyaslanan bayt = yazılan bayt).
 * CDN'e ulaşılamaz ya da sonuç doğrulanamazsa üretim DURUR ("kanonik doğrulanamadı") —
 * eski motorla paket çıkmaz.
 *
 * Kaynak: G kanalının 72378 (LL2) kabuğu — G otomatik yayını kanonik motoru oraya koyar (ölçüldü:
 * 85504b3ce229 / 0b00044521d8 = Mac merkez kanoniği). `EMPP_WIN_KANONIK_TABAN` ile değişir.
 * Açma: `EMPP_WIN_KANONIK_ESITLE=1` (kasa `ortam.ps1`). Kapalıyken hiçbir şey yapmaz.
 *
 * GÜVEN (inceleme E2): CDN'e yazabilen biri motoru değiştirirse bütün Windows paketlerine kod
 * girer. İndirilen motor + eşlik İMZALI G manifestiyle doğrulanır: `<kök>/manifest.json` +
 * `manifest.json.sig` (kök = taban'dan `/dosya/<kitap>` çıkarılmış, …/set/<id>), ed25519 açık
 * anahtar `EMPP_GUNCELLEME_ACIK_ANAHTAR` (G istemcisiyle aynı). Manifest seti tabanla aynı,
 * `kabuk[]`teki `<kitap>/<motor>` ve `<kitap>/<eşlik>` sha256'ları indirilen baytlarla eşit
 * olmalı. Biri tutmazsa `dogrulanamadi` (üretim durur); doldur çağrılmaz.
 *
 * GEÇİŞ SIRASI (O3; belge: windows-paketleme-sozlesmesi.md "Motor kanonik eşitleme"): merkez (Mac
 * `~/.empp-agent/motor/kanonik.json`) → G yayını (72378 imzalı manifest `kabuk[]` = merkez motor +
 * eşlik) → kasa (bu modül). Kasa Mac'e erişemez; MERKEZ = imzalı G yayını. Sonuç kanoniği bu
 * yayının bildirdiği sha12'lerle kıyaslanır (`merkezSha12`). Merkez değişip G yayını yapılmadıysa
 * kasa önceki merkezi yazar; Mac motor bekçisi (`tools/motor-bekcisi`) o paketleri `eski` işaretler.
 *
 * SÜRÜM ZİNCİRİ (O4): motor sürüm etiketinin tabanı imzalı manifestin `uretim` tarihidir (yerel saat
 * değil: aynı yayın her makinede aynı taban). kanonik.json'a `gManifest {set, surum, onceki}` yazılır;
 * aynı setin kayıtlıdan DÜŞÜK sürümlü imzalı manifesti `dogrulanamadi` (tür `yeniden-oynatma`) —
 * CDN'e eski imzalı manifest + eski motor koyan biri kasayı geri saramaz. Çapa doldur'da da korunur
 * (`motor-kanonik-doldur.js` kanonikKur önceki gManifest'i taşır — 2. inceleme Ö1).
 *
 * GERİ KOYMA (2. inceleme Ö2): doldur'dan önce kanonik dizininin anlık görüntüsü alınır. doldur düşerse,
 * yazılan kanonik doğrulanmazsa, merkezle eşleşmezse ya da diske yazılan motor/eşlik imzalı manifestin
 * TAM sha256'sıyla tutmazsa önceki kanonik geri konur (yoksa yazılan kanonik.json yana alınır).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const M = require('../packaging/motor-surumu');
const kg = require('../runtime/kitap-guncelleyici');

const VARSAYILAN_TABAN = 'https://cdn.ydspublishing.com/guncelleme/set/72378/dosya/book1';
const ESLIK_AD = M.ESLIK_AD_VARSAYILAN; // tek kaynak: motor-surumu.js (D2)
const DOLDUR = path.join(__dirname, '..', '..', 'scripts', 'motor-kanonik-doldur.js');

function ayarlar(env = process.env) {
  return {
    acik: env.EMPP_WIN_KANONIK_ESITLE === '1',
    taban: String(env.EMPP_WIN_KANONIK_TABAN || VARSAYILAN_TABAN).replace(/\/+$/, ''),
    kanonikYol: env.EMPP_MOTOR_KANONIK || M.KANONIK_YOLU_VARSAYILAN,
    acikAnahtar: String(env.EMPP_GUNCELLEME_ACIK_ANAHTAR || '').trim(),
  };
}

/** Taban `https://…/set/<id>/dosya/<kitap>` → { kok, setKimligi, kitap }; biçim dışı → null. SAF. */
function tabanCoz(taban) {
  const m = /^(https:\/\/[^?#]+\/set\/([^/?#]+))\/dosya\/([^/?#]+)$/.exec(String(taban || ''));
  return m ? { kok: m[1], setKimligi: m[2], kitap: m[3] } : null;
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/**
 * İmzalı manifest + kabuk sha256 kıyası. SAF (ağsız).
 * @returns {{tamam: true, manifest: object} | {tamam: false, sebep: string}}
 */
function manifestDogrula({ manHam, imza, acikAnahtar, setKimligi, kitap, motor, eslik }) {
  const red = (sebep, tur = 'uyusmazlik') => ({ tamam: false, sebep, tur });
  if (!acikAnahtar) return red('açık anahtar yok (EMPP_GUNCELLEME_ACIK_ANAHTAR)', 'imza');
  if (!kg.manifestImzasiGecerliMi(manHam, String(imza || ''), acikAnahtar)) return red('manifest imzası geçersiz', 'imza');
  let man;
  try { man = JSON.parse(Buffer.from(manHam).toString('utf8')); } catch (e) { return red('manifest JSON değil', 'imza'); }
  if (!man || String(man.setKimligi) !== String(setKimligi)) {
    return red(`manifest seti ${man && man.setKimligi} ≠ taban seti ${setKimligi}`);
  }
  const kabuk = Array.isArray(man.kabuk) ? man.kabuk : [];
  for (const [ad, buf] of [[M.MOTOR_DOSYA_ADI, motor], [ESLIK_AD, eslik]]) {
    const yol = `${kitap}/${ad}`;
    const e = kabuk.find((k) => k && k.yol === yol);
    if (!e) return red(`imzalı manifestte ${yol} yok`);
    if (String(e.sha256) !== sha256(buf)) {
      return red(`${yol} sha256 ${sha256(buf).slice(0, 12)} ≠ imzalı manifest ${String(e.sha256).slice(0, 12)}`);
    }
  }
  const sha = (ad) => String(kabuk.find((k) => k && k.yol === `${kitap}/${ad}`).sha256).slice(0, 12);
  return { tamam: true, manifest: man, merkez: { sha12: sha(M.MOTOR_DOSYA_ADI), eslikSha12: sha(ESLIK_AD) } };
}

const sha12 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);

/** Varsayılan indirici: https GET → Buffer; 200 dışı ya da ağ hatası fırlatır. */
async function varsayilanGetir(url) {
  const axios = require('axios');
  const r = await axios.get(url, {
    responseType: 'arraybuffer', timeout: 60000, validateStatus: () => true,
    headers: { 'User-Agent': 'empp-kanonik-esitle (windows-kasa)' },
  });
  if (r.status !== 200) throw new Error(`HTTP ${r.status} ${url}`);
  return Buffer.from(r.data);
}

function varsayilanDoldur(arg) {
  return new Promise((coz, red) => {
    execFile(process.execPath, [DOLDUR, ...arg], { timeout: 180000, maxBuffer: 1 << 22 }, (e, out, err) => {
      if (e) red(new Error(String(err || e.message).trim().split('\n').pop()));
      else coz(String(out).trim());
    });
  });
}

function hamKanonik(yol) {
  try { return JSON.parse(fs.readFileSync(yol, 'utf8')); } catch (e) { return null; }
}

/** kanonik.json'a gManifest yazar (geçici dosya + yeniden adlandırma); öteki alanlar aynen kalır. */
function gManifestYaz(yol, gm) {
  const j = JSON.parse(fs.readFileSync(yol, 'utf8'));
  j.gManifest = gm;
  const gecici = `${yol}.tmp-g-${process.pid}`;
  fs.writeFileSync(gecici, `${JSON.stringify(j, null, 2)}\n`);
  fs.renameSync(gecici, yol);
}

/**
 * Kanonik dizinindeki üç dosyanın anlık görüntüsü (Ö2 geri koyma): motor → eşlik → kanonik.json.
 * Okunamayan dosya `veri: null`.
 */
function kanonikAnlik(kanonikYol) {
  const dizin = path.dirname(kanonikYol);
  return [[path.join(dizin, M.MOTOR_DOSYA_ADI), false], [path.join(dizin, ESLIK_AD), false], [kanonikYol, true]]
    .map(([yol, kanonik]) => {
      try { return { yol, kanonik, veri: fs.readFileSync(yol) }; } catch (e) { return { yol, kanonik, veri: null }; }
    });
}

/**
 * Anlık görüntüyü geri koyar (geçici dosya + yeniden adlandırma, aynı sıra). Önceden kanonik.json
 * yoksa yazılanı yana alır (`.reddedildi-<ms>`, silmez) → kanonik YOK sayılır. Hata metni ya da null.
 */
function kanonikGeriKoy(anlik) {
  try {
    for (const { yol, kanonik, veri } of anlik) {
      if (veri) {
        const gecici = `${yol}.tmp-geri-${process.pid}`;
        fs.writeFileSync(gecici, veri);
        fs.renameSync(gecici, yol);
      } else if (kanonik && fs.existsSync(yol)) {
        fs.renameSync(yol, `${yol}.reddedildi-${Date.now()}`);
      }
    }
    return null;
  } catch (e) {
    return String((e && e.message) || e);
  }
}

/** Yerel kanonik bu CDN çiftine eşit mi (doğrulanmış kanonik + eşlik sha12). */
function esitMi(yerel, motorSha, eslikSha) {
  return Boolean(yerel && yerel.sha12 === motorSha
    && (yerel.eslikDosyalar || []).some((e) => e.ad === ESLIK_AD && e.sha12 === eslikSha));
}

/**
 * @returns {Promise<{durum:'kapali'|'guncel'|'esitlendi'|'dogrulanamadi', tur?:string, sebep?:string,
 *   sha12?:string}>}  tur (yalnız dogrulanamadi): ayar · cdn · imza · uyusmazlik · doldur · yeniden-oynatma
 */
async function esitle({ ayar = ayarlar(), getir = varsayilanGetir, doldur = varsayilanDoldur,
  log = () => {} } = {}) {
  if (!ayar.acik) return { durum: 'kapali' };
  const tc = tabanCoz(ayar.taban);
  if (!tc) return { durum: 'dogrulanamadi', tur: 'ayar', sebep: `taban …/set/<id>/dosya/<kitap> biçiminde değil: ${ayar.taban}` };
  const motorUrl = `${ayar.taban}/${M.MOTOR_DOSYA_ADI}`;
  const eslikUrl = `${ayar.taban}/${ESLIK_AD}`;
  let manHam;
  let imza;
  let motor;
  let eslik;
  try {
    manHam = await getir(`${tc.kok}/manifest.json`);
    imza = (await getir(`${tc.kok}/manifest.json.sig`)).toString('utf8');
    motor = await getir(motorUrl);
    eslik = await getir(eslikUrl);
  } catch (e) {
    return { durum: 'dogrulanamadi', tur: 'cdn', sebep: `CDN'e ulaşılamadı: ${String(e.message || e).slice(0, 200)}` };
  }
  if (!motor || !motor.length || !eslik || !eslik.length) {
    return { durum: 'dogrulanamadi', tur: 'cdn', sebep: 'CDN boş dosya döndü' };
  }
  const md = manifestDogrula({ manHam, imza, acikAnahtar: ayar.acikAnahtar, setKimligi: tc.setKimligi,
    kitap: tc.kitap, motor, eslik });
  if (!md.tamam) return { durum: 'dogrulanamadi', tur: md.tur, sebep: `imzalı manifest: ${md.sebep}` };
  // Merkez = imzalı G yayınının bildirdiği çift (O3). Kıyaslar indirilen bayta değil buna yapılır.
  const merkez = md.merkez;
  const gYayin = `G ${tc.setKimligi} ${md.manifest.surum}`;
  // O4: sürüm zinciri + yeniden oynatma.
  const gm = { set: String(tc.setKimligi), surum: String(md.manifest.surum),
    onceki: md.manifest.onceki == null ? null : String(md.manifest.onceki) };
  if (!kg.gSurumCoz(gm.surum)) {
    return { durum: 'dogrulanamadi', tur: 'imza', sebep: `imzalı manifest sürümü G3 değil: ${gm.surum}` };
  }
  const uretim = new Date(md.manifest.uretim);
  if (!md.manifest.uretim || Number.isNaN(uretim.getTime())) {
    return { durum: 'dogrulanamadi', tur: 'imza', sebep: 'imzalı manifestte uretim tarihi yok' };
  }
  const yerelHam = hamKanonik(ayar.kanonikYol);
  const kayitli = yerelHam && yerelHam.gManifest;
  const ayniZincir = Boolean(kayitli && String(kayitli.set) === gm.set && kg.gSurumCoz(String(kayitli.surum)));
  if (ayniZincir && kg.gSurumKiyasla(gm.surum, String(kayitli.surum)) < 0) {
    return { durum: 'dogrulanamadi', tur: 'yeniden-oynatma',
      sebep: `imzalı manifest ${gm.surum} kayıtlı ${kayitli.surum}'dan düşük (eski manifest yeniden oynatılıyor)` };
  }
  const ms = sha12(motor);
  const es = sha12(eslik);
  if (esitMi(M.kanonikDogrulaEsz(ayar.kanonikYol), merkez.sha12, merkez.eslikSha12)) {
    // Aynı motor, daha yeni (ya da ilk) yayın: zincir kaydı ilerler.
    if (!ayniZincir || kg.gSurumKiyasla(gm.surum, String(kayitli.surum)) > 0) {
      try { gManifestYaz(ayar.kanonikYol, gm); } catch (e) {
        return { durum: 'dogrulanamadi', tur: 'doldur', sebep: `gManifest yazılamadı: ${e.message}` };
      }
    }
    return { durum: 'guncel', sha12: ms, merkezSha12: merkez.sha12, gYayin };
  }
  let surum;
  try {
    surum = require('../../scripts/motor-kanonik-doldur').surumUret(uretim, ms, yerelHam);
  } catch (e) {
    return { durum: 'dogrulanamadi', tur: 'doldur', sebep: `sürüm üretilemedi: ${e.message}` };
  }
  // Ö2: doldur'dan ÖNCEKİ kanonik; yazım doğrulanamazsa geri konur (farklı kanonik diskte kalmaz).
  const anlik = kanonikAnlik(ayar.kanonikYol);
  const reddet = (tur, sebep) => {
    const h = kanonikGeriKoy(anlik);
    return { durum: 'dogrulanamadi', tur,
      sebep: `${sebep}; ${h ? `önceki kanonik GERİ KONAMADI: ${h}` : 'önceki kanonik geri kondu'}` };
  };
  let gecici = null;
  try {
    gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'kanonik-esitle-'));
    const motorDosya = path.join(gecici, M.MOTOR_DOSYA_ADI);
    const eslikDosya = path.join(gecici, ESLIK_AD);
    fs.writeFileSync(motorDosya, motor);
    fs.writeFileSync(eslikDosya, eslik);
    const cikti = await doldur(['--kaynak', motorDosya, '--eslik', eslikDosya, '--surum', surum,
      '--hedef', path.dirname(ayar.kanonikYol)]);
    log(`kanonik eşitleme: ${cikti}`);
  } catch (e) {
    // doldur yarıda kalmış olabilir (motor yazıldı, kanonik.json yazılmadı): önceki kanonik geri.
    return reddet('doldur', `motor-kanonik-doldur: ${String(e.message || e).slice(0, 200)}`);
  } finally {
    // Kendi açtığımız geçici dizin (kanonik hedefe atomik kopyalandı).
    if (gecici) { try { fs.rmSync(gecici, { recursive: true, force: true }); } catch (e) { /* bilgi */ } }
  }
  const son = M.kanonikDogrulaEsz(ayar.kanonikYol);
  if (!son) return reddet('doldur', 'yazılan kanonik doğrulanmadı');
  if (!esitMi(son, merkez.sha12, merkez.eslikSha12)) {
    return reddet('uyusmazlik',
      `kanonik ${son.sha12} ≠ merkez ${merkez.sha12}/${merkez.eslikSha12} (${gYayin}; CDN ${ms}/${es})`);
  }
  // Ö2: son kıyas TAM sha256 ile (sha12 = 48 bit): diske yazılan iki dosya imzalı manifestteki değer mi.
  const imzali = (ad) => String((md.manifest.kabuk.find((k) => k && k.yol === `${tc.kitap}/${ad}`) || {}).sha256 || '');
  const eslikDosya = (son.eslikDosyalar.find((e) => e.ad === ESLIK_AD) || {}).dosya;
  const tamFark = [[son.dosya, M.MOTOR_DOSYA_ADI], [eslikDosya, ESLIK_AD]].filter(([yol, ad]) => {
    try { return sha256(fs.readFileSync(yol)) !== imzali(ad); } catch (e) { return true; }
  }).map(([, ad]) => ad);
  if (tamFark.length) {
    return reddet('uyusmazlik', `yazılan ${tamFark.join(', ')} imzalı manifestin tam sha256'sıyla tutmuyor (${gYayin})`);
  }
  try { gManifestYaz(ayar.kanonikYol, gm); } catch (e) {
    return { durum: 'dogrulanamadi', tur: 'doldur', sebep: `gManifest yazılamadı: ${e.message}` };
  }
  return { durum: 'esitlendi', sha12: ms, merkezSha12: merkez.sha12, gYayin, surum };
}

const BILDIRIM_SOGUMA_MS = 24 * 3600 * 1000;
const BILDIRIM_DURUM_VARSAYILAN = path.join(os.homedir(), '.empp-agent', 'kanonik-esitle-bildirim.json');

/**
 * Doğrulanamadı bildirimi gönderilsin mi (O1)? Tür başına 24 sa'da bir. Evet ise anı kaydeder.
 * Durum dosyası bozuk / okunamazsa EVET (sessiz kalmak yerine). Yazılamazsa da EVET.
 */
function bildirimGerekirMi(tur, { simdi = Date.now(), yol = BILDIRIM_DURUM_VARSAYILAN } = {}) {
  const t = String(tur || 'bilinmiyor');
  let d = {};
  try { d = JSON.parse(fs.readFileSync(yol, 'utf8')) || {}; } catch (e) { d = {}; }
  const son = Number(d[t]) || 0;
  if (son && simdi >= son && simdi - son < BILDIRIM_SOGUMA_MS) return false;
  try {
    fs.mkdirSync(path.dirname(yol), { recursive: true });
    fs.writeFileSync(yol, JSON.stringify({ ...d, [t]: simdi }));
  } catch (e) { /* bildirim yine gider */ }
  return true;
}

module.exports = { VARSAYILAN_TABAN, ESLIK_AD, BILDIRIM_SOGUMA_MS, ayarlar, tabanCoz, manifestDogrula, esitMi, esitle,
  bildirimGerekirMi };
