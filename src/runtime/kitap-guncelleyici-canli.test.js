'use strict';

/**
 * G KANALI — CANLI YENİLEME TESTLERİ (2026-10-21).
 *
 * Nadir: "Normal kullanıcılara kapa aç diyemeyiz; kendini yenilese, aynı yerde gelse."
 * Kurallar (book-update 81af5082 PWA 5.95 ile aynı): 1) gizli → hemen yenile; 2) görünür, etkinlik
 * yok, 20 sn etkileşim yok → yenile; 3) meşgul → 10 sn geri sayımlı rozet · Şimdi · Sonra;
 * 4) okunan sayfa `defaultPageNo`; 5) aynı sürüm için tek yenileme. Ek: İNDİR sürerken yenileme yok.
 *
 * DİSİPLİN: örtü GERÇEK (gerçek imzalı manifest, gerçek HTTP 127.0.0.1, gerçek geçici dizin).
 * Renderer parçaları (rYokla / rRozet / rSayfayiKoru) `executeJavaScript` METNİ olarak, ayrı bir
 * `vm` bağlamında, küçük sahte DOM üzerinde koşar — işlev metne çevrilince dış değişkene
 * bağımlıysa test düşer. Saat sahte (ilerle) — 10 sn geri sayım beklenmeden sınanır.
 */

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const nodeUrl = require('node:url');

const kg = require('./kitap-guncelleyici');
const Y = require('./kitap-guncelleyici-ortu.yardimci');

const { publicKey: ACIK_K, privateKey: OZEL } = crypto.generateKeyPairSync('ed25519');
const ACIK = ACIK_K.export({ type: 'spki', format: 'der' }).toString('base64');
const imzala = (b) => crypto.sign(null, Buffer.from(b), OZEL).toString('base64');
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), `g-canli-${ad}-`));
const sessiz = () => {};
const MOTOR = 'book1/43e23fce2b7009474555a77.js';

const { sahteSaat, sahteRenderer, rozet, rozetMetni, rozetDugme } = require('./canli-sahte.yardimci');

/* ------------------------------------------------------ sahte Electron */

function sahteElectron(W, o = {}) {
  const app = new EventEmitter();
  app.isReady = () => true;
  app.getPath = () => o.ud || os.tmpdir();
  let h = null;
  const kayitlar = [];
  const protocol = { interceptFileProtocol: (s, fn) => { kayitlar.push(s); h = fn; return true; } };
  const wc = new EventEmitter();
  wc.adres = o.adres || W.location.href;
  wc.getURL = () => wc.adres;
  wc.yukleniyor = false;
  wc.isLoading = () => wc.yukleniyor;
  wc.kodlar = [];
  wc.yenileme = 0;
  wc.jsHata = null;
  wc.executeJavaScript = (kod) => {
    wc.kodlar.push(kod);
    if (wc.jsHata) return Promise.reject(new Error(wc.jsHata));
    try { return Promise.resolve(vm.runInContext(kod, W)); } catch (e) { return Promise.reject(e); }
  };
  wc.reloadIgnoringCache = () => { wc.yenileme += 1; };
  const pencere = {
    webContents: wc, kucuk: false, gorunur: true,
    isDestroyed: () => false, isMinimized: () => pencere.kucuk, isVisible: () => pencere.gorunur,
  };
  const BrowserWindow = { getFocusedWindow: () => pencere, getAllWindows: () => [pencere] };
  return {
    electron: { app, protocol, net: {}, BrowserWindow, webContents: { getAllWebContents: () => [wc] } },
    wc, pencere, kayitlar,
    istek: (p) => {
      if (!h) return null;
      let r; h({ url: nodeUrl.pathToFileURL(p).toString() }, (x) => { r = x; }); return r;
    },
  };
}

/* ------------------------------------------- gerçek örtü: paket + yayın + uygulama */

