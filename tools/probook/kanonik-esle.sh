#!/bin/bash
# KANONİK EŞLEME — Mac → ProBook: 43e23 motor + okuyucu kabuğu kanoniği (21.10).
#
# NEDEN (ölçüldü 21.10): Mac motor kanoniği 14:20Z'de 937f3eb196e2 oldu, ProBook 769fcd46469b'de
# kaldı; ProBook kuyruktaki Pardus işlerini ESKİ motorla üretti, DB 47/47 satırda motor_durum=guncel
# gösterdi (üretici kendi yerel kanoniğiyle kıyaslıyor). Kök neden: motor/kabuk yalnız `kur.sh` (tam
# kurulum) ve `arsiv-esle.sh` (20 GB arşivle, "yalnız LAN" kuralı) ile gidiyordu; Mac evdeyken ikisi de
# koşmaz. Motor 1,2 MB, kabuk 13 MB: LAN kuralı onlar için gereksiz. Bu betik arşivden AYRIDIR.
#
# Sıra: Mac durumu → ProBook durumu (tek ssh) → eşitse çık (damga güncel değilse yalnız damga yaz)
#   → FARK varsa ProBook'u DURAKLAT (fail-closed, kendi imzasıyla) → ortak kabul KİLİDİ
#   (tools/pardus/probook-kilit.sh) → merkez DAMGASI (~/.empp-agent/merkez-kanonik.json, ilk) → motor
#   → eşlik → kabuk dizini → kanonik.json'lar (en son: yarım aktarım doğrulanmaz) → ProBook node'uyla
#   motor-kanonik.js / kabuk-kanonik.js `on` rc 0 + durum yeniden okuma → kilidi bırak → duraklatmayı
#   kaldır (yalnız kendi koyduğunu). Doğrulama düşerse bayrak KALIR (rc=1), ntfy `bekci` kanalına
#   tek bildirim (sapma BEKLE_SN dolduğunda, bölüm başına en çok 1; saatte en çok 1).
# LAN şartı YOK: Tailscale (röle dahil) yeter. Mac runner (runner.js → probook-kanonik.js) her nabızda
#   tetikler; eşitken ucuz yol tek ssh'tır.
# Erişilemeyen ProBook: duraklatma YAZILAMAZ. Mac kanoniği son doğrulanan eşit durumdan DEĞİŞMEDİYSE
#   sapma yok sayılır (kapalı ProBook sessiz); değiştiyse olay + bildirim (ProBook kendi kendine eski
#   motorla üretebilir — damga ProBook runner'ında yedek kapıdır, bkz. probook-kanonik.js).
# Kullanım: kanonik-esle.sh [--host etapadmin@100.73.161.76] [--kuru]
# Test: KANONIK_ESLE_SSH ("bash -c" = sahte ProBook, HOME ayrı) + KANONIK_ESLE_MOTOR_HEDEF /
#   KANONIK_ESLE_KABUK_HEDEF (rsync hedefleri) + KANONIK_ESLE_UZAK_NODE / _UZAK_REPO + _KILIT / _LOG /
#   _DURUM / _BILDIR / _BEKLE_SN / _BILDIRIM_ARALIK_SN.
# Çıkış: 0 eşit ya da eşitlendi · 1 sapma giderilemedi (ProBook duraklatılmış) · 2 kullanım.
set -uo pipefail
HOST="${PROBOOK_SSH:-etapadmin@100.73.161.76}"
KURU=0
while [ $# -gt 0 ]; do case "$1" in
  --host) HOST="$2"; shift 2 ;;
  --kuru) KURU=1; shift ;;
  *) echo "bilinmeyen: $1" >&2; exit 2 ;;
