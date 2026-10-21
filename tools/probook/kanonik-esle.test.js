'use strict';
// kanonik-esle.sh — Mac motor + kabuk kanoniğini ProBook'a eşler (arşivden AYRI, LAN şartı YOK).
// Betik GERÇEKTEN koşar: "ProBook" sahte bir ev dizinidir (KANONIK_ESLE_SSH="bash -c" + HOME), rsync
// gerçek, doğrulama gerçek (ProBook node'u = bu node, ProBook deposu = bu depo). Canlı ProBook'a dokunmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const BETIK = path.join(__dirname, 'kanonik-esle.sh');
const REPO = path.join(__dirname, '..', '..');
const MOTOR = '43e23fce2b7009474555a77.js';
const ESLIK = '2b111a3aee86ed32e95ac48.js';
const sha12 = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 12);
const { kanonikOzetEsz } = require('../../src/packaging/motor-surumu');

const MAIN_AD = '0123456789abcdef0123.main.js';
function macKabuk(kok, surum = '1.13.14', icerik = 'KABUK-MAIN-v1') {
  const d = path.join(kok, 'mac-kabuk');
  fs.mkdirSync(path.join(d, surum), { recursive: true });
  fs.writeFileSync(path.join(d, surum, MAIN_AD), icerik);
  fs.writeFileSync(path.join(d, surum, 'manifest.json'), JSON.stringify({
    surum, main: MAIN_AD, dosyalar: [{ ad: MAIN_AD, sha12: sha12(icerik), bayt: Buffer.byteLength(icerik) }],
  }));
  fs.writeFileSync(path.join(d, 'kanonik.json'), JSON.stringify({ surum, dizin: surum }));
  return { yol: path.join(d, 'kanonik.json'), surum, dizin: path.join(d, surum) };
}
function macMotor(kok, icerik = 'KANONIK-v2', ek = {}) {
  const d = path.join(kok, 'mac-motor');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, MOTOR), icerik);
  const eslik = [];
  for (const [ad, ic] of Object.entries(ek)) {
    fs.writeFileSync(path.join(d, ad), ic);
    eslik.push({ ad, sha12: sha12(ic), boyut: Buffer.byteLength(ic) });
  }
  fs.writeFileSync(path.join(d, 'kanonik.json'), JSON.stringify({
    sha12: sha12(icerik), surum: '2026.10.21.4', surumler: {}, ...(eslik.length ? { eslik } : {}),
  }));
  return { yol: path.join(d, 'kanonik.json'), sha: sha12(icerik) };
}

function ortam() {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'kanonik-esle-'));
  const pbEv = path.join(kok, 'probook');
  fs.mkdirSync(path.join(pbEv, '.empp-agent'), { recursive: true });
  const m = macMotor(kok);
  const k = macKabuk(kok);
  const bildirIz = path.join(kok, 'bildir.iz');
  const bildir = path.join(kok, 'bildir-sahte.sh');
  fs.writeFileSync(bildir, `#!/bin/bash\nprintf '%s\\n' "$*" >> "${bildirIz}"\n`, { mode: 0o755 });
  const env = {
    ...process.env, HOME: pbEv, EMPP_MOTOR_KANONIK: m.yol, EMPP_KABUK_KANONIK: k.yol,
    KANONIK_ESLE_SSH: 'bash -c', KANONIK_ESLE_UZAK_NODE: process.execPath, KANONIK_ESLE_UZAK_REPO: REPO,
    KANONIK_ESLE_KILIT: path.join(kok, 'kilit.d'), KANONIK_ESLE_LOG: path.join(kok, 'esle.log'),
    KANONIK_ESLE_DURUM: path.join(kok, 'durum'), KANONIK_ESLE_BILDIR: bildir,
    KANONIK_ESLE_BEKLE_SN: '0',
  };
  delete env.EMPP_BILDIRIM;
  return { kok, pbEv, m, k, env, bildirIz };
}
const kos = (o, ek = {}, arg = []) => spawnSync('bash', [BETIK, ...arg], {
  encoding: 'utf8', env: { ...o.env, ...ek }, timeout: 120000,
});
const ea = (o) => path.join(o.pbEv, '.empp-agent');
const bayrak = (o) => path.join(ea(o), 'duraklat.istek');
const damga = (o) => JSON.parse(fs.readFileSync(path.join(ea(o), 'merkez-kanonik.json'), 'utf8'));
const bildirimler = (o) => (fs.existsSync(o.bildirIz) ? fs.readFileSync(o.bildirIz, 'utf8').trim().split('\n') : []);
const kilitDosyasi = (o) => path.join(o.pbEv, '.kabul.lock');

