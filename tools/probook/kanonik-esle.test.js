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
const sonEsit = (o) => fs.readFileSync(path.join(o.kok, 'durum', 'son-esit'), 'utf8').trim();
const durumDosyasi = (o, ad) => path.join(o.kok, 'durum', ad);
const macMotorDosya = (o) => path.join(path.dirname(o.m.yol), MOTOR);

// Yetim (init'e bağlı) canlı süreç: zombi bırakmaz. komutAdi komut satırında görünür (ps -o command=).
function yetimSurec(komutAdi) {
  const r = spawnSync('bash', ['-c',
    komutAdi ? `(bash -c 'sleep 300; :' ${komutAdi} >/dev/null 2>&1 & echo $!)` : '(sleep 300 >/dev/null 2>&1 & echo $!)'],
  { encoding: 'utf8' });
  return Number(r.stdout.trim());
}
const canliMi = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
const oldur = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch (_) { /* zaten yok */ } };

// ssh yerine koşan sahte: $1 = "bash -s -- <komut> ..." (kanonik-esle.sh uzak komutu). gövde: bash kodu.
function sshSahte(o, govde, ad = 'ssh-sahte.sh') {
  const f = path.join(o.kok, ad);
  fs.writeFileSync(f, `#!/bin/bash\n${govde}\nexec bash -c "$1"\n`, { mode: 0o755 });
  return `bash ${f}`;
}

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

test('tek kopya: kilit dizini canlı KANONİK-EŞLE sürecine aitse ikinci koşu hiçbir şey yapmaz', () => {
  const o = ortam();
  const pid = yetimSurec('kanonik-esle-sahte');
  try {
    fs.mkdirSync(path.join(o.kok, 'kilit.d'));
    fs.writeFileSync(path.join(o.kok, 'kilit.d', 'pid'), String(pid));
    const r = kos(o);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /başka eşleme sürüyor/);
    assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false);
    assert.equal(canliMi(pid), true, 'sürece dokunulmadı');
  } finally { oldur(pid); }
});

test('LAN şartı YOK: gerçek ssh/rsync komut kipi, host Tailscale (100.x) — aktarım yapılır (arsiv-esle.sh\'ın tersi)', () => {
  const s = fs.readFileSync(BETIK, 'utf8');
  assert.doesNotMatch(s, /192\.168\.\*|LAN yok/, 'LAN kuralı bu betikte yok');
  assert.match(s, /etapadmin@100\.73\.161\.76/, 'varsayılan host Tailscale');
  assert.match(s, /-a -c --partial-dir=\.kismi --timeout=120/, 'yarım dosya nihai adda kalmaz (.kismi) + sağlama toplamı');
  assert.doesNotMatch(s, /--partial --timeout/, 'çıplak --partial yok');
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
  const iKilit = s.indexOf('K=$(uzak_kilit al');
  const iVeri = s.indexOf('43e23fce2b7009474555a77.js" "$MOTOR_HEDEF"');
  const iJson = s.indexOf('"${MOTOR_HEDEF}kanonik.json"');
  assert.ok(iDamga > 0 && iDamga < iKilit, 'damga kabul kilidinden ÖNCE (kilit gerektirmez)');
  assert.ok(iKilit < iVeri && iVeri < iJson, 'sıra: damga → kilit → veri → kanonik.json');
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

// ===========================================================================================
// BAĞIMSIZ İNCELEME (21.10, agy review) — her bulgu: önce kırmızı, sonra yeşil.
// ===========================================================================================

test('YÜKSEK-1: Mac motor kanoniği ANLIK okunamazsa damga m=- yazılmaz, son-esit ve durum korunur; geri gelince normale döner', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  const onceki = sonEsit(o);
  const d0 = damga(o);
  fs.writeFileSync(macMotorDosya(o), 'YAZILIYOR'); // yazma anı: 43e23 yeni, kanonik.json eski → hash tutmaz
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /anlık doğrulanamadı/);
  assert.deepEqual(damga(o), d0, 'damga m=- ile EZİLMEDİ');
  assert.equal(sonEsit(o), onceki, 'son eşit durum korundu');
  assert.equal(fs.existsSync(bayrak(o)), false);
  fs.writeFileSync(macMotorDosya(o), 'KANONIK-v2'); // yazım bitti
  const r2 = kos(o);
  assert.equal(r2.status, 0, r2.stdout);
  assert.match(r2.stdout, /eşit \(.*\) — iş yok/);
});

