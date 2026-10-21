'use strict';

/**
 * G KÖPRÜSÜ (fs-shim, renderer) TESTLERİ — 2026-10-21.
 *
 * Sahadaki ESKİ ana süreç G güncellemesini indirir ama yeni durumu ancak sonraki açılışta sunar.
 * G kabuğuyla gelen bu shim yeni durumu görünce uygulamayı yeniden başlatır ve aynı sayfaya döner.
 * Kurallar ana süreçteki canlı yenilemeyle AYNI (eşlik testi aşağıda: aynı girdiler → aynı karar).
 *
 * DİSİPLİN: örtü GERÇEK (gerçek imzalı manifest, gerçek HTTP 127.0.0.1, gerçek geçici dizin);
 * "eski istemci" = paketteki G modülünün `canliYenilemeyiBaslat`'sız kopyası. Süreç başlatma
 * (spawn) ve saat enjekte edilir; DOM küçük sahtedir (canli-sahte.yardimci).
 */

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const nodeUrl = require('node:url');

const shim = require('./fs-shim');
const kg = require('../../runtime/kitap-guncelleyici');
const Y = require('../../runtime/kitap-guncelleyici-ortu.yardimci');
const { sahteSaat, sahteRenderer, rozet, rozetMetni, rozetDugme } = require('../../runtime/canli-sahte.yardimci');

const { publicKey: ACIK_K, privateKey: OZEL } = crypto.generateKeyPairSync('ed25519');
const ACIK = ACIK_K.export({ type: 'spki', format: 'der' }).toString('base64');
const imzala = (b) => crypto.sign(null, Buffer.from(b), OZEL).toString('base64');
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `g-kopru-${ad}-`));
const sessiz = () => {};
const MOTOR = 'book1/43e23fce2b7009474555a77.js';
const KG_YOLU = path.resolve(__dirname, '../../runtime/kitap-guncelleyici.js');

/* ------------------------------------------------------------- gerçek örtü */

/**
 * Paket: `<kurulum>/resources/app.asar` (dizin) + G modülü (eski ya da yeni istemci) + çalıştırılabilir
 * ikili `<kurulum>/kitap`. `o.kurulum`: kurulum dizini (AppImage bağlaması taklidi).
 */
function paketKur(o = {}) {
  const kurulum = o.kurulum || tmp('kurulum');
  const kok = path.join(kurulum, 'resources', 'app.asar');
  const dosyalar = {
    'index.html': '<html>MENU</html>', 'book1/index.html': '<html>kitap1</html>',
    [MOTOR]: '/* motor v1 */', 'main.js': 'app.whenReady()',
  };
  for (const [y, v] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, y)), { recursive: true });
    fs.writeFileSync(path.join(kok, y), v);
  }
  const set = { sema: 2, setKimligi: '7201', taban: '', imza: { alg: 'ed25519', acikAnahtar: ACIK } };
  fs.writeFileSync(path.join(kok, 'empp-set.json'), JSON.stringify(set));
  // ESKİ istemci: aynı modül, canlı yenilemesiz (sahadaki 26.09–20.10 paketleri).
  fs.writeFileSync(path.join(kok, 'empp-set-guncelleyici.js'), o.yeni
    ? `module.exports = require(${JSON.stringify(KG_YOLU)});\n`
    : `const m = Object.assign({}, require(${JSON.stringify(KG_YOLU)}));\n`
      + 'delete m.canliYenilemeyiBaslat;\nmodule.exports = m;\n');
  const ikili = path.join(kurulum, 'kitap');
  fs.writeFileSync(ikili, '#!/bin/sh\n', { mode: 0o755 });
  return { kok, set, ikili, ortuKoku: o.ortuKoku || path.join(path.dirname(kok), 'empp-guncelleme') };
}

async function sunucu(rotalar) {
  const s = http.createServer((istek, yanit) => {
    const r = rotalar[decodeURIComponent(istek.url.split('?')[0])];
    if (r == null) { yanit.statusCode = 404; yanit.end('yok'); return; }
    yanit.end(Buffer.isBuffer(r) ? r : Buffer.from(typeof r === 'string' ? r : JSON.stringify(r)));
  });
  await new Promise((c) => s.listen(0, '127.0.0.1', c));
  return { taban: 'http://127.0.0.1:' + s.address().port, kapat: () => new Promise((c) => s.close(c)) };
}

/** Eski ana sürecin yaptığı: güncellemeyi örtüye uygular (oturum ortasında). */
async function uygula(p, surum, motor, manifestEk) {
  const son = await Y.sunucuKurVeYayinla(sunucu, (taban) => Y.yayinRotalari({
    tabanUrl: taban, imzala, setKimligi: '7201', surum, kabuk: { [MOTOR]: motor }, manifestEk,
  }));
  try {
    const r = await kg.guncellemeyiCalistir({
      taban: son.taban, set: p.set, kok: p.kok, ortuKoku: p.ortuKoku, zamanAsimi: 5000, gunluk: sessiz,
    });
    assert.strictEqual(r.durum, 'guncellendi');
    return r;
  } finally { await son.kapat(); }
}

