'use strict';

/**
 * G İSTEMCİSİ USER-AGENT TESTLERİ (21.10).
 *
 * Cloudflare ölçümü: G istemcisi User-Agent göndermiyordu (düz `https.get`), sahadaki
 * Windows / Pardus / Mac istemcileri ayrılamıyordu. Sözleşme:
 *   `User-Agent: empp-g/<paket sürümü> (<process.platform>; <process.arch>; set <setId>)`
 * Kişisel veri, makine adı, kullanıcı adı YOK. Ağ ve fs GERÇEK (yerel HTTP sunucusu).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');

const kg = require('./kitap-guncelleyici');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const ACIK = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const imzala = (b) => crypto.sign(null, Buffer.from(b), privateKey).toString('base64');
const SET_ID = '9001';
const PAKET_SURUMU = '2.0.18';

function gecici(ad) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'empp-ua-' + ad + '-'));
}

/** Yerel HTTP sunucusu: her isteğin yolunu ve User-Agent başlığını kaydeder. */
async function sunucu() {
  const kayit = [];
  let rotalar = {};
  const s = http.createServer((istek, yanit) => {
    const yol = decodeURI(istek.url.split('?')[0]);
    kayit.push({ yol, ua: istek.headers['user-agent'] });
    const r = rotalar[yol];
    if (r == null) { yanit.statusCode = 404; yanit.end('yok'); return; }
    yanit.statusCode = 200;
    yanit.end(r);
  });
  await new Promise((c) => s.listen(0, '127.0.0.1', c));
  return {
    taban: 'http://127.0.0.1:' + s.address().port,
    kayit,
    rotaKur: (r) => { rotalar = r; },
    kapat: () => new Promise((c) => s.close(c)),
  };
}

/** Kabuk (index.html) + kitap ekleme (arşiv) içeren imzalı G yayını. */
function yayinKur(s) {
  const z = new AdmZip();
  z.addFile('index.html', Buffer.from('<html>book7</html>'));
  const arsiv = z.toBuffer();
  const kabuk = Buffer.from('<html>MENU: book7</html>');
  const manifest = Buffer.from(JSON.stringify({
    kanal: 'G', setKimligi: SET_ID, surum: '2.0.19',
    kabuk: [{ yol: 'index.html', sha256: kg.sha256(kabuk), boyut: kabuk.length }],
    kitaplar: [{
      dizin: 'book7', durum: 'ekle', kaynak: s.taban + '/arsiv/book7.zip',
      sha256: kg.sha256(arsiv), boyut: arsiv.length,
    }],
  }));
  const k = '/set/' + SET_ID;
  s.rotaKur({
    [k + '/surum.json']: Buffer.from(JSON.stringify({ surum: '2.0.19' })),
    [k + '/manifest.json']: manifest,
    [k + '/manifest.json' + kg.IMZA_UZANTI]: Buffer.from(imzala(manifest)),
    [k + '/dosya/index.html']: kabuk,
    '/arsiv/book7.zip': arsiv,
  });
}

function paketKur(kok) {
  fs.mkdirSync(kok, { recursive: true });
  fs.writeFileSync(path.join(kok, 'index.html'), '<html>MENU: bos</html>');
  fs.writeFileSync(path.join(kok, 'package.json'), JSON.stringify({ version: PAKET_SURUMU }));
  return kok;
}

const SET = () => ({ setKimligi: SET_ID, imza: { alg: 'ed25519', acikAnahtar: ACIK } });
const beklenen = (platform = process.platform, arch = process.arch) =>
  `empp-g/${PAKET_SURUMU} (${platform}; ${arch}; set ${SET_ID})`;

/** `process.platform` taklidi (yalnız UA alanı için; kip seçimi bu testte yok). */
async function platformIle(deger, fn) {
  const onceki = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: deger, configurable: true });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', onceki); }
}

/** Beş istek türü (surum, manifest, imza, dosya, arşiv) de kayıtta ve hepsi `ua` taşıyor. */
function hepsiUaTasir(kayit, ua) {
  const turler = {
    surum: /\/surum\.json$/, manifest: /\/manifest\.json$/, imza: /\/manifest\.json\.sig$/,
    dosya: /\/dosya\//, arsiv: /\/arsiv\/book7\.zip$/,
  };
  for (const [ad, re] of Object.entries(turler)) {
    assert.ok(kayit.some((k) => re.test(k.yol)), `${ad} isteği yapılmadı`);
  }
  for (const k of kayit) assert.equal(k.ua, ua, `User-Agent yanlış: ${k.yol}`);
}