test('YÜKSEK-1: önceki koşu düşmüş (kendi bayrağı + damga m=Y) iken Mac motoru anlık okunamazsa bayrak KALIR, damga korunur; sonra eşitlenir', () => {
  const o = ortam();
  const bozuk = { KANONIK_ESLE_MOTOR_HEDEF: path.join(o.kok, 'yok', 'olmayan') + '/' };
  assert.equal(kos(o, bozuk).status, 1);
  assert.equal(fs.existsSync(bayrak(o)), true);
  const d0 = damga(o);
  fs.writeFileSync(macMotorDosya(o), 'YAZILIYOR');
  const r = kos(o);
  assert.equal(r.status, 1, 'ProBook duraklatılmışken doğrulanamayan Mac = hata (bildirim yolu)');
  assert.match(r.stdout, /anlık doğrulanam/);
  assert.equal(fs.existsSync(bayrak(o)), true, 'bayrak kaldırılmadı');
  assert.deepEqual(damga(o), d0, 'damga m=- yazılmadı');
  assert.equal(fs.existsSync(durumDosyasi(o, 'son-esit')), false, 'başarı ilan edilmedi');
  fs.writeFileSync(macMotorDosya(o), 'KANONIK-v2');
  const r3 = kos(o);
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
});

test('YÜKSEK-1: doğrulama anında Mac okuması düşerse "eşitlendi" denmez (bayrak kalır, son-esit yazılmaz)', () => {
  const o = ortam();
  const ssh = sshSahte(o, `case "$1" in *"-- dogrula "*) printf BOZ > "${macMotorDosya(o)}";; esac`);
  const r = kos(o, { KANONIK_ESLE_SSH: ssh });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /eşitlendi \(/, 'başarı satırı yok');
  assert.match(r.stdout, /doğrulama sırasında okunamadı/);
  assert.equal(fs.existsSync(bayrak(o)), true);
  assert.equal(fs.existsSync(durumDosyasi(o, 'son-esit')), false);
});

test('ORTA-2: takılan ssh zaman aşımıyla kesilir (macOS timeout yok → perl alarm); koşu asılı kalmaz', () => {
  const o = ortam();
  const ssh = sshSahte(o, 'case "$1" in *"-- oku "*) exec sleep 45;; esac');
  const t0 = Date.now();
  const r = kos(o, { KANONIK_ESLE_SSH: ssh, KANONIK_ESLE_UZAK_SN: '2' });
  assert.ok(Date.now() - t0 < 25000, `zaman aşımı çalışmadı: ${Date.now() - t0} ms`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /ulaşılamadı/);
});

test('ORTA-2: takılan rsync zaman aşımıyla kesilir → aktarım düştü, bayrak KALIR', () => {
  const o = ortam();
  const env = gercekKip(o);
  fs.writeFileSync(path.join(o.kok, 'bin', 'rsync'), '#!/bin/bash\nexec sleep 45\n', { mode: 0o755 });
  const t0 = Date.now();
  const r = spawnSync('bash', [BETIK, '--host', 'etapadmin@100.73.161.76'], {
    encoding: 'utf8', env: { ...env, KANONIK_ESLE_RSYNC_SN: '2' }, timeout: 120000,
  });
  assert.ok(Date.now() - t0 < 40000, `rsync zaman aşımı çalışmadı: ${Date.now() - t0} ms`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /aktarımı düştü \(rsync rc=14\d/);
  assert.equal(fs.existsSync(bayrak(o)), true);
  assert.equal(fs.existsSync(kilitDosyasi(o)), false, 'kabul kilidi bırakıldı');
});

test('ORTA-2: Mac kilit dizini ESKİ (takılı canlı eşleme) → sonlandırılır, kilit devralınır, eski koşunun uzak kilidi bırakılır, eşitlenir', () => {
  const o = ortam();
  const pid = yetimSurec('kanonik-esle-sahte');
  try {
    const kd = path.join(o.kok, 'kilit.d');
    fs.mkdirSync(kd);
    fs.writeFileSync(path.join(kd, 'pid'), String(pid));
    fs.writeFileSync(path.join(kd, 'kosu-id'), 'eski-kosu');
    const eskiZaman = new Date(Date.now() - 2 * 3600 * 1000);
    fs.utimesSync(kd, eskiZaman, eskiZaman);
    fs.writeFileSync(kilitDosyasi(o), `pid=1 damga=eski-kosu kaynak=mac zaman=${Math.floor(Date.now() / 1000)}\n`);
    const r = kos(o);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /takılı eşleme.*sonlandırıldı/);
    assert.equal(canliMi(pid), false, 'takılı süreç öldürüldü');
    assert.equal(fs.existsSync(kilitDosyasi(o)), false, 'eski koşunun sızan uzak kilidi bırakıldı');
    assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
  } finally { oldur(pid); }
});

