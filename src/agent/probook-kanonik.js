'use strict';
/**
 * PROBOOK KANONİK EŞİTLEME + MERKEZ DAMGASI (21.10).
 *
 * NEDEN (ölçüldü 21.10): Mac motor kanoniği 937f3eb196e2 (2026.10.21.4) oldu, ProBook 769fcd46469b'de
 * kaldı ve eski motorla Pardus üretti. DB `pipeline_platform_summaries.motor_durum` 47/47 satırda
 * `guncel` gösterdi: üretici (ProBook) paketteki motoru KENDİ yerel kanoniğiyle kıyaslıyor
 * (`packagingService.js` `motorDegistir(…, undefined, …)` → `motor-surumu.js` KANONIK_YOLU_VARSAYILAN =
 * yerel `~/.empp-agent/motor/kanonik.json`). Merkez (Mac) kanoniği ProBook'a yalnız `kur.sh` ve
 * `arsiv-esle.sh` (yalnız LAN, 20 GB arşivle) ile gidiyordu.
 *
 * Üç parça:
 *  1. `esleyiciKur` — Mac ajanı her nabızda `tools/probook/kanonik-esle.sh`'ı tetikler (60 sn kısma).
 *     Betik ProBook'un motor + kabuk kanoniğini okur, farklıysa DURAKLATIR, eşler, doğrular, bırakır.
 *  2. `damgaOku` / `sapmaDurumu` — ProBook tarafı. Eşleyici ProBook'a `~/.empp-agent/merkez-kanonik.json`
 *     yazar (veriden ÖNCE): merkezin motor imzası + kabuk sürümü. ProBook runner'ı yerel kanoniği bununla
 *     kıyaslar; farklıysa yeni iş ALMAZ (aktarım yarım kalsa ya da Mac kopsa bile fail-closed).
 *  3. `ozeteUygula` — /result gövdesindeki `motorDurum`/`kabukDurum` `guncel` ise ama paketteki motor/kabuk
 *     merkez damgasından farklıysa `kanonik-sapma` yazılır (DB "guncel" yalanı biter). Damga yoksa
 *     (Mac, ya da eşleyici hiç koşmadı) davranış DEĞİŞMEZ.
 * Sunucu `motor_durum` sütunu VARCHAR(32) serbest metin (book-update 88875465, migration 030);
 * `tools/motor-bekcisi` yalnız `guncel`/`eski`ye dokunur, `kanonik-sapma` üreticinin kararı kalır.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { arsivEsleyici } = require('./serit-secimi');

const SAPMA_DURUMU = 'kanonik-sapma';
const SAPMA_ONBELLEK_MS = 15000;

function kanonikDizini() {
  return path.join(os.homedir(), '.empp-agent');
}

function damgaYolu(env = process.env) {
  return env.EMPP_MERKEZ_KANONIK_DAMGA || path.join(kanonikDizini(), 'merkez-kanonik.json');
}

/**
 * Mac'te eşleyiciyi kurar; kapalıysa null. Açık: macOS + ProBook uzak (PROBOOK_HOST≠yerel) +
 * `EMPP_PROBOOK_KANONIK_ESITLE`≠0. `=kuru` betiği `--kuru` ile koşturur (yalnız fark raporu).
 * Kod varsayılanı AÇIK: kapalı varsayılan 21.10 olayının kendisiydi (eşitleme tetikleyicisi yoktu).
 */
function esleyiciKur({
  env = process.env, platform = process.platform, host, betik, log = () => {},
  saat = () => Date.now(), spawnImpl = null, aralikMs = 60000,
} = {}) {
  if (platform !== 'darwin' || !host || !betik) return null;
  if (env.EMPP_PROBOOK_KANONIK_ESITLE === '0' || env.PROBOOK_HOST === 'yerel') return null;
  return arsivEsleyici({
    betik, host, log, aralikMs, saat, spawnImpl,
    ad: 'kanonik', sessiz: true, ekArgs: env.EMPP_PROBOOK_KANONIK_ESITLE === 'kuru' ? ['--kuru'] : [],
  });
}

/**
 * Merkez damgasını okur → {motorSha12, motorImza, kabukSurum} (olmayan alan null) ya da null
 * (dosya yok / bozuk / hiçbir alan yok). Asla fırlatmaz.
 */
