/* eslint-disable */
/**
 * EMPP fs yönlendirme shim'i (renderer, 2026-08-27) — index.html'de ilk script.
 *
 * Yayıncı web uygulaması anahtar/temp dosyalarını `window.require('fs')` ile CWD'ye GÖRELİ
 * yollara yazar (remote modülü olmadığı için exe yolu boş). Windows'ta CWD = kurulum dizini
 * olduğundan çalışır; macOS/Linux'ta CWD "/" ve paket salt-okunur (asar) → anahtar
 * her açılışta yeniden sorulur. Bu shim `fs`'i sarar:
 *   • yazma işlemleri → WORK (userData/work) altına,
 *   • okuma işlemleri → önce WORK, yoksa BASE (paketteki build, asar dahil).
 * Paket dosyalarına dokunulmaz (imza bozulmaz), asar açılmaz (imza süresi uzamaz).
 */
(function () {
  // Renderer'da (nodeIntegration) `module` de tanımlıdır — bu yüzden ayrım `window/document` ile
  // yapılır; `module` varlığına bakmak shim'i sessizce devre dışı bırakıyordu (2026-08-27 canlı).
  var isRenderer = typeof window !== 'undefined' && typeof document !== 'undefined';
  var isNode = !isRenderer && typeof module !== 'undefined' && module.exports;

  var WRITE_ALL = ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'mkdir', 'mkdirSync',
    'createWriteStream', 'unlink', 'unlinkSync', 'rm', 'rmSync', 'rmdir', 'rmdirSync', 'truncate', 'truncateSync',
    'utimes', 'utimesSync', 'chmod', 'chmodSync'];
  var WRITE_TWO = ['rename', 'renameSync']; // her iki yol da WORK
  var COPY = ['copyFile', 'copyFileSync']; // kaynak okuma, hedef WORK
  var OPEN = ['open', 'openSync']; // flag'e göre

  /**
   * ORTU (2026-09-26, G örtüsü — mac/Pardus): ana süreç G örtüsünü kurduysa (env
   * EMPP_G_ORTU_KOKU_ETKIN) paketteki G modülünden OKUYUCU alınır: paket yolu → imzalı örtü nesnesi.
   * YALNIZ OKUMA: WORK'te olmayan dosya paketten önce örtüde aranır; yazma yolu değişmez.
   * Ölçüm: kitap okuyucusu BookContent.xml / kapak / imKeys.dll'i renderer'da fs ile okur — G ile
   * EKLENEN kitap pakette yok, file: zinciri bu okumaları görmez. Örtü yoksa (Windows, eski paket,
   * env yok) ORTU = null ve davranış BİREBİR eskisi.
   */
  function makeResolver(pathMod, realFs, WORK, BASE, ORTU) {
    function rel(p) {
      if (typeof p !== 'string' || !p) return null;
      if (/^file:/i.test(p)) return null;
      if (pathMod.isAbsolute(p)) {
        var r = pathMod.relative(BASE, p);
        if (r && !r.startsWith('..') && !pathMod.isAbsolute(r)) return r;
        var w = pathMod.relative(WORK, p);
        if (w && !w.startsWith('..') && !pathMod.isAbsolute(w)) return w;
        // WINDOWS (2026-09-26, sözleşme G1/G2): sürücü harfli (C:\…) ya da UNC (\\sunucu\…) yol
        // BASE/WORK dışındaysa GERÇEK sistem yoludur — dokunulmaz. Eski kod bunu "/" ile bölüp
        // "kök-mutlak sahte yol" sanıyordu → WORK\C:\Users\… gibi bozuk hedef üretirdi.
        if (/^[a-zA-Z]:/.test(p) || /^[\\/]{2}/.test(p)) return null;
        // Uygulama getFilePath("/classlibraries/ImWin32.dll") gibi KÖK-mutlak yollar üretir
        // (exe yolu boş → join("", "/x") = "/x"). Gerçek kök dizini değilse (/Users, /Applications,
        // /private...) paket-göreli say. Gerçek sistem yolu ise dokunma.
        var first = p.split(/[\\/]/).filter(Boolean)[0];
        var rootExists = false;
        try { rootExists = !!first && realFs.existsSync('/' + first); } catch (e) {}
        if (first && !rootExists) return p.replace(/^[\\/]+/, '');
        return null;
      }
      return p.replace(/^\.[\\/]/, '');
    }
    function ensureDir(p) { try { realFs.mkdirSync(pathMod.dirname(p), { recursive: true }); } catch (e) {} }
    function toWork(p) { var r = rel(p); if (r == null) return p; var w = pathMod.join(WORK, r); ensureDir(w); return w; }
    function toRead(p) {
      var r = rel(p); if (r == null) return p;
      var w = pathMod.join(WORK, r);
      try { if (realFs.existsSync(w)) return w; } catch (e) {}
      var b = pathMod.join(BASE, r);
      if (ORTU) { try { var o = ORTU.yol(b); if (o) return o; } catch (e) {} }
      return b;
    }
    return { rel: rel, toWork: toWork, toRead: toRead };
  }

  /**
   * A1 KAPAK SÜZME (2026-10-05, deneme — arastirma/set-kabuk-0510/a1-deneme-sonuc.md).
   * 11-12 tek motorlu setlerde sf425 kabuğu motoru `?kapak=<ID>` ile açar. Motor kitap listesini
   * `classlibraries/ImWin32.dll` menüsünden kurar; menüde TEK kapak varsa `oneBook` yolundan
   * kapağı doğrudan açar ve `defaultPageNo` çalışır. Shim:
   *   • OKUMA (fetch + fs.readFile*): menüyü kapağa süzer (yalnız o kapağı taşıyan Group/Tab/cover);
   *   • YAZMA (fs.writeFile*): motor tek kapaklı menüyü geri yazınca `<main>` niteliklerini
   *     (aktivasyon anahtarı `key` burada) ve kapak ögesini ASIL menüye birleştirir.
   * Sonuç: anahtar set başına tek kalır. `?kapak` yoksa davranış BİREBİR eski.
   * Motor her açılışta menüyü geri yazar (6395 `v` → `E(r)`), birleştirme her açılışta çalışır.
   * YAZMA KAPISI (13b5bfd incelemesi): yazılan menü asıldan DARSA (alt küme/başka kimlik/0 kapak),
   * çözülemiyorsa ya da yazım hata verirse yazma ATLANIR; asıl yerinde kalır, geçici dosya silinir.
   * BİLİNEN SINIRLAR (ölçülmedi, a1-deneme-sonuc.md §3):
   *   k6 — çevrimiçi aktivasyon `UserNewKeySet`'e `kitapId = module.covers[0].id` gider; süzülmüş
   *        menüde bu açılan kapaktır (setin ilk kitabı değil). Sunucu kodu kitaba bağlıysa red olabilir.
   *   k7 — `GetPackageBooks` kitap listesi dönerse motor menüyü sunucudan yeniden kurar → `oneBook`
   *        yok, kitap seçme ekranı (çökme yok; tam menü yazması "aynen" kararıyla geçer).
   */
  var IMWIN_BICIM = [[127, 17], [27, 5]];
  var IMWIN_RE = /(^|[\\/])classlibraries[\\/]ImWin32\.dll$/i;
  function imwinCoz(t) {
    t = String(t);
    for (var i = 0; i < IMWIN_BICIM.length; i++) {
      var n = IMWIN_BICIM[i][0], r = IMWIN_BICIM[i][1];
      if (t.length > n && t.charAt(n) === '<' && t.charAt(t.length - (n + r)) === '>') {
        var out = [];
        for (var p = n; t.length - p > n; p += r) out.push(t.charAt(p));
        return { xml: out.join(''), n: n, r: r };
      }
    }
    return null;
  }
  function imwinYaz(xml, n, r) {
    function dolgu(k) { var s = ''; for (var i = 0; i < k; i++) s += String.fromCharCode(1 + Math.floor(Math.random() * 125)); return s; }
    var g = [];
    for (var i = 0; i < xml.length; i++) g.push(xml.charAt(i) + dolgu(r - 1));
    return dolgu(n) + g.join('') + dolgu(n);
  }
  function ogeRe(ad) { return new RegExp('<' + ad + '\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/' + ad + '>)', 'g'); }
  function kapakIdleri(s) {
    var l = [], m, re = ogeRe('cover');
    while ((m = re.exec(s))) { var k = /^<cover\b[^>]*?\sID="([^"]*)"/.exec(m[0]); if (k) l.push(k[1]); }
    return l;
  }
  function tekil(l) { var o = []; for (var i = 0; i < l.length; i++) if (o.indexOf(l[i]) === -1) o.push(l[i]); return o; }
  /** `?kapak=<1-12 hane>` (tam değer; baştaki sıfırlar atılır, 0 geçersiz). */
  function kapakOku(search) {
    var m = /[?&]kapak=(\d{1,12})(?=&|#|$)/.exec(String(search || ''));
    if (!m) return null;
    var id = m[1].replace(/^0+/, '');
    return id ? id : null;
  }
  /** İçerik/anahtar basmadan uyarı (Silent Catch Gate): yalnız hata kodu/adı. */
  function kapakUyar(ne, e) {
    try { console.warn('[empp-fs-shim] kapak ' + ne, (e && (e.code || e.name)) || e || ''); } catch (_) {}
  }
  var TUT = '\u0001'; // süzmede tutulan kapak ögesinin geçici işareti (XML'de geçmez)
  /**
   * Menüyü TEK kapağa süzer: kapağı taşıyan İLK Group, onun içinde İLK Tab, onun içinde İLK kapak
   * ögesi kalır (aynı kimlik "Tümü" + ders sekmesinde yinelenebilir). Group dışındaki Tab/cover
   * atılır (motor yalnız main.Group[].Tab[].cover[] okur). Kapak Group>Tab içinde yoksa ya da
   * sonuçta tam bir kapak kalmazsa null (süzme yapılmaz, menü olduğu gibi gider).
   */
  function menuSuz(xml, kapak) {
    kapak = String(kapak);
    var tutuldu = false;
    var out = String(xml).replace(ogeRe('Group'), function (g) {
      if (tutuldu || kapakIdleri(g).indexOf(kapak) === -1) return '';
      var tabTut = false;
      var g2 = g.replace(ogeRe('Tab'), function (t) {
        if (tabTut || kapakIdleri(t).indexOf(kapak) === -1) return '';
        tabTut = true;
        var cTut = false;
        return t.replace(ogeRe('cover'), function (c) {
          if (cTut || kapakIdleri(c)[0] !== kapak) return '';
          cTut = true;
          return c.replace(/^<cover/, '<cover' + TUT);
        });
      });
      if (!tabTut) return '';
      tutuldu = true;
      return g2;
    });
    if (!tutuldu) return null;
    out = out.replace(ogeRe('Tab'), function (t) { return t.indexOf(TUT) === -1 ? '' : t; });
    out = out.replace(ogeRe('cover'), function (c) { return c.indexOf(TUT) === -1 ? '' : c; });
    out = out.split(TUT).join('');
    var ids = kapakIdleri(out);
    return ids.length === 1 && ids[0] === kapak ? out : null;
  }
  /** `<main …>` açılış etiketindeki `key` değeri ('' = boş ya da yok). SAF. */
  function mainKey(xml) {
    var m = /<main\b[^>]*>/.exec(String(xml));
    var k = m && /\skey="([^"]*)"/.exec(m[0]);
    return k ? k[1] : '';
  }
  /** Yalnız `<main …>` etiketindeki `key`i değiştirir (yoksa ekler); gerisi bayt-aynı. SAF. */
  function keyYaz(xml, key) {
    return String(xml).replace(/<main\b[^>]*>/, function (etiket) {
      return /\skey="[^"]*"/.test(etiket)
        ? etiket.replace(/\skey="[^"]*"/, function () { return ' key="' + key + '"'; })
        : etiket.replace(/^<main\b/, function (m0) { return m0 + ' key="' + key + '"'; });
    });
  }
  function kumeEsit(a, b) {
    a = tekil(a); b = tekil(b);
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) === -1) return false;
    return true;
  }
  /**
   * Motorun yazdığı TEK kapaklı menüyü asıl menüye birleştirir: `<main …>` açılış etiketi ve
   * kapak ögesi yazılandan, gerisi (diğer kapaklar, Group/Tab) asıldan; asılda yinelenen aynı
   * kimlikli ögelerin hepsi güncellenir. Boş `key` dolu `key`'i EZMEZ. Yazılan menü tek kapaklı
   * ve o kapak değilse ya da birleşim kapak kümesini koruyamıyorsa null.
   */
  function menuBirlestir(asil, yazilan, kapak) {
    kapak = String(kapak);
    var ids = tekil(kapakIdleri(yazilan));
    if (ids.length !== 1 || ids[0] !== kapak) return null;
    var asilIdler = kapakIdleri(asil);
    if (asilIdler.indexOf(kapak) === -1) return null;
    var mainYeni = /<main\b[^>]*>/.exec(yazilan);
    var kapakYeni = yazilan.match(ogeRe('cover'))[0];
    var out = asil;
    if (mainYeni) {
      var etiket = mainYeni[0];
      // Boş anahtar dolu anahtarı EZMEZ: anahtarsız açılmış ikinci pencere bellekteki boş
      // `key`'i geri yazınca ilk pencerede girilen kod silinmesin. Motor main.key'i hiç boşaltmaz.
      var eskiKey = mainKey(asil);
      if (eskiKey && !mainKey(etiket)) etiket = keyYaz(etiket, eskiKey);
      out = out.replace(/<main\b[^>]*>/, function () { return etiket; });
    }
    out = out.replace(ogeRe('cover'), function (c) { return kapakIdleri(c)[0] === kapak ? kapakYeni : c; });
    return kumeEsit(kapakIdleri(out), asilIdler) ? out : null;
  }
  /** fs'e verilen veri (string/Buffer/Uint8Array) → metin. */
  function metneCevir(veri) {
    if (typeof veri === 'string') return veri;
    if (veri && typeof veri === 'object' && typeof veri.byteLength === 'number' && typeof Buffer !== 'undefined') {
      return Buffer.from(veri.buffer || veri, veri.byteOffset || 0, veri.byteLength).toString('utf8');
    }
    return String(veri);
  }
  /**
   * Kapak kipinde ImWin32 yazma KARARI. SAF.
   * @returns {{tur: 'birlesik', metin: string}|{tur: 'aynen'}|{tur: 'reddet', neden: string}}
   *   aynen   = yazılan menü asılın BÜTÜN kapaklarını taşıyor (ör. motor menüyü sunucudan kurdu);
   *   reddet  = yazılan asıldan DAR (alt küme / başka kimlik / 0 kapak), çözülemiyor ya da asıl
   *             okunamıyor → yazma ATLANIR, asıl menü yerinde kalır (fail-closed).
   */
  function yazmaKarari(asilHam, veri, kapak) {
    var y = imwinCoz(metneCevir(veri));
    if (!y) return { tur: 'reddet', neden: 'yazılan menü çözülemedi' };
    var a = asilHam == null ? null : imwinCoz(asilHam);
    if (!a) return { tur: 'reddet', neden: 'asıl menü okunamadı' };
    var yIds = tekil(kapakIdleri(y.xml)), aIds = tekil(kapakIdleri(a.xml));
    var yKey = mainKey(y.xml), aKey = mainKey(a.xml);
    // Ö2a (inceleme 05.10): reddedilen yazmada motorun yeni girdiği anahtar kaybolmasın — menünün
    // gerisi asıldan kalır, YALNIZ `<main key>` asıla taşınır.
    var red = function (neden) {
      if (yKey && yKey !== aKey) {
        return { tur: 'birlesik', metin: imwinYaz(keyYaz(a.xml, yKey), 27, 5), neden: neden + ' — yalnız anahtar taşındı' };
      }
      return { tur: 'reddet', neden: neden };
    };
    if (yIds.length === 1 && yIds[0] === String(kapak)) {
      var b = menuBirlestir(a.xml, y.xml, kapak);
      return b == null ? red('birleşim kapak kümesini korumadı')
        : { tur: 'birlesik', metin: imwinYaz(b, 27, 5) }; // motorun yazıcısı (6395 `E`) biçimi
    }
    for (var i = 0; i < aIds.length; i++) {
      if (yIds.indexOf(aIds[i]) === -1) return red('yazılan menü asıldan dar');
    }
    // Ö2b: tam menü yazmasında da boş anahtar dolu anahtarı EZMEZ (menü yazılandan, anahtar asıldan).
    if (aKey && !yKey) return { tur: 'birlesik', metin: imwinYaz(keyYaz(y.xml, aKey), y.n, y.r) };
    return { tur: 'aynen' };
  }

  var KILIT_DENEME = 40, KILIT_BEKLE_MS = 5, KILIT_BAYAT_MS = 5000;
  // k2 (inceleme 05.10): Windows'ta hedefi başka süreç (antivirüs, dizinleyici, ikinci pencere)
  // kısa süre açık tutarsa rename EPERM/EBUSY/EACCES verir; kısa aralıkla yeniden denenir.
  var RENAME_DENEME = 5, RENAME_BEKLE_MS = 20;
  function renameDene(realFs, kaynak, hedef) {
    for (var i = 1; ; i++) {
      try { realFs.renameSync(kaynak, hedef); return; } catch (e) {
        if (i >= RENAME_DENEME || !e || (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES')) throw e;
        bekleMs(RENAME_BEKLE_MS);
      }
    }
  }
  function bekleMs(ms) { var son = Date.now() + ms; while (Date.now() < son) { /* kısa eşzamanlı bekleme */ } }

  /**
   * Kapak kipinde ImWin32 okuma/yazma kancası. Yazma: kısa kilit (`ImWin32.dll.lock`, wx) altında
   * asıl taze okunur → karar → geçici dosya + rename. Her hata yazmayı ATLATIR, geçici dosya
   * silinir, asıl yerinde kalır (eski "aynen yaz" yoluna DÜŞÜLMEZ — 13b5bfd incelemesi K1).
   */
  function kapakKancasi(shim, realFs, pathMod, R, KAPAK) {
    var P = shim.promises;
    var imwinMi = function (p) { var r = R.rel(p); return r != null && IMWIN_RE.test(String(r).replace(/\\/g, '/')); };
    var kodlamaVar = function (o) { return typeof o === 'string' || !!(o && typeof o === 'object' && o.encoding); };
    var suzulmus = function (p) {
      var ham = realFs.readFileSync(R.toRead(p), 'utf8');
      var c = imwinCoz(ham); if (!c) return null;
      var s = menuSuz(c.xml, KAPAK); if (s == null) return null;
      return imwinYaz(s, c.n, c.r);
    };
    /** @returns {'yazildi'|'aynen'|'atlandi'} — 'aynen' ise çağıran eski yazma yolunu kullanır. */
    var kapakYaz = function (p, veri) {
      var hedef = R.toWork(p);
      var kilit = hedef + '.lock';
      var fd = null;
      for (var i = 0; i < KILIT_DENEME && fd == null; i++) {
        try { fd = realFs.openSync(kilit, 'wx'); } catch (e) {
          if (!e || e.code !== 'EEXIST') { kapakUyar('kilit', e); return 'atlandi'; }
          try { if (Date.now() - realFs.statSync(kilit).mtimeMs > KILIT_BAYAT_MS) realFs.unlinkSync(kilit); } catch (_) { /* yarış: başkası sildi */ }
          bekleMs(KILIT_BEKLE_MS);
        }
      }
      if (fd == null) { kapakUyar('kilit alınamadı', { code: 'EEXIST' }); return 'atlandi'; }
      var gecici = null;
      try {
        var asilHam = null;
        try { asilHam = realFs.readFileSync(R.toRead(p), 'utf8'); } catch (e) { kapakUyar('asıl okunamadı', e); }
        var k = yazmaKarari(asilHam, veri, KAPAK);
        if (k.tur === 'aynen') return 'aynen';
        if (k.tur === 'reddet') { kapakUyar('yazma reddedildi: ' + k.neden); return 'atlandi'; }
        gecici = hedef + '.empp-' + ((typeof process !== 'undefined' && process.pid) || 0) + '-' + Math.random().toString(36).slice(2);
        realFs.writeFileSync(gecici, k.metin, 'utf8');
        renameDene(realFs, gecici, hedef);
        gecici = null;
        return 'yazildi';
      } catch (e) {
        kapakUyar('yazılamadı', e);
        return 'atlandi';
      } finally {
        if (gecici) { try { realFs.unlinkSync(gecici); } catch (e) { kapakUyar('geçici silinemedi', e); } }
        try { realFs.closeSync(fd); } catch (e) { kapakUyar('kilit kapanmadı', e); }
        try { realFs.unlinkSync(kilit); } catch (e) { kapakUyar('kilit silinemedi', e); }
      }
    };
    var rS = shim.readFileSync, rA = shim.readFile, wS = shim.writeFileSync, wA = shim.writeFile;
    shim.readFileSync = function (p, o) {
      if (imwinMi(p)) {
        try { var s = suzulmus(p); if (s != null) return kodlamaVar(o) ? s : Buffer.from(s, 'utf8'); } catch (e) { kapakUyar('okuma', e); }
      }
      return rS.apply(this, arguments);
    };
    shim.readFile = function (p, o, cb) {
      if (typeof o === 'function') { cb = o; o = undefined; }
      if (imwinMi(p) && typeof cb === 'function') {
        try {
          var s = suzulmus(p);
          if (s != null) { var v = kodlamaVar(o) ? s : Buffer.from(s, 'utf8'); setTimeout(function () { cb(null, v); }, 0); return; }
        } catch (e) { kapakUyar('okuma', e); }
      }
      return o === undefined ? rA.call(this, p, cb) : rA.call(this, p, o, cb);
    };
    shim.writeFileSync = function (p, veri) {
      if (imwinMi(p) && kapakYaz(p, veri) !== 'aynen') return undefined;
      return wS.apply(this, arguments);
    };
    shim.writeFile = function (p, veri) {
      var cb = arguments[arguments.length - 1];
      if (imwinMi(p) && typeof cb === 'function' && kapakYaz(p, veri) !== 'aynen') {
        setTimeout(function () { cb(null); }, 0);
        return undefined;
      }
      return wA.apply(this, arguments);
    };
    if (P) {
      var prF = P.readFile, pwF = P.writeFile;
      P.readFile = function (p, o) {
        if (imwinMi(p)) {
          try { var s = suzulmus(p); if (s != null) return Promise.resolve(kodlamaVar(o) ? s : Buffer.from(s, 'utf8')); } catch (e) { kapakUyar('okuma', e); }
        }
        return prF.apply(P, arguments);
      };
      P.writeFile = function (p, veri) {
        if (imwinMi(p) && kapakYaz(p, veri) !== 'aynen') return Promise.resolve();
        return pwF.apply(P, arguments);
      };
    }
    return { suzulmus: suzulmus };
  }

  function createShim(realFs, pathMod, WORK, BASE, ORTU, KAPAK) {
    var R = makeResolver(pathMod, realFs, WORK, BASE, ORTU);
    /** Örtünün getirdiği adı (Dirent isteniyorsa) dizin/dosya bilgisiyle sanal girdiye çevirir. */
    function sanal(ad, L, opts) {
      if (!(opts && typeof opts === 'object' && opts.withFileTypes)) return ad;
      var dz = !!(L && L.dizinMi(ad));
      return { name: ad, isFile: function () { return !dz; }, isDirectory: function () { return dz; },
        isSymbolicLink: function () { return false; } };
    }
    var shim = {};
    Object.keys(realFs).forEach(function (k) {
      var v = realFs[k];
      if (typeof v !== 'function') { shim[k] = v; return; }
      if (WRITE_ALL.indexOf(k) !== -1) shim[k] = function () { var a = Array.prototype.slice.call(arguments); a[0] = R.toWork(a[0]); return v.apply(realFs, a); };
      else if (WRITE_TWO.indexOf(k) !== -1) shim[k] = function () { var a = Array.prototype.slice.call(arguments); a[0] = R.toRead(a[0]); a[1] = R.toWork(a[1]); return v.apply(realFs, a); };
      else if (COPY.indexOf(k) !== -1) shim[k] = function () { var a = Array.prototype.slice.call(arguments); a[0] = R.toRead(a[0]); a[1] = R.toWork(a[1]); return v.apply(realFs, a); };
      else if (OPEN.indexOf(k) !== -1) shim[k] = function () { var a = Array.prototype.slice.call(arguments); var f = String(a[1] || 'r'); a[0] = /[wa+]/.test(f) ? R.toWork(a[0]) : R.toRead(a[0]); return v.apply(realFs, a); };
      else if (k === 'readdirSync') shim[k] = function (p, opts) {
        // Dizin listesi: work + paket BİRLEŞİMİ (yalnız work'e bakınca paket içerikleri kayboluyordu)
        var r = R.rel(p);
        // Örtü varken sayfanın KENDİ dizini (BASE) de birleşik listelenir (eklenen/gizli kitaplar).
        if (r == null && ORTU && typeof p === 'string' && pathMod.resolve(p) === pathMod.resolve(BASE)) r = '';
        if (r == null) return v.call(realFs, p, opts);
        var seen = {}, out = [];
        var ekle = function (list) {
          list.forEach(function (ent) { var name = typeof ent === 'string' ? ent : ent.name; if (!seen[name]) { seen[name] = 1; out.push(ent); } });
        };
        var oku = function (d) { try { return v.call(realFs, d, opts); } catch (e) { return []; } };
        ekle(oku(pathMod.join(WORK, r)));
        var bYol = pathMod.join(BASE, r);
        var L = null;
        if (ORTU) { try { L = ORTU.liste(bYol); } catch (e) { L = null; } }
        if (L && L.tam) {
          // G ile eklenen kitabın dizini: listesi TAMAMEN örtüden (pakette yok).
          ekle(L.adlar.map(function (ad) { return sanal(ad, L, opts); }));
          return out;
        }
        var taban = oku(bYol);
        if (L && L.cikar.length) {
          taban = taban.filter(function (ent) { var n = String(typeof ent === 'string' ? ent : ent.name).toLowerCase(); return L.cikar.indexOf(n) === -1; });
        }
        ekle(taban);
        if (L) ekle(L.adlar.map(function (ad) { return sanal(ad, L, opts); }));
        if (!out.length) return v.call(realFs, bYol, opts); // ENOENT'i gerçek fs fırlatsın
        return out;
      };
      else if (k === 'readdir') shim[k] = function (p, opts, cb) {
        if (typeof opts === 'function') { cb = opts; opts = undefined; }
        try { var res = shim.readdirSync(p, opts); if (cb) cb(null, res); } catch (e) { if (cb) cb(e); }
      };
      else shim[k] = function () { var a = Array.prototype.slice.call(arguments); if (typeof a[0] === 'string') a[0] = R.toRead(a[0]); return v.apply(realFs, a); };
    });
    if (realFs.promises) {
      var P = realFs.promises, sp = {};
      Object.keys(P).forEach(function (k) {
        var v = P[k]; if (typeof v !== 'function') { sp[k] = v; return; }
        if (WRITE_ALL.indexOf(k) !== -1) sp[k] = function () { var a = Array.prototype.slice.call(arguments); a[0] = R.toWork(a[0]); return v.apply(P, a); };
        else if (WRITE_TWO.indexOf(k) !== -1 || COPY.indexOf(k) !== -1) sp[k] = function () { var a = Array.prototype.slice.call(arguments); a[0] = R.toRead(a[0]); a[1] = R.toWork(a[1]); return v.apply(P, a); };
        else if (k === 'readdir' && ORTU) sp[k] = function (p, opts) {
          // Örtü varken promises.readdir de birleşik listeyi verir (tek dizine toRead eklenen
          // kitapta nesne deposunu listelerdi).
          return new Promise(function (coz, red) { try { coz(shim.readdirSync(p, opts)); } catch (e) { red(e); } });
        };
        else sp[k] = function () { var a = Array.prototype.slice.call(arguments); if (typeof a[0] === 'string') a[0] = R.toRead(a[0]); return v.apply(P, a); };
      });
      shim.promises = sp;
    }
    shim.__empp = { WORK: WORK, BASE: BASE, ORTU: ORTU || null, KAPAK: KAPAK || null };
    if (KAPAK) shim.__empp.kapak = kapakKancasi(shim, realFs, pathMod, R, String(KAPAK));
    return shim;
  }

  /**
   * fetch() yönlendirmesi: uygulama anahtar deposunu (classlibraries/ImWin32.dll) fs ile YAZIP
   * fetch ile OKUYOR (Windows'ta aynı klasör). Göreli / paket-içi URL'ler önce WORK'te aranır;
   * varsa dosya oradan servis edilir, yoksa gerçek fetch. (2026-08-27 canlı: anahtar yazıldı ama
   * açılışta paketteki boş dosya okunup kod tekrar soruldu.)
   */
  function workPathForUrl(url, pathMod, realFs, WORK, BASE) {
    try {
      if (typeof url !== 'string' || !url) return null;
      var u = url.split(/[?#]/)[0];
      if (/^(https?|data|blob|ws|wss):/i.test(u)) return null;
      var rel = null;
      if (/^file:/i.test(u)) {
        var fsPath = decodeURIComponent(u.replace(/^file:\/\//i, ''));
        // Windows file URL'si: file:///C:/… → "/C:/…" — baştaki "/" sürücü harfinden önce atılır.
        if (/^\/[a-zA-Z]:[\\/]/.test(fsPath)) fsPath = fsPath.slice(1);
        var r = pathMod.relative(BASE, fsPath);
        if (r && !r.startsWith('..') && !pathMod.isAbsolute(r)) rel = r;
      } else {
        rel = decodeURIComponent(u).replace(/^\.\//, '').replace(/^\/+/, '');
      }
      if (!rel) return null;
      var w = pathMod.join(WORK, rel);
      return realFs.existsSync(w) && realFs.statSync(w).isFile() ? w : null;
    } catch (e) { return null; }
  }

  /** A1: `?kapak` kipinde ImWin32.dll fetch'i süzülmüş menüyle cevaplanır (motor menüyü fetch ile okur). */
  // Bozuk % dizisi (URIError) ya da beklenmeyen girdi → null: kapak kipinde fetch ÇÖKMEZ (Ö2).
  function kapakFetchYolu(url, pathMod, realFs, WORK, BASE) {
    try {
      if (typeof url !== 'string' || !url) return null;
      var u = url.split(/[?#]/)[0];
      if (/^(https?|data|blob|ws|wss):/i.test(u)) return null;
      var rel = /^file:/i.test(u)
        ? pathMod.relative(BASE, decodeURIComponent(u.replace(/^file:\/\//i, '')).replace(/^\/([a-zA-Z]:[\\/])/, '$1'))
        : decodeURIComponent(u).replace(/^\.\//, '').replace(/^\/+/, '');
      if (!rel || rel.startsWith('..') || !IMWIN_RE.test(rel.replace(/\\/g, '/'))) return null;
      return rel;
    } catch (e) { return null; }
  }

  function installFetch(win, realFs, pathMod, WORK, BASE, KAPAK, ORTU) {
    var realFetch = win.fetch;
    if (typeof realFetch !== 'function' || realFetch.__empp) return;
    // Kapak kipi okuması fs okumasıyla AYNI çözücüyü kullanır (WORK → örtü → paket).
    var kapakR = KAPAK ? makeResolver(pathMod, realFs, WORK, BASE, ORTU || null) : null;
    var wrapped = function (input, init) {
      var url = (input && typeof input === 'object' && 'url' in input) ? input.url : input;
      if (KAPAK) {
        var kr = kapakFetchYolu(url, pathMod, realFs, WORK, BASE);
        if (kr) {
          try {
            var ham = realFs.readFileSync(kapakR.toRead(kr), 'utf8');
            var c = imwinCoz(ham), s = c ? menuSuz(c.xml, String(KAPAK)) : null;
            if (s != null) {
              return Promise.resolve(new win.Response(imwinYaz(s, c.n, c.r), { status: 200,
                headers: { 'Content-Type': 'application/octet-stream', 'X-EMPP-Source': 'kapak' } }));
            }
          } catch (e) { kapakUyar('fetch', e); /* düş: süzmesiz yol */ }
        }
      }
      var w = workPathForUrl(url, pathMod, realFs, WORK, BASE);
      if (w) {
        try {
          var buf = realFs.readFileSync(w);
          var body = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          return Promise.resolve(new win.Response(body, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'X-EMPP-Source': 'work' } }));
        } catch (e) { /* düş */ }
      }
      return realFetch.apply(this, arguments);
    };
    wrapped.__empp = true;
    win.fetch = wrapped;
  }

  /**
   * İçerik güncelleme kancası (Faz 2, 2026-09-24): paket kökünde `empp-icerik-guncelleme.js`
   * VARSA (paketleyici `src/packaging/icerik-guncelleme.js` koyar) renderer parçasını kurar:
   * `window.require('adm-zip')` açma hedefi WORK'e, açma doğrulaması, sahte sürüm ilerletme
   * süzgeci. Dosya YOKSA hiçbir şey değişmez (eski paketler birebir aynı davranır).
   * Windows'ta da çağrılır (2026-09-26, sözleşme G1).
   * `kok` = uygulama kökü (alt-kitap sayfasında BASE'in `__emppSubBook` kadar yukarısı).
   */
  function icerikKancasi(win, realRequire, realFs, pathMod, R, WORK, kok) {
    try {
      var modul = pathMod.join(kok, 'empp-icerik-guncelleme.js');
      if (!realFs.existsSync(modul)) return null;
      return realRequire(modul).rendererKur(win, { R: R, realFs: realFs, pathMod: pathMod, WORK: WORK, realRequire: realRequire });
    } catch (e) {
      try { console.warn('[empp-fs-shim] içerik kancası kurulamadı:', e && e.message); } catch (_) {}
      return null;
    }
  }

  /**
   * G örtüsü okuyucusu (renderer). Ana süreç kurmadıysa (env yok) ya da G modülü pakette yoksa null.
   * Ana sürecin yüklediği SÜRÜMLE aynı değilse de null (oturum ortasında uygulanan güncelleme).
   */
  function ortuOkuyucu(realRequire, realFs, pathMod, proc, kok) {
    try {
      var env = (proc && proc.env) || {};
      var ortuKoku = env.EMPP_G_ORTU_KOKU_ETKIN;
      if (!ortuKoku) return null;
      var modul = pathMod.join(kok, 'empp-set-guncelleyici.js');
      if (!realFs.existsSync(modul)) return null;
      var g = realRequire(modul);
      if (!g || typeof g.ortuFsOkuyucu !== 'function') return null;
      return g.ortuFsOkuyucu({ kok: kok, ortuKoku: ortuKoku, surum: env.EMPP_G_ORTU_SURUM_ETKIN || '', fsSenkron: realFs });
    } catch (e) {
      try { console.warn('[empp-fs-shim] G örtüsü okuyucusu kurulamadı:', e && e.message); } catch (_) {}
      return null;
    }
  }

  function kokBul(pathMod, BASE, subBook) {
    return subBook ? pathMod.resolve(BASE, subBook.split('/').map(function () { return '..'; }).join('/')) : BASE;
  }

  function install(win) {
    try {
      if (!win || typeof win.require !== 'function') return null; // web/Capacitor: shim gereksiz
      if (win.__emppFsShim) return win.__emppFsShim;
      var realRequire = win.require;
      var pathMod = realRequire('path');
      var realFs = realRequire('fs');
      var proc = (typeof process !== 'undefined') ? process : null;
      var BASE = (typeof __dirname === 'string' && __dirname) ? __dirname : pathMod.dirname((win.location && win.location.pathname) || '/');
      // EMPP_FS_SHIM_WINDOWS_ETKIN (2026-09-26, Windows paketleme sözleşmesi G1/G2): shim Windows'ta
      // da kurulur. Eskiden burada `win32 → return null` vardı: yayıncı motoru aktivasyonu
      // (classlibraries/ImWin32.dll, imKeys.dll), kullanıcı verisini (temp/data/storage.im) ve
      // İmpark içerik güncellemesini (assets/<id>) KURULUM DİZİNİNE yazıyordu; tam sürüm kurulumu
      // (`RMDir /r $INSTDIR`) hepsini siliyor, K kanalı da adm-zip olmadığı için açılamıyordu.
      // Artık yazmalar userData/work'e, okumalar önce WORK sonra paket — mac/Pardus ile aynı model.
      var WORK_ROOT = (proc && proc.env && proc.env.EMPP_WORK_DIR) || null;
      if (!WORK_ROOT) {
        var home = (proc && proc.env && (proc.env.HOME || proc.env.USERPROFILE)) || '';
        WORK_ROOT = pathMod.join(home, '.empp-work');
      }
      // K9 (2026-09-09, Pardus/.impark kaniti): SET alt-kitaplarinda BASE (=__dirname)
      // sayfanin KENDI dizinidir (örn. .../app.asar/book1) — ama eskiden WORK HER
      // ZAMAN tek bir kok dizindi; goreli yazmalar (rel() BASE'e gore hesaplaniyor,
      // "book1" segmentini KAYBEDIYOR) tum alt-kitaplar icin AYNI WORK/... yoluna
      // dusuyordu -> book1'in storage.im'ini book3 de goruyordu (K6 sinifi
      // carpisma). packagingService.js her alt-kitap sayfasina `window.__emppSubBook`
      // (kendi ad-alani, örn. 'book1') enjekte eder; burada WORK bununla onceklenir.
      // Kok sayfada bu degisken YOK -> WORK = WORK_ROOT, eski davranisla BIREBIR
      // ayni (regresyon yok, `fs-shim-subbook.test.js`'te test edilir).
      var subBook = (typeof win.__emppSubBook === 'string' && win.__emppSubBook) ? win.__emppSubBook : '';
      var WORK = subBook ? pathMod.join(WORK_ROOT, subBook) : WORK_ROOT;
      var kok = kokBul(pathMod, BASE, subBook);
      var ORTU = ortuOkuyucu(realRequire, realFs, pathMod, proc, kok);
      // A1 (2026-10-05): sf425 kabuğu tek motoru `?kapak=<ID>` ile açar → menü o kapağa süzülür.
      var KAPAK = kapakOku(win.location && win.location.search);
      var shim = createShim(realFs, pathMod, WORK, BASE, ORTU, KAPAK);
      win.require = function (name) { return name === 'fs' ? shim : realRequire.apply(this, arguments); };
      installFetch(win, realFs, pathMod, WORK, BASE, KAPAK, ORTU);
      Object.keys(realRequire).forEach(function (k) { try { win.require[k] = realRequire[k]; } catch (e) {} });
      win.__emppFsShim = shim;
      icerikKancasi(win, realRequire, realFs, pathMod, makeResolver(pathMod, realFs, WORK, BASE, ORTU), WORK, kok);
      // G köprüsü (2026-10-21): eski ana süreçte güncelleme inince yeniden başlat + aynı sayfa.
      try { win.__emppGKopru = gKopruKur({ win: win, realRequire: realRequire, realFs: realFs, pathMod: pathMod, proc: proc, kok: kok, subBook: subBook }); } catch (e) {}
      return shim;
    } catch (e) {
      try { console.warn('[empp-fs-shim] kurulamadı:', e && e.message); } catch (_) {}
      return null;
    }
  }

  /* ======================================================================
   * G KÖPRÜSÜ — eski ana süreç için yeniden başlatma (2026-10-21)
   *
   * SORUN (ProBook ölçümü): sahadaki paketlerin ana süreci (main.js + asar içindeki
   * empp-set-guncelleyici.js) G güncellemesini açılışta indirir ama örtü durumunu yalnız `ready`
   * anında yükler; yeni motor ancak bir SONRAKİ açılışta görünür. Ana süreç kodu G ile değişmez
   * (asar; ORTU_ETKISIZ_KOK). IPC/preload/remote yok. Renderer'da nodeIntegration açık, bağlam
   * yalıtımı kapalı (main.js webPreferences) → bu dosya (G kabuğu, file: ile örtüden sunulur)
   * yeni durumu görünce uygulamayı KENDİSİ yeniden başlatır: child_process ile aynı ikili +
   * window.close() (main.js `window-all-closed` → app.quit). ProBook'ta ölçüldü: yeni süreç yeni
   * örtüyü sunar.
   *
   * YENİ İSTEMCİ VARSA HİÇ ÇALIŞMAZ: paketteki G modülü `canliYenilemeyiBaslat` taşıyorsa ana süreç
   * pencereyi kendisi yeniler (aynı oturum, süreç değişmez).
   *
   * KURALLAR (canlı yenileme ile AYNI): gizli → hemen; görünür + etkinlik yok + 20 sn etkileşim yok
   * → hemen; meşgul → 10 sn geri sayımlı rozet · Şimdi · Sonra ("Sonra" = bu sürüm için otomatik
   * yok, rozet elle kalır); İNDİR sürerken bekler.
   * SAYFA: yeniden başlatmadan önce açık sayfa (kitap + defaultPageNo) localStorage'a yazılır; yeni
   * sürecin kök sayfası kaydı BİR KEZ okur, siler ve o sayfaya gider.
   * DÖNGÜ (21.10 inceleme): sürüm başına EN ÇOK BİR yeniden başlatma (`empp-g-yb` = hedef sürüm) VE
   * sürümden bağımsız iki yeniden başlatma arası en az 10 dk (`empp-g-yb-zaman`). Anahtarlar SABİT:
   * kök yolu girmez (AppImage doğrudan koşuda kök her açılışta değişir: /tmp/.mount_XXXX).
   * localStorage okunamaz / yazılamazsa yeniden başlatma YOK.
   * BAŞLATMA: ikili var ve çalıştırılabilir değilse, ya da süreç başlatılamazsa pencere KAPANMAZ.
   * Yeni süreç eski ana süreç çıkınca başlar (`kill -0`, en çok 60 sn; çıkmazsa başlamaz).
   * ETKİLEŞİM: son etkileşim ve "Sonra" sayfa değişince sıfırlanmaz (localStorage); oynayan
   * video/ses meşgul sayılır.
   * UZAKTAN KAPATMA: imzalı manifestte `kopru: false` → o sürüm için köprü çalışmaz.
   * GÜNLÜK: her karar `<örtü>/empp-guncelleme.log`'a (ana süreçle aynı dosya) tek satır.
   * Kapatma: EMPP_G_CANLI_YENILEME=0. YALNIZ Linux (Pardus): Windows (yerinde kip) ve macOS
   * kapsam dışı — mac renderer'ında `process.execPath` ana ikili değil, "Electron Helper
   * (Renderer)" (inceleme ölçümü: exec çıkış 133, uygulama açılmaz).
   * ====================================================================== */
  var GK_SURE_MS = 600000;      // açılıştan sonra en çok 10 dk bakılır (G açılışta bir kez koşar)
  var GK_ARA_MS = 5000;         // etkin.json yoklama aralığı
  var GK_ETKILESIM_MS = 20000;
  var GK_GERI_SAYIM_SN = 10;
  var GK_DONUS_MS = 120000;     // dönüş kaydı bu süreden eskiyse yok sayılır
  var GK_HIZ_MS = 600000;       // iki yeniden başlatma arası en az 10 dk (sürümden bağımsız)
  // Eski ana süreç en çok bu kadar beklenir; çıkmazsa başlatma yok. 60 sn (2. inceleme D1): yavaş
  // Pardus diskinde LevelDB/önbellek boşaltma 15 sn'yi aşabilir; aşınca yeni süreç hiç açılmıyordu.
  var GK_BEKLE_TAVAN_SN = 60;
  var GK_DONUS = 'empp-g-donus';
  var GK_YB = 'empp-g-yb';                // son yeniden başlatılan sürüm
  var GK_YB_ZAMAN = 'empp-g-yb-zaman';    // son yeniden başlatma anı (ms)
  // Döngü bekçisinin İKİNCİ kaydı (2. inceleme Y2): okuyucu localStorage'ı silse de bekçi kalır.
  // `<örtü kökü>/empp-g-yb.json` = {surum, zaman}; karar: localStorage YA DA dosya "yapıldı / 10 dk
  // içinde" diyorsa yeniden başlatma yok.
  var GK_YB_DOSYA = 'empp-g-yb.json';
  var GK_ETKILESIM = 'empp-g-etkilesim';  // son kullanıcı etkileşimi (ms), sayfalar arası
  var GK_SONRA = 'empp-g-sonra';          // "Sonra" denen sürüm
  var GK_GUNLUK = 'empp-guncelleme.log';  // ana süreç ORTU_GUNLUK ile aynı ad
  /**
   * Yeni süreci başlatan kabuk betiği. $0 = ikili, $1 = eski ana pid, $2 = günlük dosyası,
   * kalan = argv. Eski süreç (zombi değilse) yaşadıkça 1 sn bekler, en çok GK_BEKLE_TAVAN_SN;
   * hâlâ yaşıyorsa günlüğe yazar ve başlatmaz (tek örnek kilidi / LevelDB yarışı yok). Ana pid
   * bilinmiyorsa (0) 2 sn bekler.
   */
  var GK_BETIK = 'canli() { [ "$1" -gt 1 ] 2>/dev/null || return 1; kill -0 "$1" 2>/dev/null || return 1; '
    + 's=""; read -r s < "/proc/$1/stat" 2>/dev/null; case "$s" in *") Z "*) return 1;; esac; return 0; }; '
    + 'p="$1"; g="$2"; shift 2; n=0; [ "$p" -gt 1 ] 2>/dev/null || sleep 2; '
    + 'while [ "$n" -lt ' + GK_BEKLE_TAVAN_SN + ' ] && canli "$p"; do sleep 1; n=$((n+1)); done; '
    + 'if canli "$p"; then [ -n "$g" ] && echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) [empp-g-kopru] eski süreç $p '
    + GK_BEKLE_TAVAN_SN + ' sn içinde çıkmadı — yeni süreç başlatılmadı" >> "$g" 2>/dev/null; exit 3; fi; '
    + 'exec "$0" "$@"';

  /** KARAR — SAF (ana süreçteki canliKarar ile aynı sıra). */
  function gkKarar(g) {
    if (!g || g.yapildi) return 'yok';
    if (g.indirme) return 'bekle';
    if (g.sonra) return 'rozet-elle';
    if (g.gizli) return 'yenile';
    if (g.etkinlik) return 'rozet';
    var son = Number(g.sonEtkilesim) || 0;
    if (son > 0 && (Number(g.simdi) || 0) - son < GK_ETKILESIM_MS) return 'rozet';
    return 'yenile';
  }

  /** Açık etkinlik / indirme / okunan sayfa (ana süreçteki rYokla ile aynı ölçüt). */
  function gkYokla(win) {
    var D = win.document, r = { gizli: !!(D && D.hidden), etkinlik: false, indirme: false, sira: null };
    try {
      var s = win.zkitapState;
      if (s) {
        if ((s.activity && s.activity.selectedActivity)
          || (s.interactionActivity && s.interactionActivity.selectedActivity)) r.etkinlik = true;
        if (s.page && typeof s.page.id === 'number' && s.page.id >= 0 && Math.floor(s.page.id) === s.page.id) r.sira = s.page.id;
        var cu = s.module && s.module.checkUpdates;
        if (cu) for (var k in cu) { if (cu[k] && cu[k].status === 'START') r.indirme = true; }
      }
    } catch (e) {}
    try { if (win.interactionFullscreen) r.etkinlik = true; } catch (e) {}
    try {
      var ler = D.querySelectorAll('iframe, [role="dialog"], [aria-modal="true"], dialog[open]');
      for (var i = 0; i < ler.length; i++) {
        var el = ler[i];
        if (el.id === 'empp-g-surum') continue;
        if (el.tagName === 'IFRAME' && /[?&]prefetch=1/.test(el.getAttribute('src') || '')) continue;
        var b = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (b && (b.width < 2 || b.height < 2)) continue;
        r.etkinlik = true; break;
      }
    } catch (e) {}
    // Oynayan video / ses meşguldür (21.10 inceleme: öğretmen video oynatırken 20 sn dokunmaz).
    try {
      var md = D.querySelectorAll('video, audio');
      for (var j = 0; j < md.length; j++) {
        if (md[j] && md[j].paused === false && !md[j].ended) { r.etkinlik = true; break; }
      }
    } catch (e) {}
    return r;
  }

  /** Paket kökünden göreli sayfa adresi; okunan sayfa varsa defaultPageNo = sıra + 1. SAF. */
  function gkDonusAdresi(sayfaYolu, arama, kok, pathMod, sira) {
    var rel = pathMod.relative(kok, sayfaYolu);
    if (!rel || rel.indexOf('..') === 0 || pathMod.isAbsolute(rel)) return null;
    rel = rel.split(pathMod.sep).join('/');
    var q = String(arama || '').replace(/^\?/, '');
    var parca = q ? q.split('&').filter(function (p) { return p && p.split('=')[0] !== 'defaultPageNo'; }) : [];
    if (typeof sira === 'number' && sira >= 0 && Math.floor(sira) === sira) parca.push('defaultPageNo=' + (sira + 1));
    return rel + (parca.length ? '?' + parca.join('&') : '');
  }

  /**
   * Ana sürecin argv'si (Linux /proc zinciri: renderer → [zygote] → ana). Kullanıcı bayrakları
   * (ör. --no-sandbox, --user-data-dir) korunur; `--type=` taşıyan yardımcı süreç atlanır.
   * Chromium süreç adını değiştirir (setproctitle): /proc/<pid>/cmdline argv'yi NUL ile değil,
   * TEK dizgede boşlukla birleşik verir ("<exe> --a --b"; ProBook ölçümü 21.10) → dizge exe ile
   * başlıyorsa geri kalan "--" önündeki boşluklardan bölünür (değer içindeki boşluk korunur).
   * Bulunamazsa {pid: 0, argv: []}. SAF (fs enjekte). `pid` = ana süreç (yeni süreç onun çıkışını bekler).
   */
  function gkAnaSurec(fsS, pid, execPath) {
    try {
      var p = pid;
      for (var i = 0; i < 6 && p > 1; i++) {
        var stat = String(fsS.readFileSync('/proc/' + p + '/stat', 'utf8'));
        var ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        var cmd = String(fsS.readFileSync('/proc/' + ppid + '/cmdline', 'utf8')).split('\0').filter(function (x) { return x !== ''; });
        if (cmd.length === 1 && execPath && cmd[0].indexOf(execPath + ' ') === 0) {
          cmd = [execPath].concat(cmd[0].slice(execPath.length + 1).split(/ (?=--)/).filter(function (x) { return x !== ''; }));
        }
        var exe = ''; try { exe = String(fsS.readlinkSync('/proc/' + ppid + '/exe')); } catch (e) { exe = ''; }
        if (cmd.length && (cmd[0] === execPath || exe === execPath) && !cmd.some(function (a) { return a.indexOf('--type=') === 0; })) return { pid: ppid, argv: cmd.slice(1) };
        p = ppid;
      }
    } catch (e) {}
    return { pid: 0, argv: [] };
  }

  /** Ana sürecin argv'si (gkAnaSurec'in argv alanı). SAF. */
  function gkAnaArgv(fsS, pid, execPath) { return gkAnaSurec(fsS, pid, execPath).argv; }

  /**
   * Uzaktan kapatma: etkin durumun İMZALI manifestinde `kopru: false` var mı? Manifest, imzası
   * doğrulanmış etkin durumun (`d`) nesne deposundan okunur; adı sha256'sıdır (yeniden denetlenir).
   * Okunamazsa false (durum zaten imza kapısından geçti). SAF (fs enjekte).
   */
  function gkKopruKapali(fsS, pathMod, ortuKoku, d, g) {
    try {
      var etkin = JSON.parse(String(fsS.readFileSync(pathMod.join(ortuKoku, (g && g.ORTU_ETKIN) || 'etkin.json'), 'utf8')));
      var ad = String((etkin && etkin.manifest) || '');
      if (!/^[0-9a-f]{64}\.json$/.test(ad) || !d || !d.nesneKoku) return false;
      var ham = fsS.readFileSync(pathMod.join(d.nesneKoku, ad));
      if (g && typeof g.sha256 === 'function' && g.sha256(ham) !== ad.slice(0, 64)) return false;
      var m = JSON.parse(String(ham));
      return !!m && m.kopru === false;
    } catch (e) { return false; }
  }

  /**
   * Başlatılacak ikili: süreç bağlanmış AppImage dizininin (APPDIR) İÇİNDEN koşuyorsa bağlama ana
   * süreçle düşer → APPIMAGE dosyası başlatılır; değilse (kurulu kopya, ölçüm 21.10: .impark AppRun'ı
   * ~/DijiTap altındaki kurulu ikiliyi başlatır) execPath. SAF.
   */
  function gkIkili(proc, pathMod) {
    var env = (proc && proc.env) || {};
    var exe = String((proc && proc.execPath) || '');
    if (env.APPIMAGE && env.APPDIR) {
      var r = pathMod.relative(env.APPDIR, exe);
      if (r && r.indexOf('..') !== 0 && !pathMod.isAbsolute(r)) return env.APPIMAGE;
    }
    return exe;
  }

  /**
   * Dönüş kaydını BİR KEZ okur ve siler; kök sayfadaysa kayıttaki sayfaya gider. Gidilen adres ya da
   * null. Kayıttaki adres KÖK-GÖRELİ; kök yolu karşılaştırılmaz (AppImage doğrudan koşuda kök her
   * açılışta değişir).
   */
  function gkDonus(win, ls, kok, pathMod, urlMod, simdi, subBook) {
    var ham = null;
    try { ham = ls.getItem(GK_DONUS); } catch (e) { return null; }
    if (ham == null) return null;
    try { ls.removeItem(GK_DONUS); } catch (e) {}
    var d = null;
    try { d = JSON.parse(ham); } catch (e) { return null; }
    if (!d || typeof d.adres !== 'string' || !d.adres) return null;
    if (!(simdi - Number(d.zaman || 0) >= 0 && simdi - Number(d.zaman || 0) < GK_DONUS_MS)) return null;
    if (subBook) return null; // kitap sayfası zaten açık
    if (/^[a-z]+:|^\/|(^|\/)\.\.(\/|$)/i.test(d.adres)) return null;
    var hedef = urlMod.pathToFileURL(pathMod.join(kok, d.adres.split('?')[0])).toString()
      + (d.adres.indexOf('?') >= 0 ? d.adres.slice(d.adres.indexOf('?')) : '');
    try { win.location.replace(hedef); } catch (e) { return null; }
    return hedef;
  }

  /** Rozet — ana süreçteki rRozet ile aynı görünüm; karar `cb('simdi'|'sure'|'sonra'|'kapat')`. */
  function gkRozet(win, geriSayim, cb) {
    var D = win.document;
    var eski = D.getElementById('empp-g-surum');
    if (eski && eski.parentNode) eski.parentNode.removeChild(eski);
    if (!D.getElementById('empp-g-surum-css')) {
      var css = D.createElement('style');
      css.id = 'empp-g-surum-css';
      css.textContent = '#empp-g-surum{position:fixed;left:50%;bottom:20px;'
        + 'transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;'
        + 'gap:10px;max-width:calc(100vw - 32px);padding:10px 10px 10px 16px;'
        + 'border-radius:10px;background:#1f2430;color:#f2f4f8;'
        + 'font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;'
        + 'box-shadow:0 6px 24px rgba(0,0,0,.28)}'
        + '#empp-g-surum button{font:inherit;border:0;border-radius:7px;cursor:pointer}'
        + '#empp-g-surum .bk-ev{background:#3b82f6;color:#fff;padding:7px 14px}'
        + '#empp-g-surum .bk-ev[disabled]{opacity:.7;cursor:default}'
        + '#empp-g-surum .bk-sonra{background:transparent;color:#aab2c0;padding:7px 10px}'
        + '@media(max-width:420px){#empp-g-surum{left:16px;right:16px;transform:none}}';
      (D.head || D.documentElement).appendChild(css);
    }
    var kutu = D.createElement('div');
    kutu.id = 'empp-g-surum';
    kutu.setAttribute('role', 'status');
    var metin = D.createElement('span');
    var evet = D.createElement('button'); evet.className = 'bk-ev'; evet.type = 'button';
    var sonra = D.createElement('button'); sonra.className = 'bk-sonra'; sonra.type = 'button'; sonra.textContent = 'Sonra';
    var kalan = GK_GERI_SAYIM_SN, sayac = null;
    function yaz() {
      if (sayac) { metin.textContent = 'Kitap güncellendi, ' + kalan + ' sn içinde yeniden açılacak.'; evet.textContent = 'Şimdi'; }
      else { metin.textContent = 'Kitabın yeni sürümü hazır.'; evet.textContent = 'Yenile'; }
    }
    function durdur() { if (sayac) { win.clearInterval(sayac); sayac = null; } }
    evet.addEventListener('click', function () { durdur(); evet.disabled = true; evet.textContent = 'Yenileniyor...'; cb('simdi'); });
    sonra.addEventListener('click', function () {
      if (sayac) { durdur(); yaz(); cb('sonra'); return; }
      if (kutu.parentNode) kutu.parentNode.removeChild(kutu);
      cb('kapat');
    });
    if (geriSayim) {
      sayac = win.setInterval(function () {
        if (!sayac) return;
        kalan -= 1;
        if (kalan > 0) { yaz(); return; }
        durdur(); evet.disabled = true; evet.textContent = 'Yenileniyor...'; cb('sure');
      }, 1000);
    }
    yaz();
    kutu.appendChild(metin); kutu.appendChild(evet); kutu.appendChild(sonra);
    D.body.appendChild(kutu);
    return kutu;
  }

  /**
   * Köprüyü kurar. `o`: {win, realRequire, realFs, pathMod, proc, kok, subBook} + test için
   * {simdi, zamanla, spawn, ls, urlMod}. Dönen nesne durum taşır (test). **İstisna fırlatmaz.**
   * Her karar günlüğe yazılır (`kaydet`): başlat / atla + sebep.
   */
  function gKopruKur(o) {
    var dur = { durum: 'yok', surum: '', karar: [], donus: null, sebep: '', hata: '', gunluk: [] };
    var gunlukYolu = '';
    var bekciYolu = '';
    var simdi = (o && o.simdi) || function () { return Date.now(); };
    var kaydet = function (satir) {
      dur.gunluk.push(satir);
      try { console.info('[empp-g-kopru] ' + satir); } catch (e) {}
      if (!gunlukYolu) return;
      try { o.realFs.appendFileSync(gunlukYolu, new Date(simdi()).toISOString() + ' [empp-g-kopru] ' + satir + '\n'); } catch (e) {}
    };
    try {
      var win = o.win, proc = o.proc || {}, env = proc.env || {}, pathMod = o.pathMod, fsS = o.realFs;
      if (!win || win.top !== win) { dur.durum = 'cerceve'; return dur; }
      // YALNIZ Linux: mac renderer'ında execPath "Electron Helper (Renderer)" (yeniden başlatma
      // uygulamayı kapatır, açmaz); Windows yerinde kip.
      if (!proc.versions || !proc.versions.electron || proc.platform !== 'linux') { dur.durum = 'kapsam-disi'; return dur; }
      if (String(env.EMPP_G_CANLI_YENILEME || '').trim() === '0') { dur.durum = 'kapali'; kaydet('kapalı (EMPP_G_CANLI_YENILEME=0)'); return dur; }
      var ls = o.ls || win.localStorage;
      var urlMod = o.urlMod || o.realRequire('url');
      var zamanla = o.zamanla || function (f, ms) { return win.setTimeout(f, ms); };
      // 1) Dönüş: yeniden başlatılan sürecin kök sayfası kayıttaki sayfaya gider.
      dur.donus = gkDonus(win, ls, o.kok, pathMod, urlMod, simdi(), o.subBook);
      if (dur.donus) { dur.durum = 'donus'; return dur; }
      // 2) Yeni istemci ana süreçte yeniliyorsa köprü yok.
      var g = null;
      try {
        var modul = pathMod.join(o.kok, 'empp-set-guncelleyici.js');
        if (fsS.existsSync(modul)) g = o.realRequire(modul);
      } catch (e) { g = null; dur.hata = String((e && e.message) || e); }
      if (!g || typeof g.ortuDurumuYukle !== 'function') { dur.durum = 'g-yok'; return dur; }
      if (typeof g.canliYenilemeyiBaslat === 'function') { dur.durum = 'yeni-istemci'; return dur; }
      // 3) Örtü kökü (ana süreçle AYNI karar) + ana sürecin sunduğu sürüm. Yedek kök (userData)
      //    YALNIZ ana süreç bir örtü sunmuyorsa ya da tam o kökten sunuyorsa aday: bayat yedek
      //    durum (eski koşudan kalan etkin.json) yeniden başlatma döngüsü doğurmasın.
      var etkinKok = String(env.EMPP_G_ORTU_KOKU_ETKIN || '');
      var adaylar = [];
      var ekle = function (k) {
        if (!k) return;
        var r = pathMod.resolve(String(k));
        if (adaylar.indexOf(r) < 0) adaylar.push(r);
      };
      ekle(etkinKok);
      try {
        var ud = env.EMPP_WORK_DIR ? pathMod.dirname(env.EMPP_WORK_DIR) : '';
        var k = g.kipBelirle({ kok: o.kok, platform: proc.platform, env: env, app: { getPath: function () { return ud; } } });
        if (k && k.tur === 'ortu') {
          ekle(k.ortuKoku);
          if (k.yedek && (!etkinKok || pathMod.resolve(k.yedek) === pathMod.resolve(etkinKok))) ekle(k.yedek);
        }
      } catch (e) { dur.hata = String((e && e.message) || e); }
      if (!adaylar.length) { dur.durum = 'ortu-yok'; return dur; }
      gunlukYolu = pathMod.join(adaylar[0], g.ORTU_GUNLUK || GK_GUNLUK);
      var sunulan = String(env.EMPP_G_ORTU_SURUM_ETKIN || '');
      var basla = simdi(), sonEtkilesim = 0, sonYazim = 0, sonra = false, rozetVar = false, rozetKutu = null;
      // Etkileşim: bu sayfada + sayfalar arası (localStorage, 1 sn kısma) — sayfa değişince sıfırlanmaz.
      var etkilesti = function () {
        var t = simdi();
        sonEtkilesim = t;
        if (t - sonYazim >= 1000 || t < sonYazim) {
          sonYazim = t;
          try { ls.setItem(GK_ETKILESIM, String(t)); } catch (e) {}
        }
      };
      ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'wheel'].forEach(function (ad) {
        try { win.document.addEventListener(ad, etkilesti, { capture: true, passive: true }); } catch (e) {}
      });
      var sonEtkilesimOku = function () {
        var s = 0;
        try { s = Number(ls.getItem(GK_ETKILESIM) || 0) || 0; } catch (e) { s = 0; }
        if (s > simdi()) s = simdi();
        return Math.max(sonEtkilesim, s);
      };
      // "Sonra" bu sürüm için oturum boyunca geçerli (sayfa değişince unutulmaz).
      var sonraMi = function () {
        if (sonra) return true;
        try { return ls.getItem(GK_SONRA) === dur.surum; } catch (e) { return true; }
      };
      var dosyaBekci = function () {
        if (!bekciYolu) return null;
        try {
          var j = JSON.parse(String(fsS.readFileSync(bekciYolu, 'utf8')));
          return j && typeof j === 'object' ? j : null;
        } catch (e) { return null; }
      };
      // Hız sınırı: son yeniden başlatmadan bu yana 10 dk geçmediyse YOK (okunamazsa da yok).
      // Son an = localStorage ile bekçi dosyasının büyüğü.
      var hizSiniri = function () {
        var ham;
        try { ham = ls.getItem(GK_YB_ZAMAN); } catch (e) { return true; }
        var bd = dosyaBekci();
        var son = Math.max(Number(ham || 0) || 0, (bd && Number(bd.zaman)) || 0);
        if (!son) return false;
        var fark = simdi() - son;
        return fark < GK_HIZ_MS && fark > -GK_HIZ_MS;
      };
      var yeniDurum = function () {
        for (var i = 0; i < adaylar.length; i++) {
          var s = '';
          try { s = String(JSON.parse(fsS.readFileSync(pathMod.join(adaylar[i], g.ORTU_ETKIN || 'etkin.json'), 'utf8')).surum || ''); } catch (e) { s = ''; }
          if (s && s !== sunulan) return { ortuKoku: adaylar[i], surum: s };
        }
        return null;
      };
      var rozetKaldir = function () {
        try { if (rozetKutu && rozetKutu.parentNode) rozetKutu.parentNode.removeChild(rozetKutu); } catch (e) {}
        rozetKutu = null;
      };
      /** true → yeni süreç başladı, pencere kapanacak; false → pencere AÇIK kalır (sebep günlükte). */
      var yenidenBaslat = function (neden) {
        if (dur.durum === 'yeniden-basladi') return true;
        var atla = function (durum, ayrinti) {
          dur.durum = durum;
          if (ayrinti) dur.hata = ayrinti;
          kaydet(dur.surum + ': yeniden başlatma YOK — ' + durum + (ayrinti ? ' (' + ayrinti + ')' : '') + ', pencere açık kalır');
          return false;
        };
        if (hizSiniri()) return atla('hiz-siniri', 'son yeniden başlatmadan bu yana 10 dk geçmedi');
        // İkili var ve çalıştırılabilir mi? (silinmiş AppImage, "… (deleted)" execPath)
        var ikili = gkIkili(proc, pathMod);
        try {
          fsS.accessSync(ikili, (fsS.constants && fsS.constants.X_OK) || 1);
          if (!fsS.statSync(ikili).isFile()) throw new Error('dosya değil');
        } catch (e) { return atla('ikili-yok', ikili + ': ' + String((e && e.message) || e)); }
        // Döngü bekçisi + hız sınırı kaydı; geri okunamazsa yeniden başlatma yok.
        var t = simdi();
        try { ls.setItem(GK_YB, dur.surum); ls.setItem(GK_YB_ZAMAN, String(t)); } catch (e) { return atla('kayit-yazilamadi', String((e && e.message) || e)); }
        try {
          if (ls.getItem(GK_YB) !== dur.surum || ls.getItem(GK_YB_ZAMAN) !== String(t)) return atla('kayit-yazilamadi', 'geri okuma tutmadı');
        } catch (e) { return atla('kayit-yazilamadi', String((e && e.message) || e)); }
        // İkinci kayıt (Y2): örtü köküne dosya. Yazılamazsa (salt okunur kök) günlüğe; localStorage yeter.
        try { fsS.writeFileSync(bekciYolu, JSON.stringify({ surum: dur.surum, zaman: t })); } catch (e) {
          kaydet(dur.surum + ': döngü bekçisi dosyası yazılamadı (' + String((e && e.message) || e) + ') — yalnız localStorage');
        }
        var y = gkYokla(win);
        var sayfaYolu = '';
        try { sayfaYolu = urlMod.fileURLToPath(String(win.location.href).split('#')[0].split('?')[0]); } catch (e) {}
        var adres = sayfaYolu ? gkDonusAdresi(sayfaYolu, win.location.search, o.kok, pathMod, y.sira) : null;
        if (adres && adres !== 'index.html') {
          try { ls.setItem(GK_DONUS, JSON.stringify({ kok: o.kok, adres: adres, surum: dur.surum, zaman: t })); } catch (e) {}
        }
        var ana = gkAnaSurec(fsS, proc.pid, proc.execPath);
        var argv = ana.argv;
        // /proc okunamazsa: .impark AppRun'ı ikiliyi HER ZAMAN `--no-sandbox` ile başlatır
        // (chrome-sandbox SUID değil); aynısı.
        if (!argv.length) argv = ['--no-sandbox'];
        var anaPid = ana.pid || Number(proc.ppid) || 0;
        var spawn = o.spawn || o.realRequire('child_process').spawn;
        var ortam = {};
        for (var a in env) { if (a.indexOf('EMPP_G_ORTU_') !== 0) ortam[a] = env[a]; }
        var c = null, hataOldu = false, pidYok = false;
        try {
          c = spawn('/bin/sh', ['-c', GK_BETIK, ikili, String(anaPid), gunlukYolu].concat(argv),
            { detached: true, stdio: 'ignore', env: ortam, cwd: '/' });
        } catch (e) { return atla('baslatilamadi', String((e && e.message) || e)); }
        // 'error' dinleyicisi HEMEN (2. inceleme D3): pid yoksa Node 'error'u sonraki tikte yayar;
        // dinleyicisiz EventEmitter 'error'u fırlatır (renderer'da yakalanmamış istisna). pid yoksa
        // olay zaten günlükte → ikinci satır yazılmaz.
        try {
          if (c && typeof c.on === 'function') {
            c.on('error', function (e) {
              if (hataOldu || pidYok) { hataOldu = true; return; }
              hataOldu = true;
              atla('baslatilamadi', String((e && e.message) || e));
              rozetKaldir();
            });
          }
        } catch (e) {}
        if (!c || typeof c.pid !== 'number' || !(c.pid > 0)) {
          pidYok = true;
          return atla('baslatilamadi', 'süreç kimliği yok');
        }
        try { if (c.unref) c.unref(); } catch (e) {}
        dur.durum = 'yeniden-basladi';
        dur.neden = neden; dur.ikili = ikili; dur.argv = argv; dur.adres = adres; dur.anaPid = anaPid;
        kaydet(dur.surum + ': yeniden başlatılıyor (' + neden + '; ' + (adres || 'kök') + '; ikili ' + ikili
          + '; eski ana pid ' + anaPid + ')');
        zamanla(function () {
          if (hataOldu) return;
          try { win.close(); } catch (e) {}
        }, 300);
        return true;
      };
      var degerlendir = function () {
        if (dur.durum === 'yeniden-basladi') return;
        var y = gkYokla(win);
        var gizli = !!y.gizli;
        var yapildi = false;
        try { yapildi = ls.getItem(GK_YB) === dur.surum; } catch (e) { yapildi = true; }
        if (!yapildi) { var bd = dosyaBekci(); yapildi = !!(bd && String(bd.surum) === dur.surum); }
        var kr = gkKarar({ gizli: gizli, etkinlik: y.etkinlik, indirme: y.indirme, sonEtkilesim: sonEtkilesimOku(),
          simdi: simdi(), yapildi: yapildi, sonra: sonraMi() });
        dur.karar.push(kr);
        if (kr === 'yok') { dur.durum = 'yapildi'; kaydet(dur.surum + ': bu sürüm için yeniden başlatma yapılmıştı — atlandı'); return; }
        if (hizSiniri()) { dur.durum = 'hiz-siniri'; kaydet(dur.surum + ': son yeniden başlatmadan bu yana 10 dk geçmedi — atlandı'); return; }
        if (kr === 'bekle') { zamanla(degerlendir, GK_ARA_MS); return; }
        if (kr === 'yenile') { yenidenBaslat(gizli ? 'gizli' : 'bos'); return; }
        if (rozetVar) return;
        rozetVar = true;
        kaydet(dur.surum + ': kullanıcı meşgul — rozet (' + kr + ')');
        rozetKutu = gkRozet(win, kr === 'rozet', function (karar) {
          dur.karar.push('rozet:' + karar);
          if (karar === 'simdi' || karar === 'sure') { if (!yenidenBaslat(karar)) rozetKaldir(); return; }
          if (karar === 'sonra') {
            sonra = true;
            try { ls.setItem(GK_SONRA, dur.surum); } catch (e) {}
            kaydet(dur.surum + ': Sonra — otomatik yeniden başlatma yok');
            return;
          }
          if (karar === 'kapat') { rozetVar = false; rozetKutu = null; dur.durum = 'kapatildi'; }
        });
      };
      var yokla = function () {
        if (dur.durum === 'yeniden-basladi' || dur.surum) return;
        var n = yeniDurum();
        if (n) {
          // Günlük + bekçi yolu örtünün KENDİ kökü (2. inceleme D5): geçersiz örtü satırı da oraya
          // (yedek kökteki örtü için adaylar[0]'a değil).
          gunlukYolu = pathMod.join(n.ortuKoku, g.ORTU_GUNLUK || GK_GUNLUK);
          bekciYolu = pathMod.join(n.ortuKoku, GK_YB_DOSYA);
          var d = null;
          try { d = g.ortuDurumuYukle({ kok: o.kok, ortuKoku: n.ortuKoku, fsSenkron: fsS }); } catch (e) { d = null; dur.hata = String((e && e.message) || e); }
          if (!d || !d.gecerli || String(d.surum) !== n.surum) {
            dur.durum = 'gecersiz';
            dur.sebep = d ? String(d.sebep || (d.gecerli ? 'surum-uyusmaz' : '')) : 'yuklenemedi';
            kaydet(n.surum + ': örtü geçersiz (' + dur.sebep + ') — yeniden başlatma yok');
            return;
          }
          dur.surum = n.surum;
          if (gkKopruKapali(fsS, pathMod, n.ortuKoku, d, g)) {
            dur.durum = 'kapali-uzak';
            kaydet(n.surum + ': manifestte kopru:false — köprü kapalı');
            return;
          }
          dur.durum = 'bekliyor';
          degerlendir();
          return;
        }
        if (simdi() - basla < GK_SURE_MS) zamanla(yokla, GK_ARA_MS);
        else dur.durum = 'sure-doldu';
      };
      dur.durum = 'izliyor';
      zamanla(yokla, GK_ARA_MS);
      return dur;
    } catch (e) {
      dur.durum = 'hata';
      dur.hata = String((e && e.message) || e);
      kaydet('hata: ' + dur.hata);
      return dur;
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createShim, makeResolver, install, installFetch, workPathForUrl, icerikKancasi, kokBul, ortuOkuyucu,
    imwinCoz, imwinYaz, menuSuz, menuBirlestir, kapakOku, kapakIdleri, yazmaKarari, kapakFetchYolu,
    gKopruKur, gkKarar, gkYokla, gkDonusAdresi, gkAnaArgv, gkAnaSurec, gkIkili, gkDonus, gkRozet,
    gkKopruKapali, GK_BETIK, GK_YB_DOSYA };
  if (isRenderer) install(window);
})();
