'use strict';

/**
 * KATMAN MOTORU (`bookN/2b111a3aee86ed32e95ac48.js`) G kapsamı — 21.10.
 *
 * Neden var: kancalı `43e23` motoru katman motorunu KENDİ KLASÖRÜNDEN yükler. G kapsamı yalnız
 * `bookN/43e23….js` idi; 2b111 için kurulu pakete yol yoktu. Ayrıca Android istemcisi kapsam dışı
 * TEK girdide bütün güncellemeyi reddeder; manifest dört platformda ortak olduğundan 2b111
 * Android ucuna yazılmaz (ayrı imzalı, süzülmüş android manifesti).
 *
 * Bu dosya gerçek `durum.js`, `yayinla.js` ve GERÇEK Android istemcisini (`empp-g-istemci.js`)
 * kullanır; sahte yalnız ağ köprüsüdür.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const y = require('./yayinla');
const anahtar = require('./anahtar');
const durum = require('./durum');
const G = require('../../src/platforms/android/empp-g-istemci.js');
const kabuk = require('../../src/packaging/set-kabuk');

const M = durum.MOTOR_DOSYA_ADI;
const K = durum.KATMAN_MOTOR_DOSYA_ADI;
const SET = '81901';
const TABAN = 'https://ornek.invalid/guncelleme';
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const ozet = (s) => ({ sha256: sha(s), boyut: Buffer.byteLength(s) });

function ortam() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g-katman-'));
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const anahtarYolu = path.join(d, 'test.key');
  fs.writeFileSync(anahtarYolu, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const yaz = (ad, v) => {
    const p = path.join(d, 'girdi', ad);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, v);
    return p;
  };
  return { d, anahtarYolu, acik: anahtar.acikAnahtarB64(privateKey), yaz, cikti: path.join(d, 'c') };
}

async function uret(o, ek = {}) {
  return y.yayinla(
    {
      komut: 'yayinla',
      setKimligi: SET,
      taban: TABAN,
      cikti: o.cikti,
      anahtarDosya: o.anahtarYolu,
      ilk: true,
      oncekiSurum: '2.81.1',
      panel: 81,
      motorlar: { book1: o.yaz(M, 'motor-v1') },
      katmanMotorlar: { book1: o.yaz(K, 'katman-v1') },
      ekle: {},
      cikar: [],
      ...ek,
    },
    { gunluk: () => {} },
  );
}

const oku = (o, ...p) => fs.readFileSync(path.join(o.cikti, 'set', SET, ...p));

/** Android köprüsü: ağ yerine `<cikti>/set/<id>/android/…`; yazılan yollar kaydedilir. */
function kopru(o, paketSurumu) {
  const aDizin = path.join(o.cikti, 'set', SET, 'android');
  const kok = `${TABAN}/set/${SET}/android`;
  const kayit = { yaz: [], uygula: [] };
  const yerel = {
    yapilandirma: async () => ({
      metin: JSON.stringify({
        setKimligi: SET,
        taban: TABAN,
        imza: { alg: 'ed25519', acikAnahtar: o.acik },
      }),
      paket: JSON.stringify({ surum: paketSurumu }),
    }),
    durum: async () => ({ surum: null }),
    getir: async ({ adres }) => {
      if (!adres.startsWith(kok + '/')) return { durum: 404 };
      const p = path.join(aDizin, ...adres.slice(kok.length + 1).split('/').map(decodeURIComponent));
      if (!fs.existsSync(p)) return { durum: 404 };
      return { durum: 200, b64: fs.readFileSync(p).toString('base64') };
    },
    ozetler: async ({ yollar }) => ({ ozetler: Object.fromEntries(yollar.map((x) => [x, null])) }),
    yaz: async (a) => {
      kayit.yaz.push(a.yol || a.sha256);
      return { tamam: true };
    },
    kitapKur: async () => {
      throw new Error('kitap yok');
    },
    uygula: async (p) => {
      kayit.uygula.push(p);
      return { surum: p.surum };
    },
  };
  return { yerel, kayit };
}
const ortamG = (yerel) => ({ yerel, kabuk, subtle: crypto.webcrypto.subtle });