/** Köprü sahnesi: renderer + sahte spawn + sahte saat. */
function sahne(p, o = {}) {
  const saat = sahteSaat();
  const sayfa = o.sayfa || 'book1/index.html';
  const adres = nodeUrl.pathToFileURL(path.join(p.kok, sayfa.split('?')[0])).toString()
    + (sayfa.includes('?') ? sayfa.slice(sayfa.indexOf('?')) : '');
  const W = sahteRenderer(saat, { durum: o.durum, gizli: o.gizli, adres });
  if (o.ls) for (const [k, v] of Object.entries(o.ls)) W.localStorage.setItem(k, v);
  const baslatilan = [];
  const env = Object.assign({ EMPP_WORK_DIR: path.join(o.ud || tmp('ud'), 'work') }, o.env || {});
  const proc = {
    versions: { electron: '27.3.11' }, platform: o.platform || 'linux', env, pid: 4242, ppid: 4200,
    execPath: o.execPath || p.ikili || path.join(path.dirname(path.dirname(p.kok)), 'kitap'),
  };
  // Linux /proc zinciri (renderer → zygote → ana) sahtesi; öbür dosyalar gerçek fs.
  const procDosya = o.procDosya || {};
  const fsS = Object.assign(Object.create(fs), {
    readFileSync: (y, ...r) => (y in procDosya ? procDosya[y] : fs.readFileSync(y, ...r)),
    readlinkSync: (y, ...r) => { if (String(y).startsWith('/proc/')) throw new Error('ENOENT'); return fs.readlinkSync(y, ...r); },
  });
  // Sahte spawn. `o.spawnKip`: 'atar' (eşzamanlı istisna), 'pidsiz' (Node ENOENT: pid yok),
  // 'hata' (pid var, 'error' olayı test tetikler: `cocuk.hata(e)`), 'node-pidsiz' (GERÇEK
  // EventEmitter, pid yok, 'error' sonraki tikte — Node ChildProcess ENOENT davranışı).
  const cocuk = { dinleyici: {}, hata(e) { (cocuk.dinleyici.error || []).forEach((f) => f(e)); } };
  const kur = () => shim.gKopruKur({
    win: W, realRequire: require, realFs: fsS, pathMod: path, proc, kok: p.kok,
    subBook: sayfa.startsWith('book') ? sayfa.split('/')[0] : '',
    simdi: saat.simdi, zamanla: saat.zamanla, urlMod: nodeUrl,
    spawn: (bin, args, sec) => {
      if (o.spawnKip === 'atar') throw new Error('spawn EACCES');
      baslatilan.push({ bin, args, sec });
      if (o.spawnKip === 'node-pidsiz') {
        const ee = new EventEmitter();
        ee.unref = () => {};
        process.nextTick(() => ee.emit('error', Object.assign(new Error('spawn /bin/sh ENOENT'), { code: 'ENOENT' })));
        return ee;
      }
      const c = { unref() {}, on(ad, f) { (cocuk.dinleyici[ad] = cocuk.dinleyici[ad] || []).push(f); } };
      if (o.spawnKip !== 'pidsiz') c.pid = 5000 + baslatilan.length;
      return c;
    },
  });
  return { saat, W, baslatilan, proc, kur, cocuk };
}

/** Bir oturumun localStorage'ı → sonraki oturumun başlangıcı (aynı userData). */
const lsAl = (c) => Object.fromEntries(c.W.__yer.ls);
const gunlukOku = (kok) => {
  try { return fs.readFileSync(path.join(kok, 'empp-guncelleme.log'), 'utf8'); } catch (e) { return ''; }
};

const okuyucu = (ek = {}) => Object.assign({ page: { id: 11 }, module: { checkUpdates: {} } }, ek);

/* ================================================================== SAF */

test('gkKarar = ana süreç canliKarar (eşlik, 256 girdi)', () => {
  const alanlar = ['gizli', 'etkinlik', 'indirme', 'sonra', 'yeni', 'son'];
  for (let m = 0; m < 1 << alanlar.length; m++) {
    const b = (i) => !!(m & (1 << i));
    const g = { gizli: b(0), etkinlik: b(1), indirme: b(2), sonra: b(3), simdi: 100000,
      sonEtkilesim: b(5) ? (b(4) ? 95000 : 70000) : 0 };
    const ana = kg.canliKarar(Object.assign({ izleniyor: true, yenilendi: false }, g));
    assert.strictEqual(shim.gkKarar(Object.assign({ yapildi: false }, g)), ana, JSON.stringify(g));
  }
  assert.strictEqual(shim.gkKarar({ yapildi: true, gizli: true }), 'yok', 'döngü bekçisi');
});

/** Sayfaya video/ses öğesi ekler (oynuyor / duraklatılmış / bitmiş). */
function medyaEkle(W, tur, durum) {
  const el = W.document.createElement(tur);
  el.paused = durum !== 'oynuyor';
  el.ended = durum === 'bitti';
  W.document.body.appendChild(el);
  return el;
}

test('gkYokla = ana süreç rYokla (eşlik) — rozetin kendisi etkinlik sayılmaz', () => {
  const saat = sahteSaat();
  const durumlar = [okuyucu(), okuyucu({ activity: { selectedActivity: 1 } }),
    okuyucu({ module: { checkUpdates: { a: { status: 'START' } } } }), okuyucu({ page: { id: 3.5 } }), undefined];
  for (const d of durumlar) {
    const W = sahteRenderer(saat, { durum: d });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(shim.gkYokla(W))),
      JSON.parse(JSON.stringify(vm.runInContext(kg.rCagri(kg.rYokla), W))));
  }
  // Oynayan video / ses meşgul (iki yerde de); duraklatılmış ya da bitmiş meşgul değil.
  for (const [tur, durum, bekle] of [['video', 'oynuyor', true], ['audio', 'oynuyor', true],
    ['video', 'durdu', false], ['audio', 'bitti', false]]) {
    const W = sahteRenderer(saat, { durum: okuyucu() });
    medyaEkle(W, tur, durum);
    const r = shim.gkYokla(W);
    assert.strictEqual(r.etkinlik, bekle, `${tur} ${durum}`);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(r)),
      JSON.parse(JSON.stringify(vm.runInContext(kg.rCagri(kg.rYokla), W))), `eşlik ${tur} ${durum}`);
  }
  const W = sahteRenderer(saat, {});
  shim.gkRozet(W, true, () => {});
  rozet(W).setAttribute('role', 'dialog');
  assert.strictEqual(shim.gkYokla(W).etkinlik, false, 'kendi rozetimiz meşguliyet değil');
});

test('gkDonusAdresi: defaultPageNo = sıra + 1, öbür parametreler korunur, kök dışı null', () => {
  const kok = '/k/resources/app.asar';
  assert.strictEqual(shim.gkDonusAdresi(kok + '/book1/index.html', '?defaultPageNo=5&kapak=9', kok, path, 10),
    'book1/index.html?kapak=9&defaultPageNo=11');
  assert.strictEqual(shim.gkDonusAdresi(kok + '/book1/index.html', '', kok, path, null), 'book1/index.html');
  assert.strictEqual(shim.gkDonusAdresi(kok + '/index.html', '', kok, path, null), 'index.html');
  assert.strictEqual(shim.gkDonusAdresi('/baska/index.html', '', kok, path, 1), null);
});