/* ----------------------------------------------------------------- biçim */

test('kullaniciAjani: biçim empp-g/<sürüm> (<platform>; <arch>; set <setId>)', () => {
  assert.equal(kg.kullaniciAjani({ surum: '2.0.18', setKimligi: '72378', platform: 'win32',
    arch: 'x64' }), 'empp-g/2.0.18 (win32; x64; set 72378)');
  assert.equal(kg.kullaniciAjani({ surum: '1.4.0', setKimligi: 81902, platform: 'darwin',
    arch: 'arm64' }), 'empp-g/1.4.0 (darwin; arm64; set 81902)');
  assert.equal(kg.kullaniciAjani({ surum: '2.81.1', setKimligi: '69522', platform: 'linux',
    arch: 'x64' }), 'empp-g/2.81.1 (linux; x64; set 69522)');
});

test('kullaniciAjani: platform ve arch varsayılanı process.platform / process.arch', async () => {
  const ua = kg.kullaniciAjani({ surum: '2.0.18', setKimligi: '72378' });
  assert.equal(ua, `empp-g/2.0.18 (${process.platform}; ${process.arch}; set 72378)`);
  // Değer çağrı anında okunur (sabit kodlanmış platform yok).
  for (const p of ['win32', 'darwin', 'linux']) {
    await platformIle(p, () => {
      assert.equal(kg.kullaniciAjani({ surum: '1', setKimligi: '2' }),
        `empp-g/1 (${p}; ${process.arch}; set 2)`);
    });
  }
});

test('kullaniciAjani: kişisel veri yok; başlık enjeksiyonu ve boş değer arınır', () => {
  const ua = kg.kullaniciAjani({ surum: '2.0.18', setKimligi: '72378' });
  const ad = os.hostname();
  if (ad.length >= 3) assert.ok(!ua.includes(ad), 'makine adı UA\'ya girmez');
  let kullanici = '';
  try { kullanici = os.userInfo().username; } catch (e) { kullanici = ''; }
  if (kullanici.length >= 3) assert.ok(!ua.includes(kullanici), 'kullanıcı adı UA\'ya girmez');
  assert.equal(kg.kullaniciAjani({ surum: '1.0\r\nX-Kotu: 1', setKimligi: '7 2/3',
    platform: 'win32', arch: 'x64' }), 'empp-g/1.0X-Kotu1 (win32; x64; set 723)');
  assert.equal(kg.kullaniciAjani({ surum: null, setKimligi: '', platform: '', arch: '' }),
    'empp-g/bilinmiyor (bilinmiyor; bilinmiyor; set yok)');
  assert.ok(kg.kullaniciAjani({ surum: 'x'.repeat(500), setKimligi: '1' }).length < 140);
});

/* ------------------------------------------------- varsayılan getiriciler */

test('varsayilanGetir: ua verilince User-Agent gider; verilmezse eski davranış', async () => {
  const s = await sunucu();
  s.rotaKur({ '/a.json': Buffer.from('{}') });
  try {
    const ua = kg.kullaniciAjani({ surum: '2.0.18', setKimligi: '72378' });
    const y = await kg.varsayilanGetir(s.taban + '/a.json', { zamanAsimi: 4000, ua });
    assert.equal(y.durum, 200);
    await kg.varsayilanGetir(s.taban + '/a.json', { zamanAsimi: 4000 });
    assert.equal(s.kayit[0].ua, ua);
    assert.equal(s.kayit[1].ua, undefined, 'ua yoksa başlık eklenmez (araçlar değişmez)');
  } finally { await s.kapat(); }
});

test('varsayilanArsiviIndir: ua verilince User-Agent başlığı gider; arşiv yine diske iner',
  async () => {
    const s = await sunucu();
    const veri = Buffer.from('arsiv-verisi');
    s.rotaKur({ '/k.zip': veri });
    const d = gecici('arsiv');
    try {
      const ua = kg.kullaniciAjani({ surum: '2.0.18', setKimligi: '72378' });
      const y = await kg.varsayilanArsiviIndir(s.taban + '/k.zip', path.join(d, 'a'),
        { zamanAsimi: 4000, ua });
      assert.equal(y.durum, 200);
      assert.equal(y.ozet, kg.sha256(veri));
      assert.ok(fs.readFileSync(path.join(d, 'a')).equals(veri));
      await kg.varsayilanArsiviIndir(s.taban + '/k.zip', path.join(d, 'b'), { zamanAsimi: 4000 });
      assert.equal(s.kayit[0].ua, ua);
      assert.equal(s.kayit[1].ua, undefined);
    } finally { await s.kapat(); }
  });