test('ORTA-2: kilitteki pid canlı AMA başka bir süreç (pid yeniden kullanımı) → kilit bayat sayılır, o sürece DOKUNULMAZ', () => {
  const o = ortam();
  const pid = yetimSurec(''); // komut satırı: sleep 300 — kanonik-esle değil
  try {
    const kd = path.join(o.kok, 'kilit.d');
    fs.mkdirSync(kd);
    fs.writeFileSync(path.join(kd, 'pid'), String(pid));
    const r = kos(o);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(canliMi(pid), true, 'alakasız sürece sinyal gitmedi');
    assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
  } finally { oldur(pid); }
});

test('ORTA-3: kilit alındı ama yanıt kayboldu (ssh düştü) → trap uzak kilidi yine bırakır', () => {
  const o = ortam();
  const ssh = sshSahte(o, 'case "$1" in "bash -s al "*) bash -c "$1" >/dev/null; exit 255;; esac');
  const r = kos(o, { KANONIK_ESLE_SSH: ssh });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(fs.existsSync(kilitDosyasi(o)), false, 'sızan uzak kilit bırakıldı (60 dk beklenmez)');
  assert.equal(fs.existsSync(bayrak(o)), true, 'ProBook duraklatılmış kalır');
});

test('ORTA-4: damga kabul kilidinden ÖNCE yazılır — kilit meşgulken de ProBook merkezi bilir', () => {
  const o = ortam();
  fs.writeFileSync(kilitDosyasi(o), `pid=1 damga=baska kaynak=baska-makine zaman=${Math.floor(Date.now() / 1000)}\n`);
  const r = kos(o);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(damga(o).motorSha12, o.m.sha, 'kilit meşgul → damga yine de yazıldı');
  assert.equal(damga(o).kabukSurum, '1.13.14');
  // başkasının bayrağı (VAR) + meşgul kilit
  const o2 = ortam();
  fs.writeFileSync(bayrak(o2), 'arsiv-esle 1 2\n');
  fs.writeFileSync(kilitDosyasi(o2), `pid=1 damga=baska kaynak=baska-makine zaman=${Math.floor(Date.now() / 1000)}\n`);
  assert.equal(kos(o2).status, 1);
  assert.equal(damga(o2).motorSha12, o2.m.sha, 'VAR + meşgul kilit: damga yazıldı → ProBook runner kapısı arşiv bitince de tutar');
  assert.equal(fs.readFileSync(bayrak(o2), 'utf8'), 'arsiv-esle 1 2\n');
  // yalnız damga eksik + meşgul kilit: veri yok → kilit gerekmez, damga yazılır
  const o3 = ortam();
  assert.equal(kos(o3).status, 0);
  fs.rmSync(path.join(ea(o3), 'merkez-kanonik.json'));
  fs.writeFileSync(kilitDosyasi(o3), `pid=1 damga=baska kaynak=baska-makine zaman=${Math.floor(Date.now() / 1000)}\n`);
  const r3 = kos(o3);
  assert.equal(r3.status, 0, r3.stdout + r3.stderr);
  assert.equal(damga(o3).motorSha12, o3.m.sha);
});