test('gkIkili: AppImage bağlamasının İÇİNDEN koşuyorsa APPIMAGE, kurulu kopyada execPath', () => {
  const env = { APPIMAGE: '/home/u/İndirilenler/x.impark', APPDIR: '/tmp/.mount_xAbc' };
  assert.strictEqual(shim.gkIkili({ env, execPath: '/tmp/.mount_xAbc/kitap' }, path), env.APPIMAGE);
  assert.strictEqual(shim.gkIkili({ env, execPath: '/home/u/DijiTap/DijiTap/X/kitap' }, path),
    '/home/u/DijiTap/DijiTap/X/kitap', 'AppRun kurulu ikiliyi başlatır → bağlama dışı');
  assert.strictEqual(shim.gkIkili({ env: {}, execPath: '/a/kitap' }, path), '/a/kitap');
});

test('gkAnaArgv: /proc zinciri renderer → zygote → ana; ana süreç argv\'si (bayraklar korunur)', () => {
  const dosya = {
    '/proc/100/stat': '100 (kitap) S 90 1 1', '/proc/90/cmdline': '/a/kitap\0--type=zygote\0',
    '/proc/90/stat': '90 (kitap) S 80 1 1', '/proc/80/cmdline': '/a/kitap\0--user-data-dir=/u\0--no-sandbox\0',
  };
  const fsS = {
    readFileSync: (p) => { if (!(p in dosya)) throw new Error('ENOENT'); return dosya[p]; },
    readlinkSync: () => { throw new Error('yok'); },
  };
  assert.deepStrictEqual(shim.gkAnaArgv(fsS, 100, '/a/kitap'), ['--user-data-dir=/u', '--no-sandbox']);
  // Chromium setproctitle biçimi (ProBook 21.10 ölçümü): tek dizge, boşlukla birleşik, sonda tek NUL;
  // exe yolunda boşluk var; renderer'ın atası doğrudan ana süreç.
  const exe = '/home/u/DijiTap/DijiTap/Lingoland Grade 2 - Maarif Model/lingoland-grade-2---maarif-model';
  const pt = {
    '/proc/200/stat': '200 (lingoland-grade) S 150 1 1',
    '/proc/150/cmdline': exe + ' --remote-debugging-port=9431 --user-data-dir=/a b/c --no-sandbox\0',
  };
  const fsP = { readFileSync: (p) => { if (!(p in pt)) throw new Error('ENOENT'); return pt[p]; }, readlinkSync: () => exe };
  assert.deepStrictEqual(shim.gkAnaArgv(fsP, 200, exe), ['--remote-debugging-port=9431', '--user-data-dir=/a b/c', '--no-sandbox']);
  pt['/proc/150/cmdline'] = exe + ' --type=zygote\0';
  assert.deepStrictEqual(shim.gkAnaArgv(fsP, 200, exe), [], 'yardımcı süreç ana sayılmaz');
  pt['/proc/150/cmdline'] = exe + '\0';
  assert.deepStrictEqual(shim.gkAnaArgv(fsP, 200, exe), [], 'bayraksız ana süreç');
  assert.deepStrictEqual(shim.gkAnaArgv({ readFileSync: () => { throw new Error('x'); } }, 100, '/a/kitap'), [],
    '/proc yok (mac) → []');
  // gkAnaSurec ana süreç pid'ini de verir (yeni süreç onun çıkışını bekler).
  assert.deepStrictEqual(shim.gkAnaSurec(fsS, 100, '/a/kitap'), { pid: 80, argv: ['--user-data-dir=/u', '--no-sandbox'] });
  assert.deepStrictEqual(shim.gkAnaSurec({ readFileSync: () => { throw new Error('x'); } }, 100, '/a/kitap'),
    { pid: 0, argv: [] });
});

test('gkDonus: kayıt BİR KEZ okunur ve silinir; bayat / kitap sayfası / kötü adres gitmez; kök değişse de gider', () => {
  const kok = '/k/resources/app.asar';
  const W = sahteRenderer(sahteSaat(), {});
  const kayit = (d) => W.localStorage.setItem('empp-g-donus', JSON.stringify(Object.assign({ kok, zaman: 1000, adres: 'book1/index.html?defaultPageNo=12' }, d)));
  kayit({});
  const git = shim.gkDonus(W, W.localStorage, kok, path, nodeUrl, 5000, '');
  assert.strictEqual(git, nodeUrl.pathToFileURL(kok + '/book1/index.html').toString() + '?defaultPageNo=12');
  assert.deepStrictEqual(W.__yer.git, [git]);
  assert.strictEqual(W.localStorage.getItem('empp-g-donus'), null, 'okundu → silindi');
  assert.strictEqual(shim.gkDonus(W, W.localStorage, kok, path, nodeUrl, 5000, ''), null, 'ikinci okuma yok');
  const dene = (d, sb = '', t = 5000) => { kayit(d); const r = shim.gkDonus(W, W.localStorage, kok, path, nodeUrl, t, sb); assert.strictEqual(W.localStorage.getItem('empp-g-donus'), null); return r; };
  assert.strictEqual(dene({}, '', 1000 + 120000), null, 'bayat (2 dk)');
  // AppImage doğrudan koşu: kayıt eski bağlamanın kökünü taşır; adres kök-göreli → yeni kökte açılır.
  assert.strictEqual(dene({ kok: '/tmp/.mount_eski/resources/app.asar' }),
    nodeUrl.pathToFileURL(kok + '/book1/index.html').toString() + '?defaultPageNo=12', 'başka kök → yine gider');
  assert.strictEqual(dene({}, 'book1'), null, 'kitap sayfasında gidiş yok');
  assert.strictEqual(dene({ adres: '../x.html' }), null);
  assert.strictEqual(dene({ adres: 'http://kotu.invalid/' }), null);
  assert.strictEqual(dene({ adres: '/etc/passwd' }), null);
  assert.strictEqual(W.__yer.git.length, 2);
});

/* ============================================== köprü uçtan uca (gerçek örtü) */

test('yeni istemci varsa köprü HİÇ çalışmaz', async () => {
  const p = paketKur({ yeni: true });
  const c = sahne(p, { durum: okuyucu() });
  const d = c.kur();
  assert.strictEqual(d.durum, 'yeni-istemci');
  await uygula(p, '2.0.40', '/* motor YENI */');
  await c.saat.ilerle(30000);
  assert.strictEqual(c.baslatilan.length, 0);
});

