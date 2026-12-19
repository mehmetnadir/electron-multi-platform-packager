'use strict';
// srv21 /opt/webz-derle/webz-derle.cjs paketinin girişi (19.12: tarif yazılı değildi, elle yama birikiyordu).
// Paketle (bağımlılık kurmadan; book-update'teki tsx'in esbuild'i):
//   esbuild src/webz-v2/paket-giris.js --bundle --platform=node --format=cjs --outfile=webz-derle.cjs
// d89d7de'de aynı tarif srv21 referansıyla fark 0 satır verdi (yorumdaki mutlak yol hariç).
const { ana } = require('./webz-derle.js');

require('dns').setDefaultResultOrder('ipv4first');
ana(process.argv.slice(2)).then((k) => process.exit(k), (e) => {
  console.error(`HATA: ${e.message}`);
  process.exit(1);
});