// Gerçek kip (KANONIK_ESLE_SSH YOK): ssh/rsync PATH'te sahte ProBook'a yönlendirilir (host: öneki → HOME).
// 192.168.1.55 (bayat LAN) hiç yanıt vermez; öteki host'lar bu makinede yerel bash'e düşer.
function gercekKip(o) {
  const bin = path.join(o.kok, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'ssh'), '#!/bin/bash\necho "$*" >> "$SSH_IZ"\n'
    + 'while [ "${1#-}" != "$1" ]; do [ "$1" = -i ] || [ "$1" = -o ] && shift; shift; done\n'
    + '[ "$1" = "etapadmin@192.168.1.55" ] && exit 255\nshift\nexec bash -c "$*"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'rsync'), '#!/bin/bash\nA=()\nwhile [ $# -gt 0 ]; do\n'
    + '  case "$1" in -e) shift 2; continue ;; esac\n'
    + '  if [[ "$1" =~ ^[^/\\ ]+@[^:/]+:(.*)$ ]]; then A+=("$HOME/${BASH_REMATCH[1]}"); else A+=("$1"); fi\n'
    + '  shift\ndone\nexec /usr/bin/rsync "${A[@]}"\n', { mode: 0o755 });
  const env = { ...o.env, PATH: `${bin}:${process.env.PATH}`, SSH_IZ: path.join(o.kok, 'ssh.iz') };
  delete env.KANONIK_ESLE_SSH;
  return env;
}