test('eski istemci, boş kullanıcı: yeni örtü → yeniden başlat (sh: eski pid çıkınca exec ikili argv), sayfa kaydı, pencere kapanır', async () => {
  const p = paketKur();
  const exe = path.join(path.dirname(path.dirname(p.kok)), 'kitap');
  const c = sahne(p, { durum: okuyucu(), sayfa: 'book1/index.html?defaultPageNo=5', env: {
    EMPP_G_ORTU_KOKU_ETKIN: p.ortuKoku, EMPP_G_ORTU_SURUM_ETKIN: '2.0.30', DISPLAY: ':0',
  }, procDosya: {
    '/proc/4242/stat': '4242 (kitap) S 4200 1 1', '/proc/4200/cmdline': exe + ' --type=zygote\0',
    '/proc/4200/stat': '4200 (kitap) S 4100 1 1', '/proc/4100/cmdline': exe + ' --user-data-dir=/u --no-sandbox\0',
  } });
  const d = c.kur();
  assert.strictEqual(d.durum, 'izliyor');
  await c.saat.ilerle(5000);
  assert.strictEqual(c.baslatilan.length, 0, 'örtü yokken bir şey olmaz');
  await uygula(p, '2.0.41', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.strictEqual(d.durum, 'yeniden-basladi');
  assert.strictEqual(c.baslatilan.length, 1);
  const b = c.baslatilan[0];
  assert.strictEqual(b.bin, '/bin/sh');
  assert.deepStrictEqual(b.args, ['-c', shim.GK_BETIK, c.proc.execPath, '4100',
    path.join(p.ortuKoku, 'empp-guncelleme.log'), '--user-data-dir=/u', '--no-sandbox'],
  'aynı ikili + eski ana pid + günlük + ana sürecin bayrakları');
  assert.match(shim.GK_BETIK, /kill -0 "\$1"/, 'eski süreç kill -0 ile beklenir');
  assert.match(shim.GK_BETIK, /-lt 60 \]/, 'tavan 60 sn (D1)');
  assert.ok(!/sleep 2; exec/.test(shim.GK_BETIK), 'sabit 2 sn bekleme yok');
  assert.strictEqual(b.sec.detached, true);
  assert.strictEqual(b.sec.cwd, '/', 'AppImage bağlamasını canlı tutmaz');
  assert.ok(!Object.keys(b.sec.env).some((k) => k.startsWith('EMPP_G_ORTU_')), 'eski örtü işareti taşınmaz');
  assert.strictEqual(b.sec.env.DISPLAY, ':0', 'öbür ortam taşınır');
  assert.strictEqual(c.W.localStorage.getItem('empp-g-yb'), '2.0.41', 'döngü bekçisi (sabit anahtar) yazıldı');
  assert.strictEqual(c.W.localStorage.getItem('empp-g-yb-zaman'), String(c.saat.simdi()), 'hız sınırı anı yazıldı');
  assert.ok(![...c.W.__yer.ls.keys()].some((k) => k.includes(p.kok)), 'anahtarlara kök yolu girmez');
  const donus = JSON.parse(c.W.localStorage.getItem('empp-g-donus'));
  assert.strictEqual(donus.adres, 'book1/index.html?defaultPageNo=12', 'page.id 11 → sayfa 12');
  assert.strictEqual(c.W.__yer.kapat, 0);
  await c.saat.ilerle(300);
  assert.strictEqual(c.W.__yer.kapat, 1, 'pencere kapandı → main.js window-all-closed → app.quit');
  assert.match(gunlukOku(p.ortuKoku), /\[empp-g-kopru\] 2\.0\.41: yeniden başlatılıyor \(bos; book1\/index\.html\?defaultPageNo=12; ikili .*; eski ana pid 4100\)/,
    'karar örtü günlüğünde');
});

test('yeni süreç: kök sayfa kaydı okur, kitap sayfasına gider; kitap sayfasında döngü yok', async () => {
  const p = paketKur();
  await uygula(p, '2.0.42', '/* motor YENI */');
  const ls = {
    'empp-g-yb': '2.0.42',
  };
  // 1) kök sayfa (menü) — dönüş kaydı var
  const kokS = sahne(p, { sayfa: 'index.html', env: { EMPP_G_ORTU_SURUM_ETKIN: '2.0.42' }, ls });
  kokS.W.localStorage.setItem('empp-g-donus', JSON.stringify({ kok: p.kok, adres: 'book1/index.html?defaultPageNo=12', zaman: kokS.saat.simdi() - 4000 }));
  const d1 = kokS.kur();
  assert.strictEqual(d1.durum, 'donus');
  assert.match(kokS.W.__yer.git[0], /book1\/index\.html\?defaultPageNo=12$/);
  // 2) kitap sayfası — ana süreç yeni sürümü SUNUYOR (env) → hiçbir şey
  const kitap = sahne(p, { durum: okuyucu(), env: { EMPP_G_ORTU_SURUM_ETKIN: '2.0.42' }, ls });
  const d2 = kitap.kur();
  await kitap.saat.ilerle(600000 + 5000);
  assert.strictEqual(kitap.baslatilan.length, 0);
  assert.strictEqual(d2.durum, 'sure-doldu', '10 dk sonra yoklama durur');
  // 3) env gelmese bile (işaret yok) döngü bekçisi ikinci yeniden başlatmayı keser
  const kitap2 = sahne(p, { durum: okuyucu(), ls });
  const d3 = kitap2.kur();
  await kitap2.saat.ilerle(10000);
  assert.strictEqual(kitap2.baslatilan.length, 0);
  assert.strictEqual(d3.durum, 'yapildi');
});

test('meşgul (dokunma 5 sn önce): 10 sn geri sayımlı rozet "yeniden açılacak", sonra yeniden başlat', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu() });
  c.kur();
  await uygula(p, '2.0.43', '/* motor YENI */');
  await c.saat.ilerle(3000);
  c.W.__yer.dinleyici.pointerdown.forEach((f) => f({}));
  await c.saat.ilerle(2000);
  assert.strictEqual(rozetMetni(c.W), 'Kitap güncellendi, 10 sn içinde yeniden açılacak.');
  await c.saat.ilerle(9000);
  assert.strictEqual(c.baslatilan.length, 0);
  await c.saat.ilerle(1000);
  assert.strictEqual(c.baslatilan.length, 1);
});