/* ------------------------------------------------------------------ durum.js */

test('durum: gYoluMu bookN/2b111 yolunu kabul eder; başka dosyayı etmez', () => {
  assert.equal(durum.gYoluMu(`book1/${K}`), true);
  assert.equal(durum.gYoluMu(`book12/${K}`), true);
  // A1 düzeni: kökteki motor ve katman motoru kapsamdadır; kökteki başka .js değil.
  assert.equal(durum.gYoluMu(`${K}`), true, 'kök katman motoru (A1)');
  assert.equal(durum.gYoluMu(`${M}`), true, 'kök motor (A1)');
  assert.equal(durum.gYoluMu('baska.js'), false);
  assert.equal(durum.gYoluMu(`kitap/${K}`), false);
  assert.equal(durum.gYoluMu(`book1/alt/${K}`), false);
  assert.equal(durum.gYoluMu('book1/baska.js'), false);
});

test('durum: motorYolu/katmanMotorYolu kok anahtarı dizinsiz yol verir; kök katman Android dışı DEĞİL', () => {
  assert.equal(durum.motorYolu('kok'), M);
  assert.equal(durum.katmanMotorYolu('kok'), K);
  assert.equal(durum.motorYolu('book2'), `book2/${M}`);
  assert.equal(durum.androidDisiMi(K), false, 'kök dosya Android kapsamındadır');
});

test('durum.birlestir: kok anahtarı kök yollara yazar; kitap çıkarmak kök motoru düşürmez', () => {
  const r = durum.birlestir(null, { motorlar: { kok: ozet('a') }, katmanMotorlar: { kok: ozet('b') } });
  assert.deepEqual(r.kabuk.map((g) => g.yol), [K, M]);
  const onceki = { kabuk: r.kabuk, kitaplar: [] };
  const c = durum.birlestir(onceki, { cikar: ['book1'] });
  assert.deepEqual(c.kabuk.map((g) => g.yol), [K, M], 'bookN çıkarma kök girdileri taşır');
});

test('durum: androidDisiMi yalnız katman motoru için doğru', () => {
  assert.equal(durum.androidDisiMi(`book1/${K}`), true);
  assert.equal(durum.androidDisiMi(`book1/${M}`), false);
  assert.equal(durum.androidDisiMi('index.html'), false);
  assert.equal(durum.androidDisiMi('set-menu.json'), false);
});

test('durum.birlestir: yalnız katmanMotorlar yeterli değişikliktir; yol sıralı yazılır', () => {
  const r = durum.birlestir(null, {
    motorlar: { book1: ozet('a') },
    katmanMotorlar: { book1: ozet('b') },
  });
  assert.deepEqual(
    r.kabuk.map((g) => g.yol),
    [`book1/${K}`, `book1/${M}`],
  );
  const yalniz = durum.birlestir(null, { katmanMotorlar: { book2: ozet('c') } });
  assert.deepEqual(yalniz.kabuk.map((g) => g.yol), [`book2/${K}`]);
});

test('durum.birlestir: önceki katman girdisi taşınır; bozuk özet, çıkar çakışması, dusur çelişkisi RED', () => {
  const onceki = { kabuk: [{ yol: `book1/${K}`, ...ozet('eski') }], kitaplar: [] };
  const taşı = durum.birlestir(onceki, { motorlar: { book1: ozet('m') } });
  assert.ok(taşı.kabuk.some((g) => g.yol === `book1/${K}`), 'katman girdisi birikimle taşınır');
  assert.throws(
    () => durum.birlestir(null, { katmanMotorlar: { book1: { sha256: 'x', boyut: 1 } } }),
    /katman motoru özeti bozuk/,
  );
  assert.throws(
    () => durum.birlestir(null, { katmanMotorlar: { book1: ozet('b') }, cikar: ['book1'] }),
    /katman motoru güncellenemez/,
  );
  assert.throws(
    () => durum.birlestir(onceki, { katmanMotorlar: { book1: ozet('y') }, dusur: [`book1/${K}`] }),
    /aynı yayında yeniden yazılıyor/,
  );
  const dus = durum.birlestir(onceki, { motorlar: { book1: ozet('m') }, dusur: [`book1/${K}`] });
  assert.ok(!dus.kabuk.some((g) => g.yol === `book1/${K}`));
});