test('ORTA-5: yalnız İLERİ eşle — ProBook Mac\'ten YENİ motor taşıyorsa (ikinci/bayat Mac) hiçbir şey yazılmaz, bildirim gider', () => {
  const o = ortam();
  const pbM = path.join(ea(o), 'motor');
  fs.mkdirSync(pbM, { recursive: true });
  fs.writeFileSync(path.join(pbM, MOTOR), 'ILERI-v9');
  fs.writeFileSync(path.join(pbM, 'kanonik.json'), JSON.stringify({ sha12: sha12('ILERI-v9'), surum: '2026.10.21.9' }));
  const r = kos(o);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /geri|ileri değil/);
  assert.equal(fs.readFileSync(path.join(pbM, MOTOR), 'utf8'), 'ILERI-v9', 'ProBook motoru geri alınmadı');
  assert.equal(fs.existsSync(path.join(ea(o), 'merkez-kanonik.json')), false, 'bayat Mac damga da yazmaz');
  assert.equal(fs.existsSync(path.join(ea(o), 'kabuk', '1.13.14')), false, 'ileri bileşen de yazılmaz: Mac bayat');
  assert.equal(fs.existsSync(bayrak(o)), false, 'duraklatma yok: ProBook bozulmadı');
  assert.equal(bildirimler(o).length, 1);
  // bilinçli geri alma
  const r2 = kos(o, { KANONIK_ESLE_GERI: '1' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.equal(kanonikOzetEsz(path.join(pbM, 'kanonik.json')).sha12, o.m.sha);
});

test('ORTA-5: kabuk sürümü ProBook\'ta Mac\'ten yeniyse (1.13.20 > 1.13.14) kabuk geri alınmaz', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  // ProBook'a daha yeni (doğrulanabilir) bir kabuk koy: 1.13.20
  const pbK = path.join(ea(o), 'kabuk');
  const yeniKok = path.join(o.kok, 'pb-yeni');
  fs.mkdirSync(yeniKok);
  const yk = macKabuk(yeniKok, '1.13.20', 'KABUK-YENI');
  fs.cpSync(yk.dizin, path.join(pbK, '1.13.20'), { recursive: true });
  fs.writeFileSync(path.join(pbK, 'kanonik.json'), JSON.stringify({ surum: '1.13.20', dizin: '1.13.20' }));
  const eskiKabuk = macKabuk(o.kok, '1.13.10', 'KABUK-ESKI'); // Mac artık GERİDE
  const r = kos(o, { EMPP_KABUK_KANONIK: eskiKabuk.yol });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /kabuk.*1\.13\.10.*1\.13\.20|geri|ileri değil/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(pbK, 'kanonik.json'), 'utf8')).surum, '1.13.20', 'geri alınmadı');
  assert.equal(fs.existsSync(path.join(pbK, '1.13.10')), false, 'eski kabuk dizini ProBook\'a gitmedi');
});

test('ORTA-7: damga yazılamıyorsa DUR — veri aktarılmaz, bayrak KALIR', () => {
  const o = ortam();
  fs.mkdirSync(path.join(ea(o), 'merkez-kanonik.json')); // yazma hedefi dizin → rename düşer
  const r = kos(o);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /damgası yazılamadı/);
  assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false, 'damgasız veri aktarılmadı');
  assert.equal(fs.existsSync(bayrak(o)), true);
});

test('DÜŞÜK-8: uzak argümanlar tırnaklanır — Mac hostname\'inde tırnak/boşluk olsa da kilit ve damga çalışır', () => {
  const o = ortam();
  const bin = path.join(o.kok, 'bin-host');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'hostname'), "#!/bin/bash\necho \"mac'host x\"\n", { mode: 0o755 });
  const r = kos(o, { PATH: `${bin}:${process.env.PATH}` });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(damga(o).yazan, "kanonik-esle@mac'host x");
  assert.equal(fs.existsSync(kilitDosyasi(o)), false);
  assert.equal(kanonikOzetEsz(path.join(ea(o), 'motor', 'kanonik.json')).sha12, o.m.sha);
});

test('DÜŞÜK-8: kabuk dizin adı güvensizse (boşluk) uzak yola konmaz', () => {
  const o = ortam();
  const k = o.k;
  const yeniDizin = path.join(path.dirname(k.dizin), 'kabuk x');
  fs.renameSync(k.dizin, yeniDizin);
  fs.writeFileSync(k.yol, JSON.stringify({ surum: k.surum, dizin: 'kabuk x' }));
  const r = kos(o);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /kabuk dizin adı güvensiz/);
  assert.equal(fs.existsSync(bayrak(o)), true);
});

// kanonik-uzak.sh komutlarını ProBook gibi (stdin'den) koşturur
function uzakKos(o, ...arg) {
  const girdi = fs.readFileSync(path.join(__dirname, 'kanonik-ortak.sh'), 'utf8')
    + fs.readFileSync(path.join(__dirname, 'kanonik-uzak.sh'), 'utf8');
  return spawnSync('bash', ['-s', '--', ...arg], { input: girdi, encoding: 'utf8', env: o.env, timeout: 60000 });
}