test('açık etkinlik + Sonra: otomatik yeniden başlatma yok; Yenile → bir kez', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu({ interactionActivity: { selectedActivity: {} } }) });
  const d = c.kur();
  await uygula(p, '2.0.44', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.ok(rozet(c.W));
  rozetDugme(c.W, 2).click();
  await c.saat.ilerle(120000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(rozetMetni(c.W), 'Kitabın yeni sürümü hazır.');
  rozetDugme(c.W, 1).click();
  assert.strictEqual(c.baslatilan.length, 1);
  rozetDugme(c.W, 1).click();
  assert.strictEqual(c.baslatilan.length, 1, 'çift tık ikinci süreç açmaz');
  assert.strictEqual(d.durum, 'yeniden-basladi', 'ikinci tık durumu (ve günlüğü) bozmaz');
  assert.doesNotMatch(gunlukOku(p.ortuKoku), /yeniden başlatma YOK/, 'günlükte sahte "pencere açık kalır" yok');
  assert.ok(d.karar.includes('rozet:sonra') && d.karar.includes('rozet:simdi'));
});

test('gizli pencere: meşgul olsa da hemen yeniden başlatılır', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu({ activity: { selectedActivity: 1 } }), gizli: true });
  c.kur();
  await uygula(p, '2.0.45', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.strictEqual(c.baslatilan.length, 1);
  assert.deepStrictEqual(c.baslatilan[0].args.slice(5), ['--no-sandbox'], '/proc yok → AppRun gibi --no-sandbox');
  assert.strictEqual(c.baslatilan[0].args[3], '4200', '/proc yok → beklenen pid = renderer\'ın atası (ppid)');
});

test('İNDİR sürerken bekler; bitince yeniden başlatır', async () => {
  const p = paketKur();
  const durum = okuyucu({ module: { checkUpdates: { a: { status: 'START' } } } });
  const c = sahne(p, { durum });
  c.kur();
  await uygula(p, '2.0.46', '/* motor YENI */');
  await c.saat.ilerle(60000);
  assert.strictEqual(c.baslatilan.length, 0);
  durum.module.checkUpdates.a.status = 'END';
  await c.saat.ilerle(5000);
  assert.strictEqual(c.baslatilan.length, 1);
});

test('döngü bekçisi: aynı sürüm için ikinci yeniden başlatma yok', async () => {
  const p = paketKur();
  await uygula(p, '2.0.47', '/* motor YENI */');
  const c = sahne(p, { durum: okuyucu(), ls: { 'empp-g-yb': '2.0.47' } });
  const d = c.kur();
  await c.saat.ilerle(10000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'yapildi');
});

test('bozuk örtü (nesne değişti) → yeniden başlatma YOK', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu() });
  const d = c.kur();
  await uygula(p, '2.0.48', '/* motor YENI */');
  fs.writeFileSync(path.join(p.ortuKoku, kg.ORTU_NESNE, kg.sha256(Buffer.from('/* motor YENI */')) + '.js'), '/* KOTU */');
  await c.saat.ilerle(10000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'gecersiz');
  assert.strictEqual(d.sebep, 'nesne-bozuk:' + MOTOR, 'sebep durumda');
  assert.match(gunlukOku(p.ortuKoku), /2\.0\.48: örtü geçersiz \(nesne-bozuk:book1\/43e23fce2b7009474555a77\.js\)/);
});

test('kapsam: EMPP_G_CANLI_YENILEME=0, Windows, macOS, çerçeve → çalışmaz', () => {
  const p = paketKur();
  assert.strictEqual(sahne(p, { env: { EMPP_G_CANLI_YENILEME: '0' } }).kur().durum, 'kapali');
  assert.strictEqual(sahne(p, { platform: 'win32' }).kur().durum, 'kapsam-disi');
  assert.strictEqual(sahne(p, { platform: 'darwin' }).kur().durum, 'kapsam-disi');
  assert.strictEqual(sahne(p, { platform: 'freebsd' }).kur().durum, 'kapsam-disi', 'yalnız linux');
  const c = sahne(p, {});
  c.W.top = {};
  assert.strictEqual(c.kur().durum, 'cerceve');
});