function tabanKur() {
  const kok = path.join(tmp('kurulum'), 'resources', 'app.asar');
  const dosyalar = {
    'index.html': '<html>ESKI MENU</html>',
    'book1/index.html': '<html>kitap1</html>',
    [MOTOR]: '/* motor v1 */',
    'main.js': 'app.whenReady()',
  };
  for (const [y, v] of Object.entries(dosyalar)) {
    fs.mkdirSync(path.dirname(path.join(kok, y)), { recursive: true });
    fs.writeFileSync(path.join(kok, y), v);
  }
  const set = { sema: 2, setKimligi: '7101', taban: '', imza: { alg: 'ed25519', acikAnahtar: ACIK } };
  fs.writeFileSync(path.join(kok, 'empp-set.json'), JSON.stringify(set));
  return { kok, set, ortuKoku: path.join(path.dirname(kok), 'empp-guncelleme') };
}

async function sunucu(rotalar) {
  const s = http.createServer((istek, yanit) => {
    const r = rotalar[decodeURIComponent(istek.url.split('?')[0])];
    if (r == null) { yanit.statusCode = 404; yanit.end('yok'); return; }
    const g = Buffer.isBuffer(r) ? r : Buffer.from(typeof r === 'string' ? r : JSON.stringify(r));
    yanit.end(g);
  });
  await new Promise((c) => s.listen(0, '127.0.0.1', c));
  return { taban: 'http://127.0.0.1:' + s.address().port, kapat: () => new Promise((c) => s.close(c)) };
}

/** Örtüye `surum` sürümünü uygular (yeni motor). */
async function uygula(t, surum, motor) {
  const son = await Y.sunucuKurVeYayinla(sunucu, (taban) => Y.yayinRotalari({
    tabanUrl: taban, imzala, setKimligi: '7101', surum, kabuk: { [MOTOR]: motor },
  }));
  try {
    return await kg.guncellemeyiCalistir({
      taban: son.taban, set: t.set, kok: t.kok, ortuKoku: t.ortuKoku, zamanAsimi: 5000, gunluk: sessiz,
    });
  } finally { await son.kapat(); }
}

/**
 * Kurulum: (isteğe bağlı) açılışta örtü `ilk` sürümünde; ana süreç sunucusu kurulur; sonra yeni
 * sürüm oturum ortasında uygulanır. Dönen `motorSunulan()` = file: kancasının 43e23 için verdiği yol.
 */
async function sahne(o = {}) {
  const t = tabanKur();
  if (o.ilk) await uygula(t, o.ilk, '/* motor ilk */');
  const saat = sahteSaat();
  const adres = o.adres || (nodeUrl.pathToFileURL(path.join(t.kok, 'book1', 'index.html')).toString() + '?bookId=7101');
  const W = sahteRenderer(saat, { durum: o.durum, gizli: o.gizli, adres });
  const s = sahteElectron(W, { adres });
  const kapsam = {};
  const sunum = kg.ortuSunucusunuKur({
    electron: s.electron, kok: t.kok, ortuKoku: t.ortuKoku, env: {}, kapsam, gunluk: sessiz,
  });
  const rapor = await uygula(t, o.surum || '2.0.20', '/* motor YENI */');
  assert.strictEqual(rapor.durum, 'guncellendi', 'yeni sürüm örtüye uygulandı');
  const env = {};
  const motorSunulan = () => {
    const r = s.istek(path.join(t.kok, MOTOR));
    return r && r.path ? fs.readFileSync(r.path, 'utf8') : null;
  };
  const baslat = (ek = {}) => kg.canliYenilemeyiBaslat(Object.assign({
    electron: s.electron, kok: t.kok, rapor, kip: { tur: 'ortu', ortuKoku: t.ortuKoku },
    env, set: t.set, saat, izleniyor: true, gunluk: sessiz,
  }, ek));
  return { t, saat, W, s, kapsam, sunum, rapor, env, baslat, motorSunulan };
}

/** Akışın bitişi; 5 sn'de bitmezse test AÇIKÇA düşer (asılı kalmaz). */
const bitis = (r) => Promise.race([r.bitti, new Promise((c, h) => {
  const z = setTimeout(() => h(new Error('canlı akış bitmedi (yenileme/karar yok)')), 5000);
  if (z.unref) z.unref();
})]);

const okuyucu = (ek = {}) => Object.assign({ page: { id: 41 }, module: { checkUpdates: {} } }, ek);