test('durum.birlestir: kitap çıkarılınca katman girdisi de düşer', () => {
  const onceki = {
    kabuk: [
      { yol: `book1/${K}`, ...ozet('k') },
      { yol: `book1/${M}`, ...ozet('m') },
    ],
    kitaplar: [],
  };
  const r = durum.birlestir(onceki, { cikar: ['book1'] });
  assert.deepEqual(r.kabuk, []);
});

/* --------------------------------------------------------- yayinla + Android */

test('yayinla: --katman-motor canonical manifestte VAR, android manifestinde YOK; iki imza geçerli', async () => {
  const o = ortam();
  const r = await uret(o);
  const m = JSON.parse(oku(o, 'manifest.json'));
  const a = JSON.parse(oku(o, 'android', 'manifest.json'));
  assert.deepEqual(m.kabuk.map((g) => g.yol), [`book1/${K}`, `book1/${M}`]);
  assert.deepEqual(a.kabuk.map((g) => g.yol), [`book1/${M}`]);
  for (const alan of ['sema', 'kanal', 'setKimligi', 'surum', 'onceki', 'uretim', 'anahtar', 'kitaplar']) {
    assert.deepEqual(a[alan], m[alan], `android.${alan} canonical ile aynı`);
  }
  assert.ok(anahtar.dogrula(oku(o, 'manifest.json'), oku(o, 'manifest.json.sig', ).toString('utf8'), o.acik));
  assert.ok(
    anahtar.dogrula(oku(o, 'android', 'manifest.json'), oku(o, 'android', 'manifest.json.sig').toString('utf8'), o.acik),
  );
  // Dosyalar: canonical ağaçta ikisi, android ağaçta yalnız 43e23.
  assert.ok(fs.existsSync(path.join(o.cikti, 'set', SET, 'dosya', 'book1', K)));
  assert.ok(fs.existsSync(path.join(o.cikti, 'set', SET, 'android', 'dosya', 'book1', M)));
  assert.ok(!fs.existsSync(path.join(o.cikti, 'set', SET, 'android', 'dosya', 'book1', K)));
  // Yükleme planı android/ altında 2b111 taşımaz.
  const plan = JSON.parse(fs.readFileSync(r.plan, 'utf8'));
  assert.ok(plan.yukle.some((p) => p.anahtar.endsWith(`/dosya/book1/${K}`)));
  assert.ok(!plan.yukle.some((p) => p.anahtar.includes(`android/dosya/book1/${K}`)));
  // Yerel denetim her iki ucu da doğrular.
  const d = y.ciktiDogrula({ cikti: o.cikti, setKimligi: SET, acik: o.acik });
  assert.equal(d.gecti, true, d.hatalar.join('; '));
});

test('yayinla: --katman-motor yoksa android manifesti canonical ile BAYT AYNI (eski davranış)', async () => {
  const o = ortam();
  await uret(o, { katmanMotorlar: {} });
  assert.ok(oku(o, 'manifest.json').equals(oku(o, 'android', 'manifest.json')));
  assert.ok(oku(o, 'manifest.json.sig').equals(oku(o, 'android', 'manifest.json.sig')));
});