test('fs-shim install köprüyü kurar (window.__emppGKopru) ve shim davranışı değişmez', () => {
  const src = fs.readFileSync(path.join(__dirname, 'fs-shim.js'), 'utf8');
  assert.match(src, /win\.__emppGKopru = gKopruKur\(/);
  assert.match(src, /try \{ win\.__emppGKopru = gKopruKur\([^\n]*\} catch \(e\) \{\}/, 'köprü hatası shim\'i düşürmez');
});

/* ================================== 21.10 inceleme düzeltmeleri (REVIEW.md) */

test('KRİTİK macOS: yeni örtü inse de köprü kapsam dışı — süreç başlatılmaz, pencere kapanmaz', async () => {
  const p = paketKur();
  const helper = '/A.app/Contents/Frameworks/Electron Helper (Renderer).app/Contents/MacOS/Electron Helper (Renderer)';
  const c = sahne(p, { durum: okuyucu(), platform: 'darwin', execPath: helper });
  const d = c.kur();
  assert.strictEqual(d.durum, 'kapsam-disi');
  await uygula(p, '2.0.60', '/* motor YENI */');
  await c.saat.ilerle(30000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(c.W.__yer.kapat, 0);
  assert.strictEqual(c.W.__yer.ls.size, 0, 'localStorage\'a dokunulmaz');
});

/** AppImage doğrudan koşu: her açılış yeni bağlama (kök değişir); örtü userData yedeğinde. */
function appImageOrtami() {
  const ud = tmp('ud-appimage');
  const yedek = path.join(ud, 'empp-guncelleme');
  const appimage = path.join(tmp('indirilen'), 'LL2.impark');
  fs.writeFileSync(appimage, '#!/bin/sh\n', { mode: 0o755 });
  const acilis = () => {
    const kurulum = tmp('mount_LL2');
    const p = paketKur({ kurulum, ortuKoku: yedek });
    return { p, env: { APPIMAGE: appimage, APPDIR: kurulum } };
  };
  return { ud, yedek, appimage, acilis };
}

test('D5: yedek kökteki örtü geçersiz → "örtü geçersiz" satırı YEDEK köke yazılır (birincil köke değil)', async () => {
  const o = appImageOrtami();
  const a = o.acilis();
  await uygula(a.p, '2.0.73', '/* motor YENI */');
  fs.writeFileSync(path.join(o.yedek, kg.ORTU_NESNE, kg.sha256(Buffer.from('/* motor YENI */')) + '.js'), '/* KOTU */');
  const c = sahne(a.p, { durum: okuyucu(), env: a.env, ud: o.ud });
  const d = c.kur();
  await c.saat.ilerle(10000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'gecersiz');
  assert.match(gunlukOku(o.yedek), /2\.0\.73: örtü geçersiz \(nesne-bozuk:/);
});

test('YÜKSEK AppImage: kök her açılışta değişir + ana süreç örtüyü sunamaz → EN ÇOK 1 yeniden başlatma', async () => {
  const o = appImageOrtami();
  const ilk = o.acilis();
  await uygula(ilk.p, '2.0.61', '/* motor YENI */'); // örtü userData yedeğine indi
  let ls = {};
  let toplam = 0;
  const durumlar = [];
  for (let i = 0; i < 4; i++) {
    const a = i === 0 ? ilk : o.acilis();
    // Ana süreç örtüyü SUNAMIYOR: EMPP_G_ORTU_* yazılmadı (sunulan = '').
    const c = sahne(a.p, { durum: okuyucu(), env: a.env, ud: o.ud, ls });
    const d = c.kur();
    await c.saat.ilerle(30000);
    toplam += c.baslatilan.length;
    durumlar.push(d.durum);
    if (i === 0) {
      assert.strictEqual(c.baslatilan[0].args[2], o.appimage, 'bağlama içinden koşuyor → APPIMAGE başlatılır');
      assert.strictEqual(c.W.__yer.kapat, 1);
    } else {
      assert.strictEqual(c.W.__yer.kapat, 0, `açılış ${i + 1}: pencere kapanmaz`);
    }
    ls = lsAl(c);
  }
  assert.strictEqual(toplam, 1, 'dört açılışta bir yeniden başlatma');
  assert.deepStrictEqual(durumlar, ['yeniden-basladi', 'yapildi', 'yapildi', 'yapildi']);
  // Yeni sürüm 10 dk dolmadan: sürümden bağımsız hız sınırı.
  const a5 = o.acilis();
  await uygula(a5.p, '2.0.62', '/* motor YENI 2 */');
  const c5 = sahne(a5.p, { durum: okuyucu(), env: a5.env, ud: o.ud, ls });
  const d5 = c5.kur();
  await c5.saat.ilerle(30000);
  assert.strictEqual(c5.baslatilan.length, 0);
  assert.strictEqual(d5.durum, 'hiz-siniri');
  assert.match(gunlukOku(o.yedek), /2\.0\.62: son yeniden başlatmadan bu yana 10 dk geçmedi — atlandı/);
  // 11 dk sonra: yeni sürüm için bir kez daha (ve yine yalnız bir kez).
  ls = lsAl(c5);
  ls['empp-g-yb-zaman'] = String(Date.now() - 11 * 60000);
  const bekciDosya = path.join(o.yedek, shim.GK_YB_DOSYA);
  fs.writeFileSync(bekciDosya, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(bekciDosya, 'utf8')),
    { zaman: Date.now() - 11 * 60000 })));
  let sonra = 0;
  for (let i = 0; i < 2; i++) {
    const a = o.acilis();
    const c = sahne(a.p, { durum: okuyucu(), env: a.env, ud: o.ud, ls });
    c.kur();
    await c.saat.ilerle(30000);
    sonra += c.baslatilan.length;
    ls = lsAl(c);
  }
  assert.strictEqual(sonra, 1);
});

// 2. inceleme Y2: okuyucu localStorage'ı her açılışta silerse bekçi yalnız localStorage'daysa 4/4
// yeniden başlatma olurdu. İkinci kayıt örtü kökünde (`empp-g-yb.json`).
test('Y2: localStorage HER açılışta boş + kök değişir → 4 açılışta EN ÇOK 1 yeniden başlatma [GERİLEME]', async () => {
  const o = appImageOrtami();
  const ilk = o.acilis();
  await uygula(ilk.p, '2.0.71', '/* motor YENI */');
  let toplam = 0;
  const durumlar = [];
  for (let i = 0; i < 4; i++) {
    const a = i === 0 ? ilk : o.acilis();
    const c = sahne(a.p, { durum: okuyucu(), env: a.env, ud: o.ud, ls: {} });
    const d = c.kur();
    await c.saat.ilerle(30000);
    toplam += c.baslatilan.length;
    durumlar.push(d.durum);
  }
  assert.strictEqual(toplam, 1);
  assert.deepStrictEqual(durumlar, ['yeniden-basladi', 'yapildi', 'yapildi', 'yapildi']);
  const b = JSON.parse(fs.readFileSync(path.join(o.yedek, shim.GK_YB_DOSYA), 'utf8'));
  assert.strictEqual(b.surum, '2.0.71');
  assert.ok(Number(b.zaman) > 0);
  // Başka sürüm, localStorage yine boş: 10 dk sınırı dosyadan okunur.
  const a5 = o.acilis();
  await uygula(a5.p, '2.0.72', '/* motor YENI 2 */');
  const c5 = sahne(a5.p, { durum: okuyucu(), env: a5.env, ud: o.ud, ls: {} });
  const d5 = c5.kur();
  await c5.saat.ilerle(30000);
  assert.strictEqual(c5.baslatilan.length, 0);
  assert.strictEqual(d5.durum, 'hiz-siniri');
});

test('Y2: bekçi dosyası yazılamazsa (salt okunur kök) localStorage ile yine 1 kez; olay günlükte', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu() });
  const d = c.kur();
  await uygula(p, '2.0.73', '/* motor YENI */');
  fs.mkdirSync(path.join(p.ortuKoku, shim.GK_YB_DOSYA)); // dosya yerine dizin → yazım EISDIR
  await c.saat.ilerle(30000);
  assert.strictEqual(c.baslatilan.length, 1);
  assert.strictEqual(d.durum, 'yeniden-basladi');
  assert.match(gunlukOku(p.ortuKoku), /2\.0\.73: döngü bekçisi dosyası yazılamadı/);
  const c2 = sahne(p, { durum: okuyucu(), ls: lsAl(c) });
  const d2 = c2.kur();
  await c2.saat.ilerle(30000);
  assert.strictEqual(c2.baslatilan.length, 0);
  assert.strictEqual(d2.durum, 'yapildi');
});

test('YÜKSEK bayat yedek: ana süreç birincil kökten sunuyorsa yedekteki eski etkin.json yeniden başlatma doğurmaz', async () => {
  const ud = tmp('ud-bayat');
  const yedek = path.join(ud, 'empp-guncelleme');
  const p = paketKur();
  await uygula(Object.assign({}, p, { ortuKoku: yedek }), '2.0.63', '/* eski koşu */');
  await uygula(p, '2.0.64', '/* motor YENI */');
  const c = sahne(p, { durum: okuyucu(), ud, env: { EMPP_G_ORTU_KOKU_ETKIN: p.ortuKoku, EMPP_G_ORTU_SURUM_ETKIN: '2.0.64' } });
  const d = c.kur();
  await c.saat.ilerle(600000 + 5000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'sure-doldu');
});

