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
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const M = require('../packaging/motor-surumu');

const VARSAYILAN_TABAN = 'https://cdn.ydspublishing.com/guncelleme/set/72378/dosya/book1';
const ESLIK_AD = M.ESLIK_AD_VARSAYILAN; // tek kaynak: motor-surumu.js (D2)
const DOLDUR = path.join(__dirname, '..', '..', 'scripts', 'motor-kanonik-doldur.js');

function ayarlar(env = process.env) {
  return {
    acik: env.EMPP_WIN_KANONIK_ESITLE === '1',
    taban: String(env.EMPP_WIN_KANONIK_TABAN || VARSAYILAN_TABAN).replace(/\/+$/, ''),
    kanonikYol: env.EMPP_MOTOR_KANONIK || M.KANONIK_YOLU_VARSAYILAN,
  };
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

/** Yerel kanonik bu CDN çiftine eşit mi (doğrulanmış kanonik + eşlik sha12). */
function esitMi(yerel, motorSha, eslikSha) {
  return Boolean(yerel && yerel.sha12 === motorSha
    && (yerel.eslikDosyalar || []).some((e) => e.ad === ESLIK_AD && e.sha12 === eslikSha));
}

/**
 * @returns {Promise<{durum:'kapali'|'guncel'|'esitlendi'|'dogrulanamadi', sebep?:string, sha12?:string}>}
 */
async function esitle({ ayar = ayarlar(), getir = varsayilanGetir, doldur = varsayilanDoldur,
  simdi = () => new Date(), log = () => {} } = {}) {
  if (!ayar.acik) return { durum: 'kapali' };
  const motorUrl = `${ayar.taban}/${M.MOTOR_DOSYA_ADI}`;
  const eslikUrl = `${ayar.taban}/${ESLIK_AD}`;
  let motor;
  let eslik;
  try {
    motor = await getir(motorUrl);
    eslik = await getir(eslikUrl);
  } catch (e) {
    return { durum: 'dogrulanamadi', sebep: `CDN'e ulaşılamadı: ${String(e.message || e).slice(0, 200)}` };
  }
  if (!motor || !motor.length || !eslik || !eslik.length) {
    return { durum: 'dogrulanamadi', sebep: 'CDN boş dosya döndü' };
  }
  const ms = sha12(motor);
  const es = sha12(eslik);
  if (esitMi(M.kanonikDogrulaEsz(ayar.kanonikYol), ms, es)) return { durum: 'guncel', sha12: ms };
  let surum;
  try {
    surum = require('../../scripts/motor-kanonik-doldur').surumUret(simdi(), ms, hamKanonik(ayar.kanonikYol));
  } catch (e) {
    return { durum: 'dogrulanamadi', sebep: `sürüm üretilemedi: ${e.message}` };
  }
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
    return { durum: 'dogrulanamadi', sebep: `motor-kanonik-doldur: ${String(e.message || e).slice(0, 200)}` };
  } finally {
    // Kendi açtığımız geçici dizin (kanonik hedefe atomik kopyalandı).
    if (gecici) { try { fs.rmSync(gecici, { recursive: true, force: true }); } catch (e) { /* bilgi */ } }
  }
  const son = M.kanonikDogrulaEsz(ayar.kanonikYol);
  if (!son) return { durum: 'dogrulanamadi', sebep: 'yazılan kanonik doğrulanmadı' };
  if (!esitMi(son, ms, es)) {
    return { durum: 'dogrulanamadi', sebep: `kanonik ${son.sha12} ≠ CDN ${ms}/${es} (indirme arasında değişti?)` };
  }
  return { durum: 'esitlendi', sha12: ms, surum };
}

module.exports = { VARSAYILAN_TABAN, ESLIK_AD, ayarlar, esitMi, esitle };