/* ============================================================ SAF KARAR */

test('canliKarar: 5 kural + indirme + izleyici yok', () => {
  const k = (g) => kg.canliKarar(Object.assign({ simdi: 100000, izleniyor: true, sonEtkilesim: 0 }, g));
  assert.strictEqual(k({ yenilendi: true, gizli: true }), 'yok', 'kural 5: yenilenmiş sürüm tekrar yenilenmez');
  assert.strictEqual(k({ indirme: true, gizli: true }), 'bekle', 'İNDİR sürerken gizli olsa da yenileme yok');
  assert.strictEqual(k({ sonra: true }), 'rozet-elle', '"Sonra" denen sürüm: elle rozet');
  assert.strictEqual(k({ gizli: true, etkinlik: true, sonEtkilesim: 99999 }), 'yenile', 'kural 1: gizli → hemen');
  assert.strictEqual(k({}), 'yenile', 'kural 2: hiç etkileşim yok → yenile');
  assert.strictEqual(k({ sonEtkilesim: 100000 - 20000 }), 'yenile', 'kural 2: tam 20 sn → boş');
  assert.strictEqual(k({ sonEtkilesim: 100000 - 19999 }), 'rozet', 'kural 3: 20 sn dolmadı → meşgul');
  assert.strictEqual(k({ etkinlik: true }), 'rozet', 'kural 3: açık etkinlik → meşgul');
  assert.strictEqual(k({ izleniyor: false }), 'rozet', 'etkileşim izlenemiyorsa meşgul sayılır');
  assert.strictEqual(kg.canliKarar(null), 'yok');
});

test('canliAcikMi: varsayılan AÇIK, yalnız "0" kapatır', () => {
  assert.strictEqual(kg.canliAcikMi({}), true);
  assert.strictEqual(kg.canliAcikMi({ [kg.CANLI_ENV]: '1' }), true);
  assert.strictEqual(kg.canliAcikMi({ [kg.CANLI_ENV]: ' 0 ' }), false);
});

/* ======================================================= renderer parçaları */

test('rYokla (metin olarak, vm): etkinlik, indirme, sıra, gizli, önyükleme çerçevesi', () => {
  const saat = sahteSaat();
  const yokla = (o, dom) => {
    const W = sahteRenderer(saat, o);
    if (dom) dom(W);
    return vm.runInContext(kg.rCagri(kg.rYokla), W);
  };
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(yokla({ durum: okuyucu() }))),
    { gizli: false, etkinlik: false, indirme: false, sira: 41 });
  assert.strictEqual(yokla({ durum: okuyucu({ activity: { selectedActivity: { id: 1 } } }) }).etkinlik, true);
  assert.strictEqual(yokla({ durum: okuyucu({ interactionActivity: { selectedActivity: {} } }) }).etkinlik, true);
  assert.strictEqual(yokla({ durum: okuyucu({ module: { checkUpdates: { a: { status: 'START' } } } }) }).indirme, true);
  assert.strictEqual(yokla({ durum: okuyucu({ module: { checkUpdates: { a: { status: 'END' } } } }) }).indirme, false);
  assert.strictEqual(yokla({ durum: okuyucu({ page: { id: 2.5 } }) }).sira, null, 'tam sayı olmayan sıra yok sayılır');
  assert.strictEqual(yokla({ durum: undefined }).sira, null, 'menü sayfası: okuyucu yok');
  assert.strictEqual(yokla({ gizli: true }).gizli, true);
  const cerceve = (src, kutu) => (W) => {
    const f = W.document.createElement('iframe'); f.setAttribute('src', src); if (kutu) f.kutu = kutu;
    W.document.body.appendChild(f);
  };
  assert.strictEqual(yokla({}, cerceve('a.html?prefetch=1')).etkinlik, false, 'önyükleme çerçevesi sayılmaz');
  assert.strictEqual(yokla({}, cerceve('a.html', { width: 1, height: 1 })).etkinlik, false, '1 px çerçeve sayılmaz');
  assert.strictEqual(yokla({}, cerceve('etkinlik.html')).etkinlik, true, 'görünür çerçeve = açık etkinlik');
  assert.strictEqual(yokla({}, (W) => {
    const d = W.document.createElement('div'); d.setAttribute('role', 'dialog'); W.document.body.appendChild(d);
  }).etkinlik, true, 'görünür diyalog = meşgul');
});

