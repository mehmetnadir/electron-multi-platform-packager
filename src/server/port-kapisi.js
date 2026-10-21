'use strict';
/**
 * PORT KAPISI (21.10) — bu makinede port 3000 YASAK (makine kuralı).
 *
 * NEDEN: `app.js` varsayılanı `process.env.PORT || 3000` idi. PORT'suz bir deneme
 * (`node -e "require('./src/server/app.js')"`) süreci 3000'e bağlamaya ve başlangıç
 * süpürmesini koşmaya kalktı. Kapı: PORT yoksa 3001; PORT=3000 ise açık hata + çıkış 1,
 * her require'dan ÖNCE (yasak portta hiçbir yan etki başlamaz).
 */

const YASAK_PORT = 3000;
const VARSAYILAN_PORT = 3001;

/**
 * env.PORT → dinlenecek port. Boş/yok → 3001. 3000 → fırlatır — her yazımda (inceleme D1:
 * `3e3`, `3000.0`, `0xBB8`, `+3000` `Number()` ile 3000'dir). Diğer değer aynen geçer.
 */
function portCoz(env) {
  const ham = env && env.PORT != null ? String(env.PORT).trim() : '';
  if (ham === '') return VARSAYILAN_PORT;
  const sayi = /^\d+$/.test(ham) ? Number(ham) : null;
  if (Number(ham) === YASAK_PORT) {
    throw new Error(`port ${YASAK_PORT} yasak (PORT=${ham}); ${VARSAYILAN_PORT} ya da üstünü kullan`);
  }
  return sayi === null ? ham : sayi;
}

/** `portCoz`; yasak portta mesajı stderr'e yazar ve süreci 1 ile kapatır. */
function portCozVeyaCik(env, proc = process) {
  try {
    return portCoz(env);
  } catch (e) {
    proc.stderr.write(`${e.message}\n`);
    proc.exit(1);
    return null;
  }
}

module.exports = { YASAK_PORT, VARSAYILAN_PORT, portCoz, portCozVeyaCik };