function damgaOku(env = process.env) {
  try {
    const d = JSON.parse(fs.readFileSync(damgaYolu(env), 'utf8'));
    const motorSha12 = typeof d.motorSha12 === 'string' && /^[0-9a-f]{12}$/.test(d.motorSha12) ? d.motorSha12 : null;
    const motorImza = motorSha12 && typeof d.motorImza === 'string' ? d.motorImza : motorSha12;
    const kabukSurum = typeof d.kabukSurum === 'string' && d.kabukSurum.trim() ? d.kabukSurum.trim() : null;
    if (!motorSha12 && !kabukSurum) return null;
    return { motorSha12, motorImza, kabukSurum };
  } catch (_) {
    return null;
  }
}

/** Bu makinenin YEREL kanoniği: {motorImza, kabukSurum}; doğrulanamayan alan null. Asla fırlatmaz. */
function yerelDurum(env = process.env) {
  let motorImza = null;
  try {
    const M = require('../packaging/motor-surumu');
    const o = M.kanonikOzetEsz(env.EMPP_MOTOR_KANONIK || M.KANONIK_YOLU_VARSAYILAN);
    motorImza = o ? (o.imza || o.sha12) : null;
  } catch (_) { motorImza = null; }
  let kabukSurum = null;
  try {
    const yol = env.EMPP_KABUK_KANONIK || path.join(kanonikDizini(), 'kabuk', 'kanonik.json');
    const k = JSON.parse(fs.readFileSync(yol, 'utf8'));
    kabukSurum = typeof k.surum === 'string' ? k.surum.trim() : null;
  } catch (_) { kabukSurum = null; }
  return { motorImza, kabukSurum };
}

/** Damga ↔ yerel kanonik. SAF. Fark yoksa null; yoksa {motor, kabuk, ozet}. */
function sapmaHesapla(damga, yerel) {
  if (!damga) return null;
  const motor = !!(damga.motorImza && (!yerel || yerel.motorImza !== damga.motorImza));
  const kabuk = !!(damga.kabukSurum && (!yerel || yerel.kabukSurum !== damga.kabukSurum));
  if (!motor && !kabuk) return null;
  const parca = [];
  if (motor) parca.push(`motor (merkez ${damga.motorImza} ≠ yerel ${(yerel && yerel.motorImza) || 'doğrulanamadı'})`);
  if (kabuk) parca.push(`kabuk (merkez ${damga.kabukSurum} ≠ yerel ${(yerel && yerel.kabukSurum) || 'yok'})`);
  return { motor, kabuk, ozet: parca.join(' + ') };
}

/**
 * ProBook runner'ının iş-alma kapısı için: yerel kanonik merkez damgasından farklı mı?
 * 15 sn önbellekli, asla fırlatmaz. `EMPP_KANONIK_SAPMA_DURDUR=0` kapatır. Damga yoksa null.
 */
function sapmaDurumu({ env = process.env, saat = () => Date.now() } = {}) {
  let son = { t: -Infinity, sonuc: null };
  return function oku() {
    if (env.EMPP_KANONIK_SAPMA_DURDUR === '0') return null;
    const simdi = saat();
    if (simdi - son.t < SAPMA_ONBELLEK_MS) return son.sonuc;
    let sonuc = null;
    try { sonuc = sapmaHesapla(damgaOku(env), yerelDurum(env)); } catch (_) { sonuc = null; }
    son = { t: simdi, sonuc };
    return sonuc;
  };
}

/**
 * /result kanonik özetini merkez damgasına göre düzeltir: `guncel` ama paketteki motor sha12 / kabuk
 * sürümü damgadan farklıysa `kanonik-sapma`. Girdiyi MUTASYONA UĞRATMAZ. Damga yoksa girdiyi aynen döner.
 * `sha12` paketteki GERÇEK motor olarak kalır (DB dürüst: hangi motor, merkezden farklı).
 * @param {{motorSha12?:string|null, motorDurum?:string|null, kabukSurum?:string|null, kabukDurum?:string|null}|null} ozet
 * @param {{motorSha12:string|null, kabukSurum:string|null}|null} damga
 */
function ozeteUygula(ozet, damga) {
  if (!ozet || typeof ozet !== 'object' || !damga) return ozet;
  const o = { ...ozet };
  if (damga.motorSha12 && o.motorDurum === 'guncel' && o.motorSha12 && o.motorSha12 !== damga.motorSha12) {
    o.motorDurum = SAPMA_DURUMU;
  }
  if (damga.kabukSurum && o.kabukDurum === 'guncel' && o.kabukSurum && o.kabukSurum !== damga.kabukSurum) {
    o.kabukDurum = SAPMA_DURUMU;
  }
  return o;
}

module.exports = {
  SAPMA_DURUMU, damgaYolu, esleyiciKur, damgaOku, yerelDurum, sapmaHesapla, sapmaDurumu, ozeteUygula,
};