test('rSayfayiKoru: defaultPageNo = page.id + 1, öbür parametreler korunur, geçmiş girdisi yok', () => {
  const saat = sahteSaat();
  const W = sahteRenderer(saat, { durum: okuyucu(), adres: 'file:///p/app.asar/book1/index.html?bookId=7&defaultPageNo=3' });
  const no = vm.runInContext(kg.rCagri(kg.rSayfayiKoru, { env: { EMPP_G_ORTU_SURUM_ETKIN: '2.0.20', BOS: '' } }), W);
  assert.strictEqual(no, 42);
  assert.deepStrictEqual(W.__yer.replace, ['file:///p/app.asar/book1/index.html?bookId=7&defaultPageNo=42']);
  assert.strictEqual(W.__yer.env.EMPP_G_ORTU_SURUM_ETKIN, '2.0.20', 'renderer fs-shim işareti tazelendi');
  assert.ok(!('BOS' in W.__yer.env), 'boş değer yazılmaz');
  const W2 = sahteRenderer(saat, { durum: okuyucu({ page: { id: -1 } }) });
  assert.strictEqual(vm.runInContext(kg.rCagri(kg.rSayfayiKoru, {}), W2), 0);
  assert.deepStrictEqual(W2.__yer.replace, [], 'sıra okunamazsa URL değişmez');
});

test('rRozet: 10 sn geri sayım → "sure"; metin ve düğmeler PWA ile aynı', async () => {
  const saat = sahteSaat();
  const W = sahteRenderer(saat, {});
  let karar = null;
  vm.runInContext(kg.rCagri(kg.rRozet, { geriSayim: true, sn: 10 }), W).then((k) => { karar = k; });
  assert.strictEqual(rozetMetni(W), 'Kitap güncellendi, 10 sn içinde yenilenecek.');
  assert.strictEqual(rozetDugme(W, 1).textContent, 'Şimdi');
  assert.strictEqual(rozetDugme(W, 2).textContent, 'Sonra');
  await saat.ilerle(9000);
  assert.strictEqual(karar, null, '9 sn: karar yok');
  assert.strictEqual(rozetMetni(W), 'Kitap güncellendi, 1 sn içinde yenilenecek.');
  await saat.ilerle(1000);
  assert.strictEqual(karar, 'sure');
  assert.strictEqual(rozetDugme(W, 1).textContent, 'Yenileniyor...');
  assert.ok(W.document.getElementById('empp-g-surum-css'), 'stil eklendi');
});

test('rRozet: Sonra → geri sayım durur, rozet elle kalır ("Yenile"); ikinci Sonra kapatır', async () => {
  const saat = sahteSaat();
  const W = sahteRenderer(saat, {});
  const kararlar = [];
  vm.runInContext(kg.rCagri(kg.rRozet, { geriSayim: true, sn: 10 }), W).then((k) => kararlar.push(k));
  await saat.ilerle(3000);
  rozetDugme(W, 2).click();
  await saat.akit();
  assert.deepStrictEqual(kararlar, ['sonra']);
  assert.strictEqual(rozetMetni(W), 'Kitabın yeni sürümü hazır.');
  assert.strictEqual(rozetDugme(W, 1).textContent, 'Yenile');
  vm.runInContext(kg.rCagri(kg.rRozetBekle), W).then((k) => kararlar.push(k));
  await saat.ilerle(60000);
  assert.deepStrictEqual(kararlar, ['sonra'], 'Sonra sonrası otomatik karar YOK');
  rozetDugme(W, 2).click();
  await saat.akit();
  assert.deepStrictEqual(kararlar, ['sonra', 'kapat']);
  assert.strictEqual(rozet(W), null, 'rozet kaldırıldı');
  assert.strictEqual(vm.runInContext(kg.rCagri(kg.rRozetBekle), W), 'kapat', 'rozet yokken bekleme kapat döner');
});