test('hız sınırı: son yeniden başlatmadan 10 dk geçmediyse BAŞKA sürüm için de yok', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu(), ls: { 'empp-g-yb': '2.0.65', 'empp-g-yb-zaman': String(Date.now() - 5 * 60000) } });
  const d = c.kur();
  await uygula(p, '2.0.66', '/* motor YENI */');
  await c.saat.ilerle(30000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'hiz-siniri');
  // Bozuk/okunamaz zaman kaydı → kapalı yönde (yeniden başlatma yok).
  const c2 = sahne(p, { durum: okuyucu() });
  c2.W.localStorage.getItem = (k) => { if (k === 'empp-g-yb-zaman') throw new Error('SecurityError'); return c2.W.__yer.ls.has(k) ? c2.W.__yer.ls.get(k) : null; };
  const d2 = c2.kur();
  await c2.saat.ilerle(10000);
  assert.strictEqual(c2.baslatilan.length, 0);
  assert.strictEqual(d2.durum, 'hiz-siniri');
});

for (const [ad, boz, bekle] of [
  ['getItem atar', (ls) => { ls.getItem = () => { throw new Error('SecurityError'); }; }, 'yapildi'],
  ['setItem atar', (ls) => { ls.setItem = () => { throw new Error('QuotaExceededError'); }; }, 'kayit-yazilamadi'],
  ['setItem sessizce yazmaz', (ls) => { ls.setItem = () => {}; }, 'kayit-yazilamadi'],
]) {
  test(`localStorage ${ad} → yeniden başlatma YOK, pencere açık`, async () => {
    const p = paketKur();
    const c = sahne(p, { durum: okuyucu() });
    boz(c.W.localStorage);
    const d = c.kur();
    await uygula(p, '2.0.67', '/* motor YENI */');
    await c.saat.ilerle(30000);
    assert.strictEqual(c.baslatilan.length, 0);
    assert.strictEqual(c.W.__yer.kapat, 0);
    assert.strictEqual(d.durum, bekle);
  });
}

for (const kip of ['atar', 'pidsiz', 'hata']) {
  test(`spawn başarısız (${kip}) → pencere KAPANMAZ, olay günlükte`, async () => {
    const p = paketKur();
    const c = sahne(p, { durum: okuyucu(), spawnKip: kip });
    const d = c.kur();
    await uygula(p, '2.0.68', '/* motor YENI */');
    await c.saat.ilerle(5000);
    if (kip === 'hata') {
      assert.strictEqual(c.baslatilan.length, 1);
      c.cocuk.hata(Object.assign(new Error('spawn /bin/sh ENOENT'), { code: 'ENOENT' }));
    }
    await c.saat.ilerle(5000);
    assert.strictEqual(c.W.__yer.kapat, 0, 'pencere açık kalır');
    assert.strictEqual(d.durum, 'baslatilamadi');
    assert.match(gunlukOku(p.ortuKoku), /2\.0\.68: yeniden başlatma YOK — baslatilamadi .*pencere açık kalır/);
  });
}

test('D3: gerçek EventEmitter, pid yok + sonraki tikte "error" → yakalanmamış istisna YOK, pencere açık, tek günlük satırı', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu(), spawnKip: 'node-pidsiz' });
  const d = c.kur();
  await uygula(p, '2.0.71', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.strictEqual(c.baslatilan.length, 1);
  await new Promise((r) => setImmediate(r));
  await c.saat.ilerle(5000);
  assert.strictEqual(c.W.__yer.kapat, 0, 'pencere açık kalır');
  assert.strictEqual(d.durum, 'baslatilamadi');
  const satir = gunlukOku(p.ortuKoku).split('\n').filter((s) => /2\.0\.71: yeniden başlatma YOK — baslatilamadi/.test(s));
  assert.deepStrictEqual(satir.length, 1, 'tek satır (süreç kimliği yok)');
  assert.match(satir[0], /süreç kimliği yok/);
});

test('ikili yok / çalıştırılamaz → süreç başlatılmaz, pencere kapanmaz', async () => {
  for (const boz of ['sil', 'izin']) {
    const p = paketKur();
    if (boz === 'sil') fs.renameSync(p.ikili, p.ikili + ' (deleted)');
    else fs.chmodSync(p.ikili, 0o644);
    const c = sahne(p, { durum: okuyucu() });
    const d = c.kur();
    await uygula(p, '2.0.69', '/* motor YENI */');
    await c.saat.ilerle(10000);
    assert.strictEqual(c.baslatilan.length, 0, boz);
    assert.strictEqual(c.W.__yer.kapat, 0, boz);
    assert.strictEqual(d.durum, 'ikili-yok', boz);
    assert.strictEqual(c.W.__yer.ls.get('empp-g-yb'), undefined, 'bekçi yazılmaz (sonraki sayfa yeniden dener)');
  }
});

test('rozet "Şimdi" + spawn başarısız → rozet kalkar ("Yenileniyor..." takılı kalmaz)', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu({ activity: { selectedActivity: 1 } }), spawnKip: 'atar' });
  c.kur();
  await uygula(p, '2.0.70', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.ok(rozet(c.W));
  rozetDugme(c.W, 1).click();
  assert.strictEqual(rozet(c.W), null);
  assert.strictEqual(c.W.__yer.kapat, 0);
});

test('ORTA etkileşim sayfa değişince sıfırlanmaz: menüde dokunuş → kitap sayfasında rozet (hemen yeniden başlatma yok)', async () => {
  const p = paketKur();
  const menu = sahne(p, { sayfa: 'index.html', durum: okuyucu() });
  menu.kur();
  await menu.saat.ilerle(1000);
  menu.W.__yer.dinleyici.pointerdown.forEach((f) => f({}));
  assert.ok(menu.W.__yer.ls.get('empp-g-etkilesim'), 'etkileşim localStorage\'a yazıldı');
  const kitap = sahne(p, { durum: okuyucu(), ls: lsAl(menu) }); // yeni sayfa, aynı localStorage
  kitap.kur();
  await uygula(p, '2.0.71', '/* motor YENI */');
  await kitap.saat.ilerle(5000);
  assert.strictEqual(kitap.baslatilan.length, 0, '6 sn önce dokunuldu → boş sayılmaz');
  assert.strictEqual(rozetMetni(kitap.W), 'Kitap güncellendi, 10 sn içinde yeniden açılacak.');
});