test('bash sözdizimi geçerli (üç dosya)', () => {
  for (const f of ['kanonik-esle.sh', 'kanonik-uzak.sh', 'kanonik-ortak.sh']) {
    const r = spawnSync('bash', ['-n', path.join(__dirname, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test('boş ProBook: motor + eşlik + kabuk eşlenir, damga ilk yazılır, ProBook node\'uyla doğrulanır, bayrak kendiliğinden kalkar', () => {
  const o = ortam();
  const m = macMotor(o.kok, 'KANCALI-43e23', { [ESLIK]: 'KATMAN-2b111' });
  const r = kos(o, { EMPP_MOTOR_KANONIK: m.yol });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const pbM = path.join(ea(o), 'motor');
  assert.equal(fs.readFileSync(path.join(pbM, MOTOR), 'utf8'), 'KANCALI-43e23');
  assert.equal(fs.readFileSync(path.join(pbM, ESLIK), 'utf8'), 'KATMAN-2b111', 'eşlik de gitti');
  assert.equal(kanonikOzetEsz(path.join(pbM, 'kanonik.json')).imza, `${sha12('KANCALI-43e23')}+${sha12('KATMAN-2b111')}`);
  assert.equal(fs.readFileSync(path.join(ea(o), 'kabuk', '1.13.14', MAIN_AD), 'utf8'), 'KABUK-MAIN-v1');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ea(o), 'kabuk', 'kanonik.json'), 'utf8')).surum, '1.13.14');
  const d = damga(o);
  assert.equal(d.motorSha12, sha12('KANCALI-43e23'));
  assert.equal(d.motorImza, `${sha12('KANCALI-43e23')}+${sha12('KATMAN-2b111')}`);
  assert.equal(d.kabukSurum, '1.13.14');
  assert.match(r.stdout, /ProBook ajanı duraklatıldı \(bayrak: biz koyduk\)/);
  assert.match(r.stdout, /eşitlendi .* ProBook node'uyla doğrulandı/);
  assert.equal(fs.existsSync(bayrak(o)), false, 'doğrulanınca duraklatma kalkar');
  const kenar = fs.readdirSync(ea(o)).filter((a) => a.startsWith('duraklat.istek.kaldirildi-'));
  assert.equal(kenar.length, 1, 'bayrak silinmez, kenara alınır');
  assert.equal(fs.existsSync(kilitDosyasi(o)), false, 'kabul kilidi bırakıldı');
  assert.equal(fs.existsSync(path.join(o.kok, 'kilit.d')), false, 'yerel tek-kopya kilidi bırakıldı');
});

test('BEKÇİ: ProBook\'ta bilerek ESKİ kanonik → fark yakalanır, eşitlenir; ikinci koşu sessiz "eşit"', () => {
  const o = ortam();
  const pbM = path.join(ea(o), 'motor');
  fs.mkdirSync(pbM, { recursive: true });
  fs.writeFileSync(path.join(pbM, MOTOR), 'ESKI-769f');
  fs.writeFileSync(path.join(pbM, 'kanonik.json'), JSON.stringify({ sha12: sha12('ESKI-769f'), surum: '2026.10.21.2' }));
  // ProBook'ta kabuk kanoniği hiç yok: fark = motor + kabuk
  const kuru = kos(o, {}, ['--kuru']);
  assert.match(kuru.stdout, new RegExp(`ProBook: motor=${sha12('ESKI-769f')}`), 'eski sha12 görünür');
  assert.match(kuru.stdout, /fark: motor kabuk/, 'kuru koşu farkı bildirir');
  assert.equal(fs.readFileSync(path.join(pbM, MOTOR), 'utf8'), 'ESKI-769f', 'kuru koşu dokunmaz');
  assert.equal(fs.existsSync(bayrak(o)), false, 'kuru koşu bayrak koymaz');
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(kanonikOzetEsz(path.join(pbM, 'kanonik.json')).sha12, o.m.sha, 'ProBook Mac kanoniğine geldi');
  const r2 = kos(o);
  assert.equal(r2.status, 0, r2.stdout);
  assert.match(r2.stdout, /eşit \(.*\) — iş yok/);
  assert.doesNotMatch(r2.stdout, /duraklat/, 'eşitken bayrak/kilit işi yok');
});

test('yalnız kabuk farkı: motora dokunulmaz (motor imzası aynı kalır), kabuk eşlenir', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  const pbM = path.join(ea(o), 'motor', MOTOR);
  const mtime = fs.statSync(pbM).mtimeMs;
  const yeni = macKabuk(o.kok, '1.13.15', 'KABUK-MAIN-v2');
  const r = kos(o, { EMPP_KABUK_KANONIK: yeni.yol });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /fark: kabuk/);
  assert.doesNotMatch(r.stdout, /motor rsync/);
  assert.equal(fs.statSync(pbM).mtimeMs, mtime);
  assert.equal(fs.readFileSync(path.join(ea(o), 'kabuk', '1.13.15', MAIN_AD), 'utf8'), 'KABUK-MAIN-v2');
  assert.equal(damga(o).kabukSurum, '1.13.15');
  assert.equal(fs.existsSync(bayrak(o)), false);
});

test('yalnız damga eksik (kanonikler eşit): damga yazılır, ProBook duraklatılmaz', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  fs.rmSync(path.join(ea(o), 'merkez-kanonik.json'));
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /fark: \(yalnız damga\)/);
  assert.doesNotMatch(r.stdout, /duraklat/);
  assert.equal(damga(o).motorSha12, o.m.sha);
});

test('başkasının duraklatma bayrağına dokunulmaz; eşitleme yine de yapılır', () => {
  const o = ortam();
  fs.writeFileSync(bayrak(o), 'Nadir elle\n');
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(bayrak(o), 'utf8'), 'Nadir elle\n');
  assert.match(r.stdout, /zaten duraklatılmış \(Nadir elle\)/);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
});

test('FAIL-CLOSED: aktarım düşerse bayrak KALIR (kendi imzasıyla), rc=1, tek bildirim; tekrarında ikinci bildirim yok', () => {
  const o = ortam();
  const bozuk = { KANONIK_ESLE_MOTOR_HEDEF: path.join(o.kok, 'yok', 'olmayan') + '/' };
  const r = kos(o, bozuk);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(fs.existsSync(bayrak(o)), true, 'duraklatma kalmalı');
  assert.match(fs.readFileSync(bayrak(o), 'utf8'), /^kanonik-esle:\d+:/);
  assert.match(r.stdout, /ProBook DURAKLATILMIŞ kalır/);
  assert.equal(damga(o).motorSha12, o.m.sha, 'damga veriden ÖNCE yazılır: aktarım yarım kalsa da ProBook merkezi bilir');
  const b = bildirimler(o);
  assert.equal(b.length, 1, `tek bildirim: ${b}`);
  assert.match(b[0], /^bekci .*kanonik/);
  assert.match(b[0], /-p yuksek/);
  assert.equal(fs.existsSync(kilitDosyasi(o)), false, 'hata yolunda da kabul kilidi bırakılır');
  const r2 = kos(o, bozuk);
  assert.equal(r2.status, 1);
  assert.equal(bildirimler(o).length, 1, 'aynı sapma için ikinci bildirim yok');
  // düzelince: bayrak kendiliğinden kalkar, sapma izi temizlenir
  const r3 = kos(o);
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false, 'sapma giderilince kendi bayrağı kalkar');
  assert.equal(fs.existsSync(path.join(o.kok, 'durum', 'ilk-sapma')), false);
});