test('rRozet: Şimdi → "simdi"; elle rozette Yenile → "simdi"; ikinci çağrı yeni rozet açmaz', async () => {
  const saat = sahteSaat();
  const W = sahteRenderer(saat, {});
  const kararlar = [];
  vm.runInContext(kg.rCagri(kg.rRozet, { geriSayim: true, sn: 10 }), W).then((k) => kararlar.push(k));
  vm.runInContext(kg.rCagri(kg.rRozet, { geriSayim: true, sn: 10 }), W).then((k) => kararlar.push('2:' + k));
  assert.strictEqual(W.document.body.cocuklar.filter((e) => e.id === 'empp-g-surum').length, 1, 'tek rozet');
  rozetDugme(W, 1).click();
  await saat.akit();
  assert.deepStrictEqual(kararlar.sort(), ['2:simdi', 'simdi']);
  const W2 = sahteRenderer(saat, {});
  let k2 = null;
  vm.runInContext(kg.rCagri(kg.rRozet, { geriSayim: false, sn: 10 }), W2).then((k) => { k2 = k; });
  assert.strictEqual(rozetMetni(W2), 'Kitabın yeni sürümü hazır.');
  await saat.ilerle(30000);
  assert.strictEqual(k2, null, 'elle rozet kendiliğinden karar vermez');
  rozetDugme(W2, 1).click();
  await saat.akit();
  assert.strictEqual(k2, 'simdi');
});

/* ============================================== uçtan uca (örtü + sahte Electron) */

test('boş kullanıcı: güncelleme inince hemen yenilenir, aynı sayfa, yeni motor sunulur (ilk G durumu)', async () => {
  const c = await sahne({ durum: okuyucu() });
  assert.strictEqual(c.sunum.durum, 'ortu-bos', 'açılışta örtü yoktu');
  const r = c.baslat();
  assert.strictEqual(r.durum, 'bekliyor');
  await c.saat.ilerle(2000);
  const d = await bitis(r);
  assert.strictEqual(d.son, 'yenilendi');
  assert.strictEqual(c.s.wc.yenileme, 1, 'tek yenileme');
  assert.strictEqual(d.sayfaNo, 42, 'kural 4: page.id 41 → defaultPageNo 42');
  assert.match(c.W.__yer.replace[0], /defaultPageNo=42/);
  assert.deepStrictEqual(c.s.kayitlar, ['file'], 'oturum ortasında file: kancası kuruldu');
  assert.strictEqual(c.motorSunulan(), '/* motor YENI */', 'yenilenen sayfa YENİ motoru alır');
  assert.strictEqual(c.env[kg.ORTU_ENV_SURUM], '2.0.20', 'ana süreç işareti');
  assert.strictEqual(c.W.__yer.env[kg.ORTU_ENV_SURUM], '2.0.20', 'renderer işareti yenilemeden önce');
  assert.ok(c.env[kg.ORTU_ENV_ETKIN]);
  const log = fs.readFileSync(path.join(c.t.ortuKoku, kg.ORTU_GUNLUK), 'utf8');
  assert.match(log, /\[empp-canli\] 2\.0\.20: pencere yenilendi \(bos; defaultPageNo 42\)/);
});

test('açılışta örtü varken: yenilemeye KADAR eski durum sunulur, yenilemede yenisi (karışma yok)', async () => {
  const c = await sahne({ ilk: '2.0.19', durum: okuyucu({ activity: { selectedActivity: { id: 9 } } }) });
  assert.strictEqual(c.sunum.durum, 'kuruldu');
  assert.strictEqual(c.motorSunulan(), '/* motor ilk */');
  const r = c.baslat();
  await c.saat.ilerle(1500 + 5000);
  assert.ok(rozet(c.W), 'açık etkinlik → rozet');
  assert.strictEqual(c.s.wc.yenileme, 0);
  assert.strictEqual(c.motorSunulan(), '/* motor ilk */', 'geri sayım sürerken ESKİ durum sunulur');
  await c.saat.ilerle(5000);
  const d = await bitis(r);
  assert.strictEqual(d.son, 'yenilendi');
  assert.strictEqual(c.s.wc.yenileme, 1, 'geri sayım bitince bir kez');
  assert.strictEqual(c.motorSunulan(), '/* motor YENI */');
  assert.ok(d.karar.includes('rozet:sure'));
});

