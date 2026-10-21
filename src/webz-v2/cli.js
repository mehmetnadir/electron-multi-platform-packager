'use strict';

/**
 * `webz-v2 <komut> [...]` — Web-Z v2 üretim CLI dispatcher'ı. Şimdilik yalnız `kaynak`
 * (İşlev 1, adım 1: SET kaynağını çöz + doğrula + manifest). İleride motor/webp/yükleme/
 * çevirme adımları eklenince buraya ayrı komut olarak girer (webz-v2-sozlesmesi.md İşlevler).
 *
 * Kullanım: `node src/webz-v2/cli.js kaynak --set 59835 --kuru`
 */

const path = require('path');
const { spawnSync } = require('child_process');

const KOMUTLAR = Object.freeze({
  kaynak: path.join(__dirname, 'kaynak.js'),
  derle: path.join(__dirname, 'derle.js'),
  'r2-derle': path.join(__dirname, 'webz-derle.js'),
});

function calistir(argv) {
  const [komut, ...rest] = argv;
  const dosya = KOMUTLAR[komut];
  if (!dosya) {
    return {
      kod: 2,
      hata: `kullanım: webz-v2 <${Object.keys(KOMUTLAR).join('|')}> [...]`,
    };
  }
  const r = spawnSync(process.execPath, [dosya, ...rest], { stdio: 'inherit' });
  return { kod: r.status == null ? 1 : r.status };
}

module.exports = { KOMUTLAR, calistir };

if (require.main === module) {
  const r = calistir(process.argv.slice(2));
  if (r.hata) console.error(r.hata);
  process.exit(r.kod);
}
