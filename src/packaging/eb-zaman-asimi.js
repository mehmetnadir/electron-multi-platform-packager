'use strict';

// electron-builder zaman aşımı (10.11.2026).
// Arıza: 06.11'de bir mac derlemesi çocuksuz, %0 CPU ile 4 gün asılı kaldı;
// paketleyici kuyruğu "dolu" sayıldı. Çözüm: süre dolunca süreç grubunu
// önce SIGTERM, sonra SIGKILL ile öldür; çağıran iş "failed" olsun.

const VARSAYILAN_DK = 60;
const SIGKILL_BEKLEME_MS = 30 * 1000;

function dakikaOku(env = process.env) {
  const ham = env.EMPP_EB_ZAMAN_ASIMI_DK;
  if (ham === undefined || ham === null || String(ham).trim() === '') return VARSAYILAN_DK;
  const sayi = Number(ham);
  if (!Number.isFinite(sayi) || sayi <= 0) return VARSAYILAN_DK;
  return sayi;
}

function grubaSinyal(child, sinyal, log) {
  try {
    process.kill(-child.pid, sinyal);
    return;
  } catch (hata) {
    log(`eb-zaman-asimi: grup ${sinyal} başarısız (${hata.message}), child.kill yedeği`);
  }
  try {
    child.kill(sinyal);
  } catch (hata) {
    log(`eb-zaman-asimi: child.kill ${sinyal} başarısız (${hata.message})`);
  }
}

// opts.ms: dakika yerine doğrudan ms (test kancası). opts.killMs: SIGKILL bekleme süresi.
function zamanAsimiKur(child, dakika, opts = {}) {
  const log = opts.log || ((m) => console.warn(m));
  const ms = Number.isFinite(opts.ms) ? opts.ms : dakika * 60 * 1000;
  const killMs = Number.isFinite(opts.killMs) ? opts.killMs : SIGKILL_BEKLEME_MS;
  let doldu = false;
  let killZamanlayici = null;

  const termZamanlayici = setTimeout(() => {
    doldu = true;
    log(`eb-zaman-asimi: ${dakika} dk doldu, süreç grubu ${child.pid} SIGTERM`);
    grubaSinyal(child, 'SIGTERM', log);
    // SIGKILL zamanlayıcısı bir kez kurulunca temizlenmez: lider SIGTERM ile çıksa bile
    // gruptaki torun süreç (SIGTERM'i yok sayan, boru tutan) yaşayabilir. Grup yoksa sessiz geçer.
    killZamanlayici = setTimeout(() => {
      try {
        process.kill(-child.pid, 0);
      } catch (hata) {
        if (hata.code === 'ESRCH') return;
        log(`eb-zaman-asimi: grup ${child.pid} yoklanamadı (${hata.message}), SIGKILL deneniyor`);
      }
      log(`eb-zaman-asimi: süreç grubu ${child.pid} hâlâ yaşıyor, SIGKILL`);
      grubaSinyal(child, 'SIGKILL', log);
    }, killMs);
    killZamanlayici.unref();
  }, ms);
  termZamanlayici.unref();

  // Yalnız SIGTERM zamanlayıcısını iptal eder; süre dolduysa SIGKILL adımı sürer.
  function temizle() {
    clearTimeout(termZamanlayici);
  }

  child.once('close', temizle);
  child.once('exit', temizle);

  return { zamanAsimi: () => doldu, temizle };
}

module.exports = { VARSAYILAN_DK, SIGKILL_BEKLEME_MS, dakikaOku, zamanAsimiKur };