test('meşgul (son etkileşim 5 sn önce): rozet + 10 sn geri sayım; etkileşim sayacı baştan başlatmaz', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.s.wc.emit('input-event', {}, { type: 'mouseDown' });
  c.saat.t = Date.now() + 5000;
  const r = c.baslat();
  await c.saat.ilerle(1500);
  assert.strictEqual(rozetMetni(c.W), 'Kitap güncellendi, 10 sn içinde yenilenecek.');
  c.s.wc.emit('input-event', {}, { type: 'keyDown' });
  await c.saat.ilerle(9000);
  assert.strictEqual(c.s.wc.yenileme, 0, '9 sn: henüz yok');
  await c.saat.ilerle(1000);
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
  assert.strictEqual(c.s.wc.yenileme, 1);
});

test('fare hareketi etkileşim SAYILMAZ (yalnız dokunma/tuş/tekerlek)', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.s.wc.emit('input-event', {}, { type: 'mouseMove' });
  const r = c.baslat();
  await c.saat.ilerle(1500);
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
  assert.strictEqual(rozet(c.W), null);
});

test('Sonra: bu sürüm için otomatik yenileme YOK; sonra Yenile → tek yenileme', async () => {
  const c = await sahne({ durum: okuyucu({ activity: { selectedActivity: {} } }) });
  const r = c.baslat();
  await c.saat.ilerle(1500 + 2000);
  rozetDugme(c.W, 2).click();
  await c.saat.ilerle(120000);
  assert.strictEqual(c.s.wc.yenileme, 0, 'Sonra sonrası 2 dk: yenileme yok');
  assert.strictEqual(rozetMetni(c.W), 'Kitabın yeni sürümü hazır.');
  assert.strictEqual(r.ic.sonra, true);
  rozetDugme(c.W, 1).click();
  await c.saat.akit();
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
  assert.strictEqual(c.s.wc.yenileme, 1);
});

test('gizli pencere (simge durumu): meşgul olsa da hemen yenilenir', async () => {
  const c = await sahne({ durum: okuyucu({ activity: { selectedActivity: {} } }) });
  c.s.pencere.kucuk = true;
  const r = c.baslat();
  await c.saat.ilerle(1500);
  const d = await bitis(r);
  assert.strictEqual(d.son, 'yenilendi');
  assert.ok(d.karar.includes('yenile'));
  assert.strictEqual(rozet(c.W), null, 'rozet yok');
});

test('İNDİR sürerken yenileme yok; indirme bitince kurallar yeniden uygulanır', async () => {
  const durum = okuyucu({ module: { checkUpdates: { k1: { status: 'START' } } } });
  const c = await sahne({ durum });
  const r = c.baslat();
  await c.saat.ilerle(1500 + 30000);
  assert.strictEqual(c.s.wc.yenileme, 0, 'indirme sürerken 30 sn: yenileme yok');
  assert.strictEqual(rozet(c.W), null, 'rozet de yok');
  durum.module.checkUpdates.k1.status = 'END';
  await c.saat.ilerle(5000 + 1500);
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
  assert.strictEqual(c.s.wc.yenileme, 1);
});