esac; done
BETIK_DIZIN="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(cd "$BETIK_DIZIN/../.." && pwd -P)"
# shellcheck source=kanonik-ortak.sh
. "$BETIK_DIZIN/kanonik-ortak.sh"
MOTOR_YOL="${EMPP_MOTOR_KANONIK:-$HOME/.empp-agent/motor/kanonik.json}"
KABUK_YOL="${EMPP_KABUK_KANONIK:-$HOME/.empp-agent/kabuk/kanonik.json}"
KILIT="${KANONIK_ESLE_KILIT:-$HOME/.empp-agent/kanonik-esle.kilit.d}"
LOGF="${KANONIK_ESLE_LOG:-$HOME/.empp-agent/kanonik-esle.log}"
DURUM="${KANONIK_ESLE_DURUM:-$HOME/.empp-agent/kanonik-esle}"
BEKLE_SN="${KANONIK_ESLE_BEKLE_SN:-600}"
ARALIK_SN="${KANONIK_ESLE_BILDIRIM_ARALIK_SN:-3600}"
BILDIR="${KANONIK_ESLE_BILDIR:-${EMPP_BILDIR_IKILI:-$HOME/.local/bin/bildir}}"
UZAK_NODE="${KANONIK_ESLE_UZAK_NODE:--}"
UZAK_REPO="${KANONIK_ESLE_UZAK_REPO:--}"
TAILSCALE_HOST="etapadmin@100.73.161.76"
ssh_kur(){ # HOST'a göre SSH / rsync hedefleri (test kipinde sahte ProBook: bash -c + yerel dizin)
  if [ -n "${KANONIK_ESLE_SSH:-}" ]; then
    read -r -a SSH <<< "$KANONIK_ESLE_SSH"
    MOTOR_HEDEF="${KANONIK_ESLE_MOTOR_HEDEF:-$HOME/.empp-agent/motor/}"
    KABUK_HEDEF="${KANONIK_ESLE_KABUK_HEDEF:-$HOME/.empp-agent/kabuk/}"
    RSH=()
  else
    SSH=(ssh -o ConnectTimeout=10 -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3
      ${PROBOOK_KEY:+-i "$PROBOOK_KEY"} "$HOST")
    MOTOR_HEDEF="$HOST:.empp-agent/motor/"
    KABUK_HEDEF="$HOST:.empp-agent/kabuk/"
    RSH=(-e "ssh -o ConnectTimeout=10 -o BatchMode=yes ${PROBOOK_KEY:+-i $PROBOOK_KEY}")
  fi
}
ssh_kur
SIMDI="$(date +%s)"
KOSU_ID="$(date +%Y%m%d-%H%M%S)-$$"
IMZA_ONEK="kanonik-esle:"
IMZA="${IMZA_ONEK}$$:${KOSU_ID}"
mkdir -p "$DURUM" "$(dirname "$LOGF")"
soyle(){ printf '[kanonik-esle %s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
log(){ soyle "$@" | tee -a "$LOGF"; }

# Tek kopya: mkdir kilidi; sahibi ölüyse kenara alınır (arsiv-esle.sh ile aynı desen).
if ! mkdir "$KILIT" 2>/dev/null; then
  ESKI=$(cat "$KILIT/pid" 2>/dev/null || echo 0)
  if kill -0 "$ESKI" 2>/dev/null; then soyle "başka eşleme sürüyor (pid $ESKI) — çıkılıyor"; exit 0; fi
  mv "$KILIT" "$KILIT.kaldirildi-$KOSU_ID" 2>/dev/null; mkdir "$KILIT" || { log "kilit alınamadı"; exit 1; }
fi
echo $$ > "$KILIT/pid"
UZAK_KILIT_ALINDI=0
temizle(){
  if [ "$UZAK_KILIT_ALINDI" = "1" ]; then uzak_kilit birak >/dev/null 2>&1; UZAK_KILIT_ALINDI=0; fi
  rm -f "$KILIT/pid"; rmdir "$KILIT" 2>/dev/null
}
trap temizle EXIT

# ProBook'ta yardımcıyı koşturur: stdin = ortak + uzak betik. uzak <komut> [ek...]
uzak(){
  local komut="$1"; shift
  cat "$BETIK_DIZIN/kanonik-ortak.sh" "$BETIK_DIZIN/kanonik-uzak.sh" \
    | "${SSH[@]}" "bash -s -- $komut $UZAK_NODE $UZAK_REPO $*"
}
# Ortak kabul kilidi (probook-kilit.sh: ~/.kabul.lock, O_EXCL). uzak_kilit al|birak
uzak_kilit(){
  "${SSH[@]}" "bash -s $1 $KOSU_ID $(hostname) $$" < "$REPO/tools/pardus/probook-kilit.sh"
}

# --- Mac (merkez) durumu -------------------------------------------------------------------------
MAC_MOTOR=$(node -e "$MOTOR_JS" "$MOTOR_YOL" 2>/dev/null) || MAC_MOTOR=yok
[ -n "$MAC_MOTOR" ] || MAC_MOTOR=yok
KABUK_JS='const K=require(process.argv[1]+"/src/packaging/okuyucu-kabugu.js");K.kanonikKabukYukle(process.argv[2]).then(function(k){console.log(k?k.surum+" "+k.dizin:"yok")},function(){console.log("yok")})'
mac_kabuk(){
  local b
  b=$(node -e "$KABUK_JS" "$REPO" "$KABUK_YOL" 2>/dev/null) || b=yok
  [ -n "$b" ] || b=yok
  KABUK_BILGI="$b"
  MAC_KABUK="${b%% *}"
  KABUK_KAYNAK="${b#* }"
  [ "$MAC_KABUK" != "yok" ] || KABUK_KAYNAK=""
}
mac_kabuk
if [ "$MAC_MOTOR" = "yok" ] && [ "$MAC_KABUK" = "yok" ]; then
  soyle "Mac'te doğrulanmış kanonik yok (motor/kabuk) — kıyas yok"; exit 0
fi
damga_ozeti(){ # motor imzası + kabuk sürümü; yok → '-'
  local m="$1" k="$2"
  [ "$m" != "yok" ] || m="-"
  [ "$k" != "yok" ] || k="-"
  printf 'm=%s;k=%s' "$m" "$k"
}
ISTENEN="$(damga_ozeti "$MAC_MOTOR" "$MAC_KABUK")"

# --- Bildirim / sapma izi ------------------------------------------------------------------------
sapma_kaydet(){ [ -f "$DURUM/ilk-sapma" ] || echo "$SIMDI" > "$DURUM/ilk-sapma"; }
sapma_temizle(){ rm -f "$DURUM/ilk-sapma" "$DURUM/bildirildi" "$DURUM/son-hata"; }
bildir_gerekirse(){
  local mesaj="$1" ilk son
  [ -f "$DURUM/bildirildi" ] && return 0
  ilk=$(cat "$DURUM/ilk-sapma" 2>/dev/null || echo "$SIMDI")
  [ $((SIMDI - ilk)) -ge "$BEKLE_SN" ] || return 0
  son=$(cat "$DURUM/son-bildirim" 2>/dev/null || echo 0)
  [ $((SIMDI - son)) -ge "$ARALIK_SN" ] || return 0
  [ "${EMPP_BILDIRIM:-1}" != "0" ] && [ -x "$BILDIR" ] || return 0
  if "$BILDIR" bekci "$mesaj" -b "ProBook kanonik" -p yuksek -e warning >/dev/null 2>&1; then
    echo "$SIMDI" > "$DURUM/son-bildirim"; : > "$DURUM/bildirildi"
    soyle "bekci bildirimi gönderildi"
  fi
}
hata(){ # hata <mesaj> — sapmayı kaydeder, bildirir, rc=1 ile çıkar (duraklatma KALIR)
  sapma_kaydet
  if [ "$(cat "$DURUM/son-hata" 2>/dev/null)" != "$1" ]; then log "$1"; echo "$1" > "$DURUM/son-hata"; else soyle "$1"; fi
  bildir_gerekirse "$1"
  exit 1
}
duraklat_kaldir(){
  local s
  s=$(uzak duraklat-kaldir "$IMZA_ONEK" "$KOSU_ID" 2>/dev/null) || return 0
  [ "$s" = "KALDIRILDI" ] && log "duraklatma kaldırıldı (kendi bayrağımız)"
  return 0
}

# --- ProBook durumu (tek ssh) --------------------------------------------------------------------
ucuz_oku(){
  local out rc
  out=$(uzak oku 2>/dev/null); rc=$?
  PB_MOTOR=""; PB_KABUK=""; PB_DAMGA=""; PB_BAYRAK=""
  [ "$rc" -eq 0 ] && printf '%s\n' "$out" | grep -q '^MOTOR=' || return 1
  PB_MOTOR=$(printf '%s\n' "$out" | sed -n 's/^MOTOR=//p' | head -1)
  PB_KABUK=$(printf '%s\n' "$out" | sed -n 's/^KABUK=//p' | head -1)
  PB_DAMGA=$(printf '%s\n' "$out" | sed -n 's/^DAMGA=//p' | head -1)
  PB_BAYRAK=$(printf '%s\n' "$out" | sed -n 's/^BAYRAK=//p' | head -1)
  return 0
}
ucuz_oku; OKU_RC=$?
if [ "$OKU_RC" -ne 0 ] && [ -z "${KANONIK_ESLE_SSH:-}" ] && [ "$HOST" != "$TAILSCALE_HOST" ]; then
  # run-agent.sh PROBOOK_HOST'u ajan başlarken seçer (ofiste LAN); Mac sonra ağ değiştirdiyse bayat kalır.
  soyle "ProBook $HOST'ta yok — Tailscale ($TAILSCALE_HOST) deneniyor"
  HOST="$TAILSCALE_HOST"; ssh_kur
  ucuz_oku; OKU_RC=$?
fi
if [ "$OKU_RC" -ne 0 ]; then
  SON_ESIT=$(cat "$DURUM/son-esit" 2>/dev/null || echo "")
  if [ "$SON_ESIT" = "$ISTENEN" ]; then
    soyle "ProBook'a ulaşılamadı; Mac kanoniği son doğrulanan eşit durumdan değişmedi ($ISTENEN) — sapma yok"
    exit 0
  fi
  [ "$KURU" = "1" ] && { soyle "kuru koşu: ProBook'a ulaşılamadı (Mac $ISTENEN, son eşit ${SON_ESIT:-yok})"; exit 0; }
  hata "ProBook'a ulaşılamadı — Mac kanoniği ($ISTENEN) son eşit durumdan (${SON_ESIT:-yok}) farklı; duraklatma YAZILAMADI, ProBook eski motorla üretebilir"
fi

FARK=""
if [ "$MAC_MOTOR" != "yok" ] && [ "$PB_MOTOR" != "$MAC_MOTOR" ]; then FARK="$FARK motor"; fi
if [ "$MAC_KABUK" != "yok" ] && [ "$PB_KABUK" != "$MAC_KABUK" ]; then FARK="$FARK kabuk"; fi
DAMGA_FARK=0
[ "$PB_DAMGA" = "$ISTENEN" ] || DAMGA_FARK=1

if [ -z "$FARK" ]; then
  echo "$ISTENEN" > "$DURUM/son-esit"
  sapma_temizle
  # Önceki başarısız koşudan KALAN kendi bayrağımız (imza öneki) varsa şimdi kalkar; başkasınınkine dokunulmaz.
  case "$PB_BAYRAK" in "$IMZA_ONEK"*) [ "$KURU" = "1" ] || duraklat_kaldir ;; esac
  if [ "$DAMGA_FARK" = "0" ]; then soyle "eşit ($ISTENEN) — iş yok"; exit 0; fi