test('android istemcisi (GERÇEK kod): süzülmüş android manifesti KABUL; canonical manifest RET (kapsam-disi)', async () => {
  const o = ortam();
  await uret(o);
  const k1 = kopru(o, '2.81.1');
  const ok = await G.guncellemeyiCalistir(ortamG(k1.yerel));
  assert.equal(ok.durum, 'guncellendi', JSON.stringify(ok));
  assert.equal(k1.kayit.uygula.length, 1);
  assert.deepEqual(k1.kayit.uygula[0].dosyalar.map((d) => d.yol), [`book1/${M}`]);

  // Negatif kontrol: canonical baytları android ucuna koyarsak istemci BÜTÜN güncellemeyi reddeder.
  const aDizin = path.join(o.cikti, 'set', SET, 'android');
  fs.copyFileSync(path.join(o.cikti, 'set', SET, 'manifest.json'), path.join(aDizin, 'manifest.json'));
  fs.copyFileSync(path.join(o.cikti, 'set', SET, 'manifest.json.sig'), path.join(aDizin, 'manifest.json.sig'));
  fs.mkdirSync(path.join(aDizin, 'dosya', 'book1'), { recursive: true });
  fs.copyFileSync(path.join(o.cikti, 'set', SET, 'dosya', 'book1', K), path.join(aDizin, 'dosya', 'book1', K));
  const k2 = kopru(o, '2.81.1');
  const red = await G.guncellemeyiCalistir(ortamG(k2.yerel));
  assert.notEqual(red.durum, 'guncellendi', JSON.stringify(red));
  assert.match(String(red.sebep || red.hata || JSON.stringify(red)), /kapsam-disi/);
  assert.equal(k2.kayit.uygula.length, 0, 'hiçbir dosya uygulanmadı — Android donardı');
});

test('A1 (kok): kök motor + kök katman her iki uçta; android manifesti canonical ile BAYT AYNI; GERÇEK istemci kabul', async () => {
  const o = ortam();
  await uret(o, {
    motorlar: { kok: o.yaz(M, 'motor-kok') },
    katmanMotorlar: { kok: o.yaz(K, 'katman-kok') },
  });
  const m = JSON.parse(oku(o, 'manifest.json'));
  assert.deepEqual(m.kabuk.map((g) => g.yol), [K, M]);
  assert.ok(oku(o, 'manifest.json').equals(oku(o, 'android', 'manifest.json')), 'kök girdiler Android kapsamında');
  assert.ok(fs.existsSync(path.join(o.cikti, 'set', SET, 'dosya', K)));
  assert.ok(fs.existsSync(path.join(o.cikti, 'set', SET, 'android', 'dosya', K)));
  const d = y.ciktiDogrula({ cikti: o.cikti, setKimligi: SET, acik: o.acik });
  assert.equal(d.gecti, true, d.hatalar.join('; '));
  const k = kopru(o, '2.81.1');
  const ok = await G.guncellemeyiCalistir(ortamG(k.yerel));
  assert.equal(ok.durum, 'guncellendi', JSON.stringify(ok));
  assert.deepEqual(k.kayit.uygula[0].dosyalar.map((x) => x.yol).sort(), [K, M].sort());
});

test('karışık (bookN + kök birlikte): yalnız bookN/2b111 Android dışı süzülür', async () => {
  const o = ortam();
  await uret(o, {
    motorlar: { book1: o.yaz(M, 'motor-b1'), kok: o.yaz(M, 'motor-b1') },
    katmanMotorlar: { book1: o.yaz(K, 'katman-b1'), kok: o.yaz(K, 'katman-b1') },
  });
  const m = JSON.parse(oku(o, 'manifest.json'));
  const a = JSON.parse(oku(o, 'android', 'manifest.json'));
  assert.deepEqual(m.kabuk.map((g) => g.yol), [K, M, `book1/${K}`, `book1/${M}`]);
  assert.deepEqual(a.kabuk.map((g) => g.yol), [K, M, `book1/${M}`], 'yalnız bookN/2b111 düştü');
  const k = kopru(o, '2.81.1');
  const ok = await G.guncellemeyiCalistir(ortamG(k.yerel));
  assert.equal(ok.durum, 'guncellendi', JSON.stringify(ok));
});