test('DÜŞÜK-9: duraklat-kaldir önce kenara alır, sonra sahibini sınar; başkasınınki yerine döner, iz bırakmaz', () => {
  const s = fs.readFileSync(path.join(__dirname, 'kanonik-uzak.sh'), 'utf8');
  const blok = s.slice(s.indexOf('duraklat-kaldir)'), s.indexOf('damga-yaz)'));
  assert.ok(blok.indexOf('mv "$BAYRAK"') > 0 && blok.indexOf('mv "$BAYRAK"') < blok.indexOf('head -1'),
    'önce mv (atomik), sonra sahip kontrolü: kontrol-sonra-taşı yarışı yok');
  const o = ortam();
  fs.writeFileSync(bayrak(o), 'Nadir elle\n');
  const r = uzakKos(o, 'duraklat-kaldir', '-', '-', 'kanonik-esle:', 'k1');
  assert.equal(r.stdout.trim(), 'BASKASININ', r.stderr);
  assert.equal(fs.readFileSync(bayrak(o), 'utf8'), 'Nadir elle\n');
  assert.deepEqual(fs.readdirSync(ea(o)).filter((a) => a.startsWith('duraklat.istek')), ['duraklat.istek'], 'artık dosya yok');
  fs.writeFileSync(bayrak(o), 'kanonik-esle:1:k0\n');
  const r2 = uzakKos(o, 'duraklat-kaldir', '-', '-', 'kanonik-esle:', 'k2');
  assert.equal(r2.stdout.trim(), 'KALDIRILDI');
  assert.deepEqual(fs.readdirSync(ea(o)).filter((a) => a.startsWith('duraklat.istek')), ['duraklat.istek.kaldirildi-k2']);
});

test('DÜŞÜK-10: --kapat kendi bayrağını kaldırır ve sapma izini temizler; başkasınınkine dokunmaz', () => {
  const o = ortam();
  fs.writeFileSync(bayrak(o), 'kanonik-esle:4242:eski-kosu\n');
  fs.mkdirSync(path.join(o.kok, 'durum'), { recursive: true });
  fs.writeFileSync(durumDosyasi(o, 'ilk-sapma'), '1');
  fs.writeFileSync(durumDosyasi(o, 'bildirildi'), '');
  const r = kos(o, {}, ['--kapat']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false);
  assert.equal(fs.existsSync(durumDosyasi(o, 'ilk-sapma')), false);
  assert.equal(fs.existsSync(path.join(ea(o), 'motor', MOTOR)), false, 'veri eşlemesi yapılmadı');
  assert.equal(fs.existsSync(path.join(ea(o), 'merkez-kanonik.json')), false, 'damga yazılmadı');
  fs.writeFileSync(bayrak(o), 'Nadir elle\n');
  assert.equal(kos(o, {}, ['--kapat']).status, 0);
  assert.equal(fs.readFileSync(bayrak(o), 'utf8'), 'Nadir elle\n');
});

test('DÜŞÜK-10: Mac\'te hiç doğrulanmış kanonik yokken (hiç bilinmemiş) kalan kendi bayrağı kalkar', () => {
  const o = ortam();
  fs.writeFileSync(macMotorDosya(o), 'BOZULDU');
  fs.writeFileSync(path.join(path.dirname(o.k.yol), 'kanonik.json'), '{bozuk');
  fs.writeFileSync(bayrak(o), 'kanonik-esle:4242:eski-kosu\n');
  const r = kos(o);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(bayrak(o)), false, 'kıyas yok → kendi bayrağı artık haklı değil');
});

test('ikinci tur Y1: --kuru koşusu son-esit YAZMAZ ve sapma/bildirim sayacını SIFIRLAMAZ', () => {
  const o = ortam();
  assert.equal(kos(o).status, 0);
  // Açık bir sapma dönemi + bayat son-esit varmış gibi: kuru koşu bunlara dokunmamalı
  const durum = path.join(o.kok, 'durum');
  fs.writeFileSync(path.join(durum, 'son-esit'), 'ESKI-DEGER\n');
  fs.writeFileSync(path.join(durum, 'ilk-sapma'), '1700000000');
  fs.writeFileSync(path.join(durum, 'bildirildi'), '');
  fs.writeFileSync(path.join(durum, 'son-hata'), 'eski hata');
  fs.writeFileSync(path.join(durum, 'son-bildirim'), '1700000001');
  const once = fs.readdirSync(durum).sort().map((a) => [a, fs.readFileSync(path.join(durum, a), 'utf8')]);
  const r = kos(o, {}, ['--kuru']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const sonra = fs.readdirSync(durum).sort().map((a) => [a, fs.readFileSync(path.join(durum, a), 'utf8')]);
  assert.deepEqual(sonra, once, 'kuru koşu durum dizinini DEĞİŞTİRMEDİ (son-esit, ilk-sapma, bildirildi, son-hata, son-bildirim)');
  // ve gerçek koşu hâlâ temizler (Y1 düzeltmesi normal yolu bozmadı)
  const g = kos(o);
  assert.equal(g.status, 0, g.stdout + g.stderr);
  assert.notEqual(sonEsit(o), 'ESKI-DEGER');
  assert.equal(fs.existsSync(path.join(durum, 'ilk-sapma')), false, 'gerçek koşu sapma izini temizler');
});