fi
log "Mac: $ISTENEN | ProBook: motor=${PB_MOTOR:-yok} kabuk=${PB_KABUK:-yok} damga=${PB_DAMGA:-yok} |" \
  "fark:${FARK:- (yalnız damga)}"
if [ "$KURU" = "1" ]; then log "kuru koşu: eşleme yapılmadı"; exit 0; fi

# --- Fail-closed: önce duraklat ------------------------------------------------------------------
if [ -n "$FARK" ]; then
  sapma_kaydet
  D=$(uzak duraklat "$IMZA" 2>/dev/null) || D=""
  case "$D" in
    KOYDUK) log "ProBook ajanı duraklatıldı (bayrak: biz koyduk)" ;;
    VAR*) log "ProBook zaten duraklatılmış (${D#VAR }) — bayrağa dokunulmadı" ;;
    *) log "UYARI: ProBook duraklatılamadı (ssh)" ;;
  esac
fi

# --- Kilit ---------------------------------------------------------------------------------------
K=$(uzak_kilit al 2>/dev/null); KRC=$?
if [ "$KRC" -ne 0 ]; then
  if [ -n "$FARK" ]; then hata "kabul kilidi meşgul (${K:-?}) — kanonik sapması beklemede, ProBook duraklatılmış"; fi
  soyle "kabul kilidi meşgul (${K:-?}) — damga sonra yazılır"; exit 0