test('ciktiDogrula: android manifesti canonical türevi değilse RED', async () => {
  const o = ortam();
  await uret(o);
  const p = path.join(o.cikti, 'set', SET, 'android', 'manifest.json');
  const m = JSON.parse(fs.readFileSync(p, 'utf8'));
  m.kabuk.push({ yol: `book1/${K}`, ...ozet('katman-v1') });
  fs.writeFileSync(p, JSON.stringify(m));
  const d = y.ciktiDogrula({ cikti: o.cikti, setKimligi: SET, acik: o.acik });
  assert.equal(d.gecti, false);
  assert.match(d.hatalar.join('; '), /Android-kapsamlı türevi değil/);
});

test('argsAyristir: --katman-motor bookN=<yol>', () => {
  const a = y.argsAyristir(['--set-kimligi', '1', '--katman-motor', 'book1=/k.js', '--katman-motor', 'book2=/l.js']);
  assert.deepEqual(a.katmanMotorlar, { book1: '/k.js', book2: '/l.js' });
  assert.throws(() => y.argsAyristir(['--katman-motor', 'book1']), /bookN=<yol>/);
});

test('uzakDogrula: yerel köprü — canonical 2 dosya, android 1 dosya, geçti', async () => {
  const o = ortam();
  const r = await uret(o);
  const kimlikKoku = `${TABAN}/set/${SET}`;
  const getir = async (adres) => {
    const p = path.join(o.cikti, 'set', SET, ...adres.slice(kimlikKoku.length + 1).split('/').map(decodeURIComponent));
    return fs.existsSync(p) ? { durum: 200, govde: fs.readFileSync(p) } : { durum: 404, govde: Buffer.alloc(0) };
  };
  const u = await y.uzakDogrula({ taban: TABAN, setKimligi: SET, acik: o.acik, beklenenSurum: r.surum, getir });
  assert.equal(u.gecti, true, u.hatalar.join('; '));
  assert.equal(u.dosya, 2);
  assert.equal(u.androidDosya, 1);
});

/* ------------------------------------------------------------------ yukle.js */

const yk = require('./yukle');
const HEDEF = yk.YUKLEME_BEYAZ_LISTE['74390'];

/** Sahte R2 + CDN: rclone (lsjson/copyto) ve https getir aynı yerel "kova" dizininde. */
function sahteCanli() {
  const kova = fs.mkdtempSync(path.join(os.tmpdir(), 'g-kova-'));
  const cagri = [];
  let dusur = null;
  const yol = (uzak) => path.join(kova, uzak.slice(HEDEF.uzakKok.length + 1));
  const rclone = async (args) => {
    cagri.push(args);
    if (args[0] === 'lsjson') {
      const kok = yol(args[args.length - 1]);
      const cikti = [];
      const tara = (d, on) => {
        if (!fs.existsSync(d)) return;
        for (const g of fs.readdirSync(d, { withFileTypes: true })) {
          const gor = on ? `${on}/${g.name}` : g.name;
          if (g.isDirectory()) tara(path.join(d, g.name), gor);
          else {
            const v = fs.readFileSync(path.join(d, g.name));
            cikti.push({
              Path: gor,
              Size: v.length,
              Hashes: { md5: crypto.createHash('md5').update(v).digest('hex') },
            });
          }
        }
      };
      tara(kok, '');
      return { kod: 0, stdout: JSON.stringify(cikti), stderr: '' };
    }
    if (args[0] === 'cat') {
      const p = yol(args[1]);
      if (!fs.existsSync(p)) return { kod: 3, stdout: '', stderr: 'not found' };
      return { kod: 0, stdout: fs.readFileSync(p, 'utf8'), stderr: '' };
    }
    if (args[0] === 'copyto') {
      if (dusur && args[2].endsWith(dusur))
        return { kod: 1, stdout: '', stderr: 'sahte ağ hatası' };
      const h = yol(args[2]);
      fs.mkdirSync(path.dirname(h), { recursive: true });
      fs.copyFileSync(args[1], h);
      return { kod: 0, stdout: '', stderr: '' };
    }
    return { kod: 2, stdout: '', stderr: 'bilinmeyen' };
  };
  const cdnYolu = (adres) => path.join(kova, decodeURIComponent(new URL(adres).pathname.slice(1)));
  const getir = async (adres) => {
    const p = cdnYolu(adres);
    return fs.existsSync(p)
      ? { durum: 200, govde: fs.readFileSync(p) }
      : { durum: 404, govde: Buffer.alloc(0) };
  };
  const arsiviIndir = async (adres, hedef) => {
    const p = cdnYolu(adres);
    if (!fs.existsSync(p)) return { durum: 404, boyut: 0, ozet: '' };
    const v = fs.readFileSync(p);
    // Gerçek `arsiviIndir` sözleşmesi `hedef`e YAZAR (dogrula --arsivler içeriği okur);
    // sahte de aynı sözleşmeyi tutmalı.
    if (hedef) {
      try {
        fs.writeFileSync(hedef, v);
      } catch (e) {}
    }
    return {
      durum: 200,
      boyut: v.length,
      ozet: crypto.createHash('sha256').update(v).digest('hex'),
    };
  };
  const kopyalar = () =>
    cagri
      .filter((c) => c[0] === 'copyto')
      .map((c) => c[2].slice(`${HEDEF.uzakKok}/guncelleme/set/74390/`.length));
  return {
    kova,
    rclone,
    getir,
    arsiviIndir,
    cagri,
    kopyalar,
    dusur: (s) => {
      dusur = s;
    },
  };
}