test('ORTA "Sonra" sayfa değişince unutulmaz: yeni sayfada otomatik yeniden başlatma yok, rozet elle', async () => {
  const p = paketKur();
  const a = sahne(p, { durum: okuyucu({ interactionActivity: { selectedActivity: {} } }) });
  a.kur();
  await uygula(p, '2.0.72', '/* motor YENI */');
  await a.saat.ilerle(5000);
  rozetDugme(a.W, 2).click();
  assert.strictEqual(a.W.__yer.ls.get('empp-g-sonra'), '2.0.72');
  const b = sahne(p, { durum: okuyucu(), sayfa: 'book1/index.html?defaultPageNo=3', ls: lsAl(a) });
  const d = b.kur();
  await b.saat.ilerle(120000);
  assert.strictEqual(b.baslatilan.length, 0);
  assert.strictEqual(rozetMetni(b.W), 'Kitabın yeni sürümü hazır.');
  assert.ok(d.karar.includes('rozet-elle'));
});

test('ORTA oynayan video meşgul: boş kullanıcıda bile hemen yeniden başlatma yok, geri sayımlı rozet', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu() });
  medyaEkle(c.W, 'video', 'oynuyor');
  c.kur();
  await uygula(p, '2.0.73', '/* motor YENI */');
  await c.saat.ilerle(5000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(rozetMetni(c.W), 'Kitap güncellendi, 10 sn içinde yeniden açılacak.');
});

test('ORTA uzaktan kapatma: imzalı manifestte kopru:false → köprü çalışmaz; sonraki sürümde yine çalışır', async () => {
  const p = paketKur();
  const c = sahne(p, { durum: okuyucu() });
  const d = c.kur();
  await uygula(p, '2.0.74', '/* motor YENI */', { kopru: false });
  await c.saat.ilerle(30000);
  assert.strictEqual(c.baslatilan.length, 0);
  assert.strictEqual(d.durum, 'kapali-uzak');
  assert.match(gunlukOku(p.ortuKoku), /2\.0\.74: manifestte kopru:false — köprü kapalı/);
  const c2 = sahne(p, { durum: okuyucu(), env: { EMPP_G_ORTU_KOKU_ETKIN: p.ortuKoku, EMPP_G_ORTU_SURUM_ETKIN: '2.0.74' } });
  c2.kur();
  await uygula(p, '2.0.75', '/* motor YENI 2 */');
  await c2.saat.ilerle(5000);
  assert.strictEqual(c2.baslatilan.length, 1);
  // Kapatma anahtarı imzalıdır: manifest nesnesi değişirse durum geçersiz (kopru alanı yazılamaz).
  assert.strictEqual(shim.gkKopruKapali(fs, path, p.ortuKoku, { nesneKoku: '/yok' }, kg), false);
});

/* ------------------------------------------- başlatma betiği (gerçek /bin/sh) */

/** Test sürecinin çocuğu OLMAYAN uyuyan süreç (zombi kalmasın: atası çıkınca init toplar). */
function oksuzUyku(sn) {
  const r = require('node:child_process').spawnSync('/bin/sh', ['-c', `sleep ${sn} >/dev/null 2>&1 & echo $!`], { encoding: 'utf8' });
  return Number(String(r.stdout).trim());
}
function betikKos(betik, args) {
  return new Promise((coz) => {
    const bas = Date.now();
    const c = require('node:child_process').spawn('/bin/sh', ['-c', betik].concat(args), { stdio: 'ignore' });
    c.on('exit', (kod) => coz({ kod, sure: Date.now() - bas }));
  });
}
const betikOrtami = () => {
  const d = tmp('betik');
  const ikili = path.join(d, 'ikili.sh');
  fs.writeFileSync(ikili, '#!/bin/sh\necho "$@" > "$(dirname "$0")/calisti.txt"\n', { mode: 0o755 });
  return { d, ikili, gunluk: path.join(d, 'empp-guncelleme.log'), calisti: path.join(d, 'calisti.txt') };
};

test('GK_BETIK (gerçek sh): eski süreç çıkınca exec ikili argv — çıkmadan önce başlamaz', { skip: process.platform === 'win32' }, async () => {
  const b = betikOrtami();
  const eski = oksuzUyku(2);
  assert.ok(eski > 1);
  const r = await betikKos(shim.GK_BETIK, [b.ikili, String(eski), b.gunluk, '--no-sandbox', '--a=b c']);
  assert.strictEqual(r.kod, 0);
  assert.ok(r.sure >= 1500, `eski süreç beklendi (${r.sure} ms)`);
  assert.strictEqual(fs.readFileSync(b.calisti, 'utf8'), '--no-sandbox --a=b c\n');
});

test('GK_BETIK (gerçek sh): eski süreç tavanda çıkmazsa yeni süreç BAŞLAMAZ, günlüğe yazar', { skip: process.platform === 'win32' }, async () => {
  const b = betikOrtami();
  const eski = oksuzUyku(30);
  try {
    const r = await betikKos(shim.GK_BETIK.replace('-lt 60 ]', '-lt 2 ]'), [b.ikili, String(eski), b.gunluk, '--x']);
    assert.strictEqual(r.kod, 3);
    assert.ok(!fs.existsSync(b.calisti), 'ikili çalışmadı');
    assert.match(fs.readFileSync(b.gunluk, 'utf8'), new RegExp(`\\[empp-g-kopru\\] eski süreç ${eski} 60 sn içinde çıkmadı — yeni süreç başlatılmadı`));
  } finally { try { process.kill(eski); } catch (e) { /* çıktıysa sorun değil */ } }
});

test('GK_BETIK (gerçek sh): ana pid bilinmiyorsa (0) 2 sn bekleyip başlatır', { skip: process.platform === 'win32' }, async () => {
  const b = betikOrtami();
  const r = await betikKos(shim.GK_BETIK, [b.ikili, '0', '', '--y']);
  assert.strictEqual(r.kod, 0);
  assert.ok(r.sure >= 1800, `${r.sure} ms`);
  assert.strictEqual(fs.readFileSync(b.calisti, 'utf8'), '--y\n');
});