test('İNDİR sürerken sayfa değişimleri yoklama zincirini ÇOĞALTMAZ (tek nesil)', async () => {
  const durum = okuyucu({ module: { checkUpdates: { k1: { status: 'START' } } } });
  const c = await sahne({ durum });
  c.baslat();
  await c.saat.ilerle(1500);
  for (let i = 0; i < 3; i++) { c.s.wc.emit('did-finish-load'); await c.saat.ilerle(100); }
  const once = c.s.wc.kodlar.length;
  await c.saat.ilerle(30000);
  const yoklama = c.s.wc.kodlar.length - once;
  assert.ok(yoklama >= 5 && yoklama <= 7, `30 sn'de tek zincir (5 sn aralık): ${yoklama} yoklama`);
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('döngü yok: yenilemeden sonra did-finish-load ve ikinci çağrı yenilemez', async () => {
  const c = await sahne({ durum: okuyucu() });
  const r = c.baslat();
  await c.saat.ilerle(1500);
  await bitis(r);
  c.s.wc.emit('did-finish-load');
  c.s.wc.emit('did-finish-load');
  await c.saat.ilerle(60000);
  assert.strictEqual(c.s.wc.yenileme, 1);
  const r2 = c.baslat();
  assert.ok(['zaten', 'zaten-sunuluyor'].includes(r2.durum), r2.durum);
  await c.saat.ilerle(5000);
  assert.strictEqual(c.s.wc.yenileme, 1, 'aynı sürüm için ikinci yenileme yok');
});

test('sayfa değişince (menü → kitap) yeni sayfada yeniden değerlendirilir; çift rozet yok', async () => {
  const c = await sahne({ durum: okuyucu({ activity: { selectedActivity: {} } }) });
  const r = c.baslat();
  await c.saat.ilerle(1500);
  assert.ok(rozet(c.W));
  // Sayfa değişti: eski rozet gitti, yeni sayfada etkinlik yok, etkileşim yok → yenile.
  c.W.document.body.cocuklar = [];
  c.W.zkitapState = okuyucu({ page: { id: 7 } });
  c.s.wc.emit('did-finish-load');
  await c.saat.ilerle(1500);
  const d = await bitis(r);
  assert.strictEqual(d.son, 'yenilendi');
  assert.strictEqual(d.sayfaNo, 8);
  await c.saat.ilerle(20000);
  assert.strictEqual(c.s.wc.yenileme, 1, 'eski rozetin geri sayımı ikinci yenileme yapmaz');
});

test('EMPP_G_CANLI_YENILEME=0: hiçbir şey yapılmaz', async () => {
  const c = await sahne({ durum: okuyucu() });
  const r = c.baslat({ env: { [kg.CANLI_ENV]: '0' } });
  assert.strictEqual(r.durum, 'kapali');
  await c.saat.ilerle(5000);
  assert.strictEqual(c.s.wc.kodlar.length, 0);
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('güncelleme yoksa (guncel/kismi) canlı yenileme başlamaz', () => {
  for (const durum of ['guncel', 'kismi', 'atlandi']) {
    assert.strictEqual(kg.canliYenilemeyiBaslat({ rapor: { durum }, electron: {} }).durum, 'gerek-yok');
  }
});

test('yoklama başarısız → yenileme YOK (sonraki açılış)', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.s.wc.jsHata = 'Script failed to execute';
  const r = c.baslat();
  await c.saat.ilerle(1500);
  assert.strictEqual((await bitis(r)).son, 'yoklanamadi');
  assert.strictEqual(c.s.wc.yenileme, 0);
  assert.strictEqual(c.motorSunulan(), null, 'durum da değişmedi (kanca kurulmadı)');
});

test('yoklama yanıt vermezse (asılı sayfa) 4 sn sonra vazgeçilir, yenileme yok', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.s.wc.executeJavaScript = () => new Promise(() => {});
  const r = c.baslat();
  await c.saat.ilerle(1500 + 4000);
  assert.strictEqual((await bitis(r)).son, 'yoklanamadi');
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('izleyici yok + etkileşim bilinmiyor → güvenli taraf: rozet', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.baslat({ izleniyor: false });
  await c.saat.ilerle(1500);
  assert.ok(rozet(c.W));
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('yeni örtü yenileme anında doğrulanamazsa (nesne bozuldu) yenileme YOK', async () => {
  const c = await sahne({ durum: okuyucu() });
  const nesne = path.join(c.t.ortuKoku, kg.ORTU_NESNE, kg.sha256(Buffer.from('/* motor YENI */')) + '.js');
  assert.ok(fs.existsSync(nesne), 'yeni motor nesnesi örtüde');
  fs.writeFileSync(nesne, '/* motor KOTU */');
  const r = c.baslat();
  await c.saat.ilerle(1500);
  const d = await bitis(r);
  assert.strictEqual(d.son, 'tazelenemedi');
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('pencere paket dışında (başka adres) → pencere-yok, yenileme yok', async () => {
  const c = await sahne({ durum: okuyucu(), adres: 'https://ornek.invalid/x' });
  const r = c.baslat();
  assert.strictEqual(r.durum, 'pencere-yok');
  assert.strictEqual(c.s.wc.yenileme, 0);
});

test('Windows yerinde kip: örtü tazelenmez, pencere yine aynı kurallarla yenilenir', async () => {
  const kok = tmp('win');
  const saat = sahteSaat();
  const W = sahteRenderer(saat, { durum: okuyucu(), adres: nodeUrl.pathToFileURL(path.join(kok, 'book1', 'index.html')).toString() });
  const s = sahteElectron(W);
  const r = kg.canliYenilemeyiBaslat({
    electron: s.electron, kok, rapor: { durum: 'guncellendi', uygulananSurum: '2.0.30' },
    kip: { tur: 'yerinde' }, env: {}, saat, izleniyor: true, gunluk: sessiz,
  });
  assert.strictEqual(r.surum, 'yerinde:2.0.30');
  await saat.ilerle(1500);
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
  assert.strictEqual(s.wc.yenileme, 1);
  assert.deepStrictEqual(s.kayitlar, [], 'yerinde: protokole dokunulmaz');
});

test('yükleme sürerken bekler (did-stop-loading), sonra değerlendirir', async () => {
  const c = await sahne({ durum: okuyucu() });
  c.s.wc.yukleniyor = true;
  const r = c.baslat();
  await c.saat.ilerle(5000);
  assert.strictEqual(c.s.wc.kodlar.length, 0, 'yüklenirken yoklama yok');
  c.s.wc.yukleniyor = false;
  c.s.wc.emit('did-stop-loading');
  await c.saat.ilerle(1500);
  assert.strictEqual((await bitis(r)).son, 'yenilendi');
});

test('etkilesimIzleyicisiniKur: web-contents-created ile gelen webContents izlenir', async () => {
  const app = new EventEmitter();
  kg.etkilesimIzleyicisiniKur(app, { getAllWebContents: () => [] });
  // İzleyici süreç başına bir kez kurulur; bu dosyada sahne() daha önce kurmuş olabilir —
  // davranış her iki durumda da aynı: yeni webContents 'input-event' ile izlenir.
  const c = await sahne({ durum: okuyucu() });
  const wc2 = c.s.wc;
  wc2.emit('input-event', {}, { type: 'touchStart' });
  c.saat.t = Date.now() + 1000;
  c.baslat();
  await c.saat.ilerle(1500);
  assert.ok(rozet(c.W), 'dokunma 1 sn önce → meşgul');
});

test('guncellemeyiBaslat: Electron ile çağrılınca güncelleme sonrası canlı yenileme başlar (bağlantı)', async () => {
  const t = tabanKur();
  const saat = sahteSaat();
  const W = sahteRenderer(saat, { durum: okuyucu(), adres: nodeUrl.pathToFileURL(path.join(t.kok, 'index.html')).toString() });
  const s = sahteElectron(W);
  kg.ortuSunucusunuKur({ electron: s.electron, kok: t.kok, ortuKoku: t.ortuKoku, env: {}, kapsam: {}, gunluk: sessiz });
  const son = await Y.sunucuKurVeYayinla(sunucu, (taban) => Y.yayinRotalari({
    tabanUrl: taban, imzala, setKimligi: '7101', surum: '2.0.21', kabuk: { [MOTOR]: '/* motor B */' },
  }));
  try {
    const set = Object.assign({}, t.set, { taban: son.taban });
    fs.writeFileSync(path.join(t.kok, 'empp-set.json'), JSON.stringify(set));
    const rapor = await kg.guncellemeyiBaslat({
      kok: t.kok, electron: s.electron, platform: 'linux', ortuKoku: t.ortuKoku, env: {}, gunluk: sessiz,
    });
    assert.strictEqual(rapor.durum, 'guncellendi');
    assert.strictEqual(rapor.canli, 'bekliyor');
  } finally { await son.kapat(); }
  // Gerçek zamanlayıcı: yerleşme 1,5 sn + yoklama.
  await new Promise((c) => setTimeout(c, 2200));
  assert.strictEqual(s.wc.yenileme, 1);
});