test('yukle: katman motoru canonical uca yüklenir, android/dosya altına YÜKLENMEZ; canlı doğrulama geçer', async () => {
  const o = ortam();
  const c = sahteCanli();
  await y.yayinla(
    {
      komut: 'yayinla',
      setKimligi: '74390',
      taban: HEDEF.taban,
      cikti: o.cikti,
      anahtarDosya: o.anahtarYolu,
      ilk: true,
      oncekiSurum: '2.7.1',
      panel: 7,
      motorlar: { book1: o.yaz(M, 'motor') },
      katmanMotorlar: { book1: o.yaz(K, 'katman') },
      ekle: {},
      cikar: [],
    },
    { gunluk: () => {} },
  );
  const r = await yk.yukle(
    { setKimligi: '74390', cikti: o.cikti, onayli: true },
    { ...c, beklenenAcik: o.acik },
  );
  assert.equal(r.gecti, true, JSON.stringify(r));
  const k = c.kopyalar();
  assert.ok(k.includes(`dosya/book1/${K}`));
  assert.ok(k.includes(`dosya/book1/${M}`));
  assert.ok(k.includes(`android/dosya/book1/${M}`));
  assert.ok(!k.includes(`android/dosya/book1/${K}`), 'Android ucuna katman motoru yazılmaz');
  assert.ok(k.indexOf('surum.json') > k.indexOf('manifest.json.sig'), 'surum.json manifest.sig sonrası');
});

test('yukle: A1 kök motor + kök katman iki uca da yüklenir; canlı doğrulama geçer', async () => {
  const o = ortam();
  const c = sahteCanli();
  await y.yayinla(
    {
      komut: 'yayinla',
      setKimligi: '74390',
      taban: HEDEF.taban,
      cikti: o.cikti,
      anahtarDosya: o.anahtarYolu,
      ilk: true,
      oncekiSurum: '2.7.1',
      panel: 7,
      motorlar: { kok: o.yaz(M, 'motor-kok') },
      katmanMotorlar: { kok: o.yaz(K, 'katman-kok') },
      ekle: {},
      cikar: [],
    },
    { gunluk: () => {} },
  );
  const r = await yk.yukle(
    { setKimligi: '74390', cikti: o.cikti, onayli: true },
    { ...c, beklenenAcik: o.acik },
  );
  assert.equal(r.gecti, true, JSON.stringify(r));
  const k = c.kopyalar();
  for (const yol of [`dosya/${M}`, `dosya/${K}`, `android/dosya/${M}`, `android/dosya/${K}`]) {
    assert.ok(k.includes(yol), yol);
  }
});