test('doğrulama düşerse (ProBook deposunda araç yok → rc≠0) bayrak KALIR, rc=1', () => {
  const o = ortam();
  const bosRepo = path.join(o.kok, 'bos-repo');
  fs.mkdirSync(bosRepo);
  const r = kos(o, { KANONIK_ESLE_UZAK_REPO: bosRepo });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(fs.existsSync(bayrak(o)), true);
  assert.match(r.stdout, /doğrulanamadı|eşitlenmedi/);
  assert.equal(bildirimler(o).length, 1);
});

test('ProBook erişilemez + Mac kanoniği DEĞİŞMİŞ → olay, bildirim, "duraklatma YAZILAMADI"; değişmediyse sessiz', () => {
  const o = ortam();
  const r = kos(o, { KANONIK_ESLE_SSH: 'false' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /ulaşılamadı.*duraklatma YAZILAMADI/);
  assert.equal(bildirimler(o).length, 1);
  assert.match(bildirimler(o)[0], /ulaşılamadı/);
  // eşit durum kaydı varsa (kapalı ProBook gece boyu) sessiz
  const o2 = ortam();
  assert.equal(kos(o2).status, 0);
  const r2 = kos(o2, { KANONIK_ESLE_SSH: 'false' });
  assert.equal(r2.status, 0, r2.stdout);
  assert.match(r2.stdout, /sapma yok/);
  assert.equal(bildirimler(o2).length, 0);
  // Mac kanoniği sonra değişti → artık sessiz DEĞİL
  const yeni = macMotor(o2.kok, 'KANONIK-v3');
  const r3 = kos(o2, { KANONIK_ESLE_SSH: 'false', EMPP_MOTOR_KANONIK: yeni.yol });
  assert.equal(r3.status, 1);
  assert.equal(bildirimler(o2).length, 1);
});

test('bildirim: sapma BEKLE_SN dolmadan gitmez; saatte en çok 1', () => {
  const o = ortam();
  const bozuk = { KANONIK_ESLE_MOTOR_HEDEF: path.join(o.kok, 'yok', 'olmayan') + '/', KANONIK_ESLE_BEKLE_SN: '3600' };
  assert.equal(kos(o, bozuk).status, 1);
  assert.equal(bildirimler(o).length, 0, '10 dk (burada 1 sa) dolmadan bildirim yok');
  // sapma 2 sa önce başlamış gibi: bildirim gider
  fs.writeFileSync(path.join(o.kok, 'durum', 'ilk-sapma'), String(Math.floor(Date.now() / 1000) - 7200));
  assert.equal(kos(o, bozuk).status, 1);
  assert.equal(bildirimler(o).length, 1);
  // sapma bitip yeniden başlasa bile saat sınırı: son-bildirim 1 sa içinde → ikinci bildirim yok
  fs.rmSync(path.join(o.kok, 'durum', 'bildirildi'));
  fs.writeFileSync(path.join(o.kok, 'durum', 'ilk-sapma'), String(Math.floor(Date.now() / 1000) - 7200));
  assert.equal(kos(o, bozuk).status, 1);
  assert.equal(bildirimler(o).length, 1, 'saatte en çok 1');
});

test('kabul kilidi meşgulse: veri yazılmaz, bayrak KALIR (rc=1); kilit kalkınca eşitlenir ve bayrak kalkar', () => {
  const o = ortam();
  fs.writeFileSync(kilitDosyasi(o), `pid=1 damga=baska kaynak=baska-makine zaman=${Math.floor(Date.now() / 1000)}\n`);
  const r = kos(o);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /kabul kilidi meşgul/);
  assert.equal(fs.existsSync(bayrak(o)), true, 'beklerken ProBook yeni iş almaz');
  assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false, 'kilitsiz yazma yok');
  assert.match(fs.readFileSync(kilitDosyasi(o), 'utf8'), /damga=baska /, 'başkasının kilidine dokunulmadı');
  fs.rmSync(kilitDosyasi(o));
  const r2 = kos(o);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
});