fi
UZAK_KILIT_ALINDI=1
uzak hazirla >/dev/null 2>&1

# --- Damga ilk, veri sonra, kanonik.json en son --------------------------------------------------
Z="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
M_DEGER="$MAC_MOTOR"; [ "$M_DEGER" != "yok" ] || M_DEGER="-"
K_DEGER="$MAC_KABUK"; [ "$K_DEGER" != "yok" ] || K_DEGER="-"
uzak damga-yaz "$M_DEGER" "$K_DEGER" "$Z" "kanonik-esle@$(hostname -s)" >/dev/null 2>&1 \
  || log "UYARI: merkez damgası yazılamadı"

RC=0
case "$FARK" in *motor*)
  MOTOR_DIZIN="$(dirname "$MOTOR_YOL")"
  rsync -a -c --partial --timeout=120 ${RSH[@]+"${RSH[@]}"} \
    "$MOTOR_DIZIN/43e23fce2b7009474555a77.js" "$MOTOR_HEDEF" >>"$LOGF" 2>&1 || RC=$?
  if [ "$RC" = "0" ]; then
    while IFS= read -r ESLIK_AD; do
      [ -n "$ESLIK_AD" ] || continue
      rsync -a -c --partial --timeout=120 ${RSH[@]+"${RSH[@]}"} \
        "$MOTOR_DIZIN/$ESLIK_AD" "$MOTOR_HEDEF" >>"$LOGF" 2>&1 || { RC=$?; break; }
    done < <(node -e "$ESLIK_JS" "$MOTOR_YOL" 2>/dev/null)
  fi
  log "motor rsync rc=$RC ($MAC_MOTOR)" ;;
