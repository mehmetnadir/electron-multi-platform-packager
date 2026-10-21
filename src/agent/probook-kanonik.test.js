'use strict';
/**
 * probook-kanonik.js — (1) Mac eşleyici tetikleyicisi, (2) merkez damgası okuma + sapma kapısı,
 * (3) /result özetinde `guncel` → `kanonik-sapma`. Dosya sistemi yalnız geçici dizinde; ssh/rsync yok.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const K = require('./probook-kanonik');

const MOTOR = '43e23fce2b7009474555a77.js';
const sha12 = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 12);

function ortam(motor = 'MOTOR-v2', kabuk = '1.13.14') {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'probook-kanonik-'));
  fs.writeFileSync(path.join(kok, MOTOR), motor);
  fs.writeFileSync(path.join(kok, 'kanonik.json'), JSON.stringify({ sha12: sha12(motor), surum: '2026.10.21.4' }));
  fs.writeFileSync(path.join(kok, 'kabuk.json'), JSON.stringify({ surum: kabuk, dizin: kabuk }));
  const env = {
    EMPP_MOTOR_KANONIK: path.join(kok, 'kanonik.json'),
    EMPP_KABUK_KANONIK: path.join(kok, 'kabuk.json'),
    EMPP_MERKEZ_KANONIK_DAMGA: path.join(kok, 'merkez-kanonik.json'),
  };
  const damgaYaz = (o) => fs.writeFileSync(env.EMPP_MERKEZ_KANONIK_DAMGA, JSON.stringify(o));
  return { kok, env, damgaYaz, motorSha: sha12(motor) };
}

// ---------------------------------------------------------------------------
// 1. Eşleyici tetikleyicisi
// ---------------------------------------------------------------------------

function casusSpawn() {
  const cagrilar = [];
  const impl = (cmd, args, opts) => {
    cagrilar.push({ cmd, args, opts });
    return { on() {}, unref() {} };
  };
  return { impl, cagrilar };
}

test('esleyiciKur: yalnız macOS + uzak ProBook + kapatılmamışsa kurulur (aksi null)', () => {
  const kur = (env, platform = 'darwin', host = 'etapadmin@100.73.161.76') => K.esleyiciKur({
    env, platform, host, betik: '/x/kanonik-esle.sh', spawnImpl: casusSpawn().impl,
  });
  assert.equal(typeof kur({}), 'function', 'kod varsayılanı AÇIK');
  assert.equal(kur({}, 'linux'), null, 'ProBook kendisi / Linux: eşitleme yok');
  assert.equal(kur({}, 'test'), null, 'test süreci: ssh yok');
  assert.equal(kur({ PROBOOK_HOST: 'yerel' }), null, 'PROBOOK_HOST=yerel (ProBook ajanı) kendine eşlemez');
  assert.equal(kur({ EMPP_PROBOOK_KANONIK_ESITLE: '0' }), null, 'acil kapatma');
  assert.equal(kur({}, 'darwin', ''), null);
});

test('esleyiciKur: betiği --host ile detached koşturur, 60 sn kısar, "başlıyor" satırı basmaz (nabız şişirmez)', () => {
  const s = casusSpawn();
  const loglar = [];
  let t = 1000;
  const tetikle = K.esleyiciKur({
    env: {}, platform: 'darwin', host: 'etapadmin@100.73.161.76', betik: '/x/kanonik-esle.sh',
    spawnImpl: s.impl, saat: () => t, log: (m) => loglar.push(m),
  });
  assert.equal(tetikle('nabız'), true);
  assert.deepEqual(s.cagrilar[0].args, ['/x/kanonik-esle.sh', '--host', 'etapadmin@100.73.161.76']);
  assert.equal(s.cagrilar[0].cmd, 'bash');
  assert.equal(s.cagrilar[0].opts.detached, true);
  assert.equal(tetikle('nabız'), false, '60 sn içinde ikinci tetik yok');
  t += 59000;
  assert.equal(tetikle('nabız'), false);
  t += 2000;
  assert.equal(tetikle('nabız'), true, '60 sn sonra yeniden');
  assert.equal(s.cagrilar.length, 2);
  assert.deepEqual(loglar, [], 'sessiz: agent.log her dakika şişmez');
});

test('esleyiciKur: EMPP_PROBOOK_KANONIK_ESITLE=kuru → betik --kuru ile koşar', () => {
  const s = casusSpawn();
  const tetikle = K.esleyiciKur({
    env: { EMPP_PROBOOK_KANONIK_ESITLE: 'kuru' }, platform: 'darwin', host: 'h', betik: '/b.sh', spawnImpl: s.impl,
  });
  tetikle('nabız');
  assert.deepEqual(s.cagrilar[0].args, ['/b.sh', '--host', 'h', '--kuru']);
});

test('esleyiciKur: başlatma hatası log\'a düşer, fırlatmaz', () => {
  const loglar = [];
  const tetikle = K.esleyiciKur({
    env: {}, platform: 'darwin', host: 'h', betik: '/b.sh', log: (m) => loglar.push(m),
    spawnImpl: () => { throw new Error('ENOENT bash'); },
  });
  assert.equal(tetikle('nabız'), false);
  assert.match(loglar[0], /kanonik eşleme başlatılamadı: ENOENT bash/);
});

// ---------------------------------------------------------------------------
// 2. Damga okuma + sapma kapısı (ProBook tarafı)
// ---------------------------------------------------------------------------

test('damgaOku: geçerli damga; bozuk / yok / boş → null (asla fırlatmaz)', () => {
  const o = ortam();
  assert.equal(K.damgaOku(o.env), null, 'dosya yok');
  o.damgaYaz({ motorSha12: o.motorSha, motorImza: `${o.motorSha}+aaaaaaaaaaaa`, kabukSurum: '1.13.14', zaman: 'z' });
  assert.deepEqual(K.damgaOku(o.env), { motorSha12: o.motorSha, motorImza: `${o.motorSha}+aaaaaaaaaaaa`, kabukSurum: '1.13.14' });
  o.damgaYaz({ motorSha12: o.motorSha });
  assert.deepEqual(K.damgaOku(o.env), { motorSha12: o.motorSha, motorImza: o.motorSha, kabukSurum: null }, 'eşliksiz: imza = sha12');
  o.damgaYaz({ kabukSurum: '1.13.14' });
  assert.deepEqual(K.damgaOku(o.env), { motorSha12: null, motorImza: null, kabukSurum: '1.13.14' }, 'yalnız kabuk');
  o.damgaYaz({ motorSha12: 'kisa' });
  assert.equal(K.damgaOku(o.env), null, 'sha12 biçimi bozuk');
  fs.writeFileSync(o.env.EMPP_MERKEZ_KANONIK_DAMGA, '{bozuk');
  assert.equal(K.damgaOku(o.env), null);
});

test('yerelDurum: doğrulanmış motor imzası + kabuk sürümü; bozuk motor → null', () => {
  const o = ortam();
  assert.deepEqual(K.yerelDurum(o.env), { motorImza: o.motorSha, kabukSurum: '1.13.14' });
  fs.writeFileSync(path.join(o.kok, MOTOR), 'BOZULDU');
  assert.deepEqual(K.yerelDurum(o.env), { motorImza: null, kabukSurum: '1.13.14' }, 'hash tutmaz → doğrulanamadı');
});

test('sapmaHesapla: damga yok → null; motor/kabuk farkı ayrı ayrı; doğrulanamayan yerel = sapma', () => {
  const d = { motorSha12: 'a'.repeat(12), motorImza: 'a'.repeat(12), kabukSurum: '1.13.14' };
  assert.equal(K.sapmaHesapla(null, { motorImza: 'x', kabukSurum: 'y' }), null);
  assert.equal(K.sapmaHesapla(d, { motorImza: 'a'.repeat(12), kabukSurum: '1.13.14' }), null);
  const m = K.sapmaHesapla(d, { motorImza: 'b'.repeat(12), kabukSurum: '1.13.14' });
  assert.deepEqual([m.motor, m.kabuk], [true, false]);
  assert.match(m.ozet, /motor \(merkez a{12} ≠ yerel b{12}\)/);
  const k = K.sapmaHesapla(d, { motorImza: 'a'.repeat(12), kabukSurum: '1.13.3' });
  assert.deepEqual([k.motor, k.kabuk], [false, true]);
  const yok = K.sapmaHesapla(d, { motorImza: null, kabukSurum: null });
  assert.deepEqual([yok.motor, yok.kabuk], [true, true]);
  assert.match(yok.ozet, /doğrulanamadı/);
  // damgada olmayan bileşen kıyaslanmaz
  assert.equal(K.sapmaHesapla({ motorSha12: null, motorImza: null, kabukSurum: '1.13.14' }, { motorImza: null, kabukSurum: '1.13.14' }), null);
});

test('sapmaDurumu: damga yoksa null (Mac); eski yerel kanonik → sapma; eşitleyince kalkar; 15 sn önbellek; kapatma', () => {
  const o = ortam();
  let t = 0;
  const oku = K.sapmaDurumu({ env: o.env, saat: () => t });
  assert.equal(oku(), null, 'damga yok → iş alınır (Mac davranışı)');
  t += 20000;
  o.damgaYaz({ motorSha12: 'f'.repeat(12), motorImza: 'f'.repeat(12), kabukSurum: '1.13.14' }); // merkez yeni, yerel eski
  const s = oku();
  assert.equal(s.motor, true);
  assert.equal(s.kabuk, false);
  // eşitlendi (yerel merkeze geldi) ama önbellek 15 sn
  o.damgaYaz({ motorSha12: o.motorSha, motorImza: o.motorSha, kabukSurum: '1.13.14' });
  t += 5000;
  assert.equal(oku().motor, true, 'önbellek: 15 sn dolmadı');
  t += 11000;
  assert.equal(oku(), null, 'eşit → kalktı');
  // kapatma anahtarı
  o.damgaYaz({ motorSha12: 'e'.repeat(12), motorImza: 'e'.repeat(12), kabukSurum: '1.13.14' });
  t += 20000;
  const kapali = K.sapmaDurumu({ env: { ...o.env, EMPP_KANONIK_SAPMA_DURDUR: '0' }, saat: () => t });
  assert.equal(kapali(), null);
});

// ---------------------------------------------------------------------------
// 3. /result özeti
// ---------------------------------------------------------------------------

const DAMGA = { motorSha12: '937f3eb196e2', motorImza: '937f3eb196e2', kabukSurum: '1.13.14' };

test('ozeteUygula: paket motoru merkezden farklı + durum guncel → kanonik-sapma (sha12 gerçek kalır)', () => {
  const girdi = { motorSha12: '769fcd46469b', motorDurum: 'guncel', kabukSurum: '1.13.14', kabukDurum: 'guncel' };
  const c = K.ozeteUygula(girdi, DAMGA);
  assert.equal(c.motorDurum, 'kanonik-sapma');
  assert.equal(c.motorSha12, '769fcd46469b', 'DB gerçek motoru görür');
  assert.equal(c.kabukDurum, 'guncel', 'kabuk merkezle aynı → dokunulmaz');
  assert.equal(girdi.motorDurum, 'guncel', 'girdi mutasyona uğramaz');
  assert.equal(K.SAPMA_DURUMU.length <= 32, true, 'sunucu sütunu VARCHAR(32)');
});

test('ozeteUygula: kabuk farkı; merkezle aynı motor guncel kalır; diğer durumlar ve damgasız girdi aynen', () => {
  assert.equal(K.ozeteUygula({ motorSha12: DAMGA.motorSha12, motorDurum: 'guncel' }, DAMGA).motorDurum, 'guncel');
  assert.equal(K.ozeteUygula({ kabukSurum: '1.13.3', kabukDurum: 'guncel' }, DAMGA).kabukDurum, 'kanonik-sapma');
  for (const d of ['bilinmiyor', 'karisik', 'hata', 'motor-yok', 'eski', null]) {
    assert.equal(K.ozeteUygula({ motorSha12: '769fcd46469b', motorDurum: d }, DAMGA).motorDurum, d, `${d} dokunulmaz`);
  }
  const ozet = { motorSha12: '769fcd46469b', motorDurum: 'guncel' };
  assert.equal(K.ozeteUygula(ozet, null), ozet, 'damga yok (Mac): aynı nesne');
  assert.equal(K.ozeteUygula(null, DAMGA), null);
  assert.equal(K.ozeteUygula({ motorSha12: null, motorDurum: 'guncel' }, DAMGA).motorDurum, 'guncel', 'sha12 yoksa kıyas yok');
  assert.equal(K.ozeteUygula({ motorSha12: '769fcd46469b', motorDurum: 'guncel' }, { motorSha12: null, kabukSurum: '1.13.14' }).motorDurum,
    'guncel', 'damgada motor yoksa kıyas yok');
});