test('Mac\'te doğrulanmış kanonik yoksa kıyas yok: ProBook\'a dokunulmaz (bayrak/yazma yok)', () => {
  const o = ortam();
  fs.writeFileSync(path.join(path.dirname(o.m.yol), MOTOR), 'BOZULDU'); // hash tutmaz → Mac motor kanoniği yok
  fs.writeFileSync(path.join(path.dirname(o.k.yol), 'kanonik.json'), '{bozuk');
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Mac'te doğrulanmış kanonik yok/);
  assert.equal(fs.existsSync(bayrak(o)), false);
  assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false);
});

test('tek kopya: kilit dizini canlı pid\'e aitse ikinci koşu hiçbir şey yapmaz', () => {
  const o = ortam();
  fs.mkdirSync(path.join(o.kok, 'kilit.d'));
  fs.writeFileSync(path.join(o.kok, 'kilit.d', 'pid'), String(process.pid));
  const r = kos(o);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /başka eşleme sürüyor/);
  assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false);
});

test('LAN şartı YOK: gerçek ssh/rsync komut kipi, host Tailscale (100.x) — aktarım yapılır (arsiv-esle.sh\'ın tersi)', () => {
  const s = fs.readFileSync(BETIK, 'utf8');
  assert.doesNotMatch(s, /192\.168\.\*|LAN yok/, 'LAN kuralı bu betikte yok');
  assert.match(s, /etapadmin@100\.73\.161\.76/, 'varsayılan host Tailscale');
  assert.match(s, /rsync -a -c --partial --timeout=120/, 'kopan aktarım kaldığı yerden sürer + sağlama toplamı');
  const o = ortam();
  const env = gercekKip(o);
  const r = spawnSync('bash', [BETIK, '--host', 'etapadmin@100.73.161.76'], { encoding: 'utf8', env, timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
  assert.equal(fs.readFileSync(path.join(ea(o), 'kabuk', '1.13.14', MAIN_AD), 'utf8'), 'KABUK-MAIN-v1');
  const iz = fs.readFileSync(path.join(o.kok, 'ssh.iz'), 'utf8');
  assert.match(iz, /BatchMode=yes/);
  assert.match(iz, /ServerAliveInterval=15/);
  assert.match(iz, /etapadmin@100\.73\.161\.76/);
  assert.equal(fs.existsSync(bayrak(o)), false);
});

test('bayat LAN adresi (ajan ofiste başladı, Mac sonra ağ değiştirdi): LAN ulaşılmazsa Tailscale\'e düşer', () => {
  const o = ortam();
  const env = gercekKip(o);
  const r = spawnSync('bash', [BETIK, '--host', 'etapadmin@192.168.1.55'], { encoding: 'utf8', env, timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /192\.168\.1\.55'ta yok — Tailscale/);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
});

test('ortak kilit protokolü: kilit al/bırak probook-kilit.sh ile; kanonik.json aktarımı en son', () => {
  const s = fs.readFileSync(BETIK, 'utf8');
  assert.match(s, /probook-kilit\.sh/);
  const iDamga = s.indexOf('uzak damga-yaz');
  const iVeri = s.indexOf('43e23fce2b7009474555a77.js" "$MOTOR_HEDEF"');
  const iJson = s.indexOf('"${MOTOR_HEDEF}kanonik.json"');
  assert.ok(iDamga > 0 && iDamga < iVeri && iVeri < iJson, 'sıra: damga → veri → kanonik.json');
});

test('eşitken: önceki başarısız koşudan KALAN kendi bayrağı kalkar; başkasının bayrağına dokunulmaz', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  fs.writeFileSync(bayrak(o), 'kanonik-esle:4242:eski-kosu\n');
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false, 'kendi bayrağımız kalktı');
  assert.match(r.stdout, /duraklatma kaldırıldı/);
  // başkasının bayrağı eşitken de kalır
  fs.writeFileSync(bayrak(o), 'arsiv-esle 1 2\n');
  const r2 = kos(o);
  assert.equal(r2.status, 0, r2.stdout);
  assert.equal(fs.readFileSync(bayrak(o), 'utf8'), 'arsiv-esle 1 2\n');
});