test('istekSecenekleri: boş ua başlık eklemez', () => {
  assert.deepEqual(kg.istekSecenekleri(5000, ''), { timeout: 5000 });
  assert.deepEqual(kg.istekSecenekleri(5000, 'empp-g/1 (linux; x64; set 1)'),
    { timeout: 5000, headers: { 'User-Agent': 'empp-g/1 (linux; x64; set 1)' } });
});

/* ----------------------------------------------- uçtan uca: istemci akışı */

test('E2E yerinde (Windows kipi): surum/manifest/imza/dosya/arşiv isteklerinin HEPSİ UA taşır',
  async () => {
    const s = await sunucu();
    yayinKur(s);
    const kok = paketKur(path.join(gecici('yerinde'), 'app'));
    try {
      const r = await kg.guncellemeyiCalistir({ taban: s.taban, set: SET(), kok,
        zamanAsimi: 5000 });
      assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
      assert.deepEqual(r.eklenen, ['book7']);
      hepsiUaTasir(s.kayit, beklenen());
    } finally { await s.kapat(); }
  });

test('E2E örtü (mac/Pardus kipi): kitap arşivi ve kabuk isteklerinin HEPSİ UA taşır', async () => {
  const s = await sunucu();
  yayinKur(s);
  const kok = paketKur(path.join(gecici('ortu'), 'resources', 'app.asar'));
  const ortuKoku = path.join(path.dirname(kok), 'empp-guncelleme');
  try {
    const r = await kg.guncellemeyiCalistir({
      taban: s.taban, set: SET(), kok, ortuKoku, zamanAsimi: 5000,
    });
    assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
    hepsiUaTasir(s.kayit, beklenen());
  } finally { await s.kapat(); }
});

test('E2E platform alanı: win32 taklidinde UA (win32; …) — getir ve arşiv çağrısı ikisi de',
  async () => {
    const s = await sunucu();
    yayinKur(s);
    const kok = paketKur(path.join(gecici('win'), 'app'));
    try {
      await platformIle('win32', async () => {
        const r = await kg.guncellemeyiCalistir({ taban: s.taban, set: SET(), kok,
          zamanAsimi: 5000 });
        assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
      });
      hepsiUaTasir(s.kayit, beklenen('win32'));
    } finally { await s.kapat(); }
  });

test('E2E: enjekte getir/arsiviIndir de aynı ua seçeneğini alır; package.json yoksa bilinmiyor',
  async () => {
    const s = await sunucu();
    yayinKur(s);
    const kok = paketKur(path.join(gecici('enjekte'), 'app'));
    fs.renameSync(path.join(kok, 'package.json'), path.join(kok, 'package.yok'));
    const gelen = [];
    try {
      const r = await kg.guncellemeyiCalistir({
        taban: s.taban, set: SET(), kok, zamanAsimi: 5000,
        getir: (a, o) => { gelen.push(['getir', o.ua]); return kg.varsayilanGetir(a, o); },
        arsiviIndir: (a, h, o) => {
          gelen.push(['arsiv', o.ua]); return kg.varsayilanArsiviIndir(a, h, o);
        },
      });
      assert.equal(r.durum, 'guncellendi', JSON.stringify(r));
      const ua = `empp-g/bilinmiyor (${process.platform}; ${process.arch}; set ${SET_ID})`;
      assert.ok(gelen.some((g) => g[0] === 'arsiv'), 'arşiv indirildi');
      for (const g of gelen) assert.equal(g[1], ua, g[0]);
    } finally { await s.kapat(); }
  });

test('E2E: surum.json alınamasa da tek istek UA taşır; istisna sızmaz', async () => {
  const s = await sunucu();
  const kok = paketKur(path.join(gecici('404'), 'app'));
  try {
    const r = await kg.guncellemeyiCalistir({ taban: s.taban, set: SET(), kok, zamanAsimi: 5000 });
    assert.match(r.sebep, /^surum-alinamadi/);
    assert.equal(s.kayit.length, 1);
    assert.equal(s.kayit[0].ua, beklenen());
  } finally { await s.kapat(); }
});