esac
case "$FARK" in *kabuk*)
  if [ "$RC" = "0" ]; then
    KRC2=0
    rsync -a -c --partial --timeout=120 ${RSH[@]+"${RSH[@]}"} \
      "$KABUK_KAYNAK/" "${KABUK_HEDEF}$(basename "$KABUK_KAYNAK")/" >>"$LOGF" 2>&1 || KRC2=$?
    log "kabuk rsync rc=$KRC2 ($MAC_KABUK)"; RC=$KRC2
  fi ;;
esac
if [ "$RC" = "0" ]; then
  case "$FARK" in *motor*)
    rsync -a --timeout=120 ${RSH[@]+"${RSH[@]}"} "$MOTOR_YOL" "${MOTOR_HEDEF}kanonik.json" >>"$LOGF" 2>&1 || RC=$? ;;
  esac
  case "$FARK" in *kabuk*)
    [ "$RC" != "0" ] || rsync -a --timeout=120 ${RSH[@]+"${RSH[@]}"} "$KABUK_YOL" "${KABUK_HEDEF}kanonik.json" >>"$LOGF" 2>&1 || RC=$? ;;
  esac
fi

# --- Doğrula: ProBook node'uyla `on` rc 0 + durumun yeniden okunması ------------------------------
BILESEN=""
[ "$MAC_MOTOR" = "yok" ] || BILESEN="motor"
[ "$MAC_KABUK" = "yok" ] || BILESEN="${BILESEN:+$BILESEN,}kabuk"
if [ "$RC" != "0" ]; then
  hata "kanonik aktarımı düştü (rsync rc=$RC; fark:$FARK) — ProBook DURAKLATILMIŞ kalır"
fi
uzak dogrula "$BILESEN" >/dev/null 2>&1; DRC=$?
mac_kabuk
MAC_MOTOR2=$(node -e "$MOTOR_JS" "$MOTOR_YOL" 2>/dev/null) || MAC_MOTOR2=yok
[ -n "$MAC_MOTOR2" ] || MAC_MOTOR2=yok
ISTENEN2="$(damga_ozeti "$MAC_MOTOR2" "$MAC_KABUK")"
ucuz_oku || { PB_MOTOR=""; PB_KABUK=""; }
if [ "$DRC" != "0" ]; then
  hata "ProBook'ta kanonik doğrulanamadı (motor-kanonik.js / kabuk-kanonik.js rc≠0; fark:$FARK) — ProBook DURAKLATILMIŞ kalır"
fi
if { [ "$MAC_MOTOR2" = "yok" ] || [ "$PB_MOTOR" = "$MAC_MOTOR2" ]; } && { [ "$MAC_KABUK" = "yok" ] || [ "$PB_KABUK" = "$MAC_KABUK" ]; }; then
  echo "$ISTENEN2" > "$DURUM/son-esit"
  sapma_temizle
  log "eşitlendi ($ISTENEN2) ve ProBook node'uyla doğrulandı"
  uzak_kilit birak >/dev/null 2>&1; UZAK_KILIT_ALINDI=0
  duraklat_kaldir
  exit 0
fi
hata "kanonik eşitlenmedi (Mac motor=$MAC_MOTOR2 kabuk=$MAC_KABUK / ProBook motor=${PB_MOTOR:-yok} kabuk=${PB_KABUK:-yok}) — ProBook DURAKLATILMIŞ kalır"
