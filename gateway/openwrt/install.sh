#!/bin/sh
# PortalFlow - installation du portail Wi-Fi sur un routeur OpenWrt.
# Les clients qui se connectent voient la page de votre boutique, puis arrivent
# sur votre lien (Facebook, site web...). Se lance en SSH sur le routeur.
set -e

[ -f /etc/openwrt_release ] || { echo "Ce script est prévu pour un routeur OpenWrt."; exit 1; }

echo "==> Installation des paquets (le routeur doit avoir accès à Internet)"
opkg update
opkg install nodogsplash uhttpd

echo "==> Copie des fichiers PortalFlow"
mkdir -p /etc/portalflow /usr/lib/portalflow /www-portalflow/portalflow

cat > /usr/lib/portalflow/common.sh <<'PFEOF'
# Fonctions communes PortalFlow (OpenWrt, shell POSIX/busybox)
PF_ROOT="${PF_ROOT:-}"
PF_DIR="$PF_ROOT/etc/portalflow"
SETTINGS="$PF_DIR/settings.json"
KEY_FILE="$PF_DIR/key"
SPLASH="$PF_ROOT/etc/nodogsplash/htdocs/splash.html"

json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# Supprime caractères de contrôle et caractères dangereux ($ ` < >), limite la longueur
clean_text() { printf '%s' "$1" | tr -d '\000-\037$`<>' | cut -c1-"$2"; }

html_escape() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/"/\&quot;/g'; }

valid_url() {
  [ "${#1}" -le 500 ] || return 1
  printf '%s' "$1" | grep -Eq '^https?://[A-Za-z0-9._-]+\.[A-Za-z]{2,}(:[0-9]{1,5})?(/[A-Za-z0-9._~:/?@!&()*+,;=%-]*)?$'
}

save_settings() {
  mkdir -p "$PF_DIR"
  printf '{"redirectUrl":"%s","shopName":"%s","message":"%s"}\n' \
    "$(json_escape "$1")" "$(json_escape "$2")" "$(json_escape "$3")" > "$SETTINGS.tmp" \
    && mv "$SETTINGS.tmp" "$SETTINGS"
}
PFEOF
chmod 644 /usr/lib/portalflow/common.sh

cat > /usr/bin/portalflow-apply <<'PFEOF'
#!/bin/sh
# Régénère la page d'accueil Wi-Fi et configure NoDogSplash à partir des réglages.
. "${PF_ROOT:-}/usr/lib/portalflow/common.sh"

url=$(jsonfilter -i "$SETTINGS" -e '@.redirectUrl' 2>/dev/null)
name=$(jsonfilter -i "$SETTINGS" -e '@.shopName' 2>/dev/null)
msg=$(jsonfilter -i "$SETTINGS" -e '@.message' 2>/dev/null)
[ -n "$url" ] || url="https://www.facebook.com/"
[ -n "$name" ] || name="Wi-Fi invité"
[ -n "$msg" ] || msg="Bienvenue ! Touchez le bouton pour vous connecter à Internet."

h_name=$(html_escape "$name")
h_msg=$(html_escape "$msg")
gw_name=$(printf '%s' "$name" | tr -cd 'A-Za-z0-9 ._-' | cut -c1-40)
[ -n "$gw_name" ] || gw_name="WiFi"

mkdir -p "$(dirname "$SPLASH")"
cat > "$SPLASH.tmp" <<HTML
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>$h_name</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#08101d;color:#edf3ff;font-family:-apple-system,Roboto,Helvetica,Arial,sans-serif}
.card{width:100%;max-width:420px;margin:20px;padding:34px 26px;background:#101c2e;border:1px solid #263956;border-radius:18px;text-align:center}
.wifi{font-size:42px;color:#70e6d1}
h1{font-size:28px;line-height:1.2;margin:14px 0 10px}
p{color:#9caec8;font-size:16px;line-height:1.5;margin:0 0 28px}
a.btn{display:block;background:#70e6d1;color:#07151d;text-decoration:none;font-weight:800;font-size:17px;padding:16px;border-radius:12px}
small{display:block;margin-top:18px;color:#617593;font-size:12px}
</style>
</head>
<body>
<div class="card">
<div class="wifi">&#8767;</div>
<h1>$h_name</h1>
<p>$h_msg</p>
<a class="btn" href="\$authtarget">Se connecter à Internet</a>
<small>En vous connectant, vous accédez à notre page.</small>
</div>
</body>
</html>
HTML
mv "$SPLASH.tmp" "$SPLASH"

changed=0
cur_url=$(uci -q get 'nodogsplash.@nodogsplash[0].redirecturl')
cur_name=$(uci -q get 'nodogsplash.@nodogsplash[0].gatewayname')
if [ "$cur_url" != "$url" ]; then uci set "nodogsplash.@nodogsplash[0].redirecturl=$url"; changed=1; fi
if [ "$cur_name" != "$gw_name" ]; then uci set "nodogsplash.@nodogsplash[0].gatewayname=$gw_name"; changed=1; fi
if [ "$changed" = 1 ]; then
  uci commit nodogsplash
  "$PF_ROOT/etc/init.d/nodogsplash" restart
fi
exit 0
PFEOF
chmod 755 /usr/bin/portalflow-apply

cat > /etc/init.d/portalflow <<'PFEOF'
#!/bin/sh /etc/rc.common
START=99
USE_PROCD=1

start_service() {
  ip=$(uci -q get network.lan.ipaddr | cut -d/ -f1)
  [ -n "$ip" ] || ip=$(ip -4 -o addr show br-lan 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1)
  [ -n "$ip" ] || { echo "portalflow: adresse LAN introuvable" >&2; return 1; }
  procd_open_instance
  procd_set_param command /usr/sbin/uhttpd -f -p "$ip:8787" -h /www-portalflow -x /portalflow -t 20 -T 10 -N 10
  procd_set_param respawn
  procd_close_instance
}
PFEOF
chmod 755 /etc/init.d/portalflow

cat > /www-portalflow/portalflow/health <<'PFEOF'
#!/bin/sh
printf 'Status: 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n\r\n'
if pidof nodogsplash >/dev/null 2>&1; then portal=running; else portal=stopped; fi
printf '{"name":"PortalFlow Gateway (OpenWrt)","apiVersion":"1","portal":"%s"}\n' "$portal"
PFEOF
chmod 755 /www-portalflow/portalflow/health

cat > /www-portalflow/portalflow/config <<'PFEOF'
#!/bin/sh
. "${PF_ROOT:-}/usr/lib/portalflow/common.sh"

reply() { printf 'Status: %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n\r\n%s\n' "$1" "$2"; }

case "$REQUEST_METHOD" in
  GET)
    reply "200 OK" "$(cat "$SETTINGS" 2>/dev/null || echo '{}')"
    ;;
  POST)
    stored_key=$(cat "$KEY_FILE" 2>/dev/null)
    if [ -z "$stored_key" ] || [ "$HTTP_X_PORTALFLOW_KEY" != "$stored_key" ]; then
      reply "401 Unauthorized" '{"error":"bad key"}'
      exit 0
    fi
    len="${CONTENT_LENGTH:-0}"
    case "$len" in ''|*[!0-9]*) len=0 ;; esac
    [ "$len" -gt 4096 ] && len=4096
    body=$(head -c "$len")
    url=$(printf '%s' "$body" | jsonfilter -e '@.redirectUrl' 2>/dev/null | tr -d '\r\n ')
    name=$(printf '%s' "$body" | jsonfilter -e '@.shopName' 2>/dev/null)
    msg=$(printf '%s' "$body" | jsonfilter -e '@.message' 2>/dev/null)
    if ! valid_url "$url"; then
      reply "400 Bad Request" '{"error":"invalid redirectUrl"}'
      exit 0
    fi
    name=$(clean_text "$name" 60)
    msg=$(clean_text "$msg" 200)
    [ -n "$name" ] || name="Wi-Fi invité"
    save_settings "$url" "$name" "$msg"
    reply "200 OK" '{"ok":true}'
    ( sleep 1; "$PF_ROOT/usr/bin/portalflow-apply" ) </dev/null >/dev/null 2>&1 &
    ;;
  *)
    reply "405 Method Not Allowed" '{"error":"method"}'
    ;;
esac
PFEOF
chmod 755 /www-portalflow/portalflow/config

cat > /www-portalflow/portalflow/go <<'PFEOF'
#!/bin/sh
. "${PF_ROOT:-}/usr/lib/portalflow/common.sh"
url=$(jsonfilter -i "$SETTINGS" -e '@.redirectUrl' 2>/dev/null)
printf 'Status: 302 Found\r\nLocation: %s\r\nContent-Length: 0\r\n\r\n' "${url:-https://www.facebook.com/}"
PFEOF
chmod 755 /www-portalflow/portalflow/go


echo "==> Code administrateur"
if [ ! -s /etc/portalflow/key ]; then
  tr -dc 'a-z0-9' </dev/urandom | head -c 16 > /etc/portalflow/key
fi
chmod 600 /etc/portalflow/key
KEY=$(cat /etc/portalflow/key)

if [ ! -s /etc/portalflow/settings.json ]; then
  . /usr/lib/portalflow/common.sh
  save_settings "https://www.facebook.com/" "Wi-Fi invité" "Bienvenue ! Touchez le bouton pour vous connecter à Internet."
fi

echo "==> Configuration du portail captif (NoDogSplash)"
uci -q get 'nodogsplash.@nodogsplash[0]' >/dev/null || uci add nodogsplash nodogsplash >/dev/null
uci set 'nodogsplash.@nodogsplash[0].enabled=1'
uci set 'nodogsplash.@nodogsplash[0].gatewayinterface=br-lan'
uci set 'nodogsplash.@nodogsplash[0].maxclients=250'
uci set 'nodogsplash.@nodogsplash[0].sessiontimeout=1440'
uci set 'nodogsplash.@nodogsplash[0].authidletimeout=240'
if ! uci -q get 'nodogsplash.@nodogsplash[0].users_to_router' | grep -q 8787; then
  uci add_list 'nodogsplash.@nodogsplash[0].users_to_router=allow tcp port 8787'
fi
uci commit nodogsplash

echo "==> Démarrage"
/etc/init.d/portalflow enable
/etc/init.d/portalflow restart
/usr/bin/portalflow-apply
/etc/init.d/nodogsplash enable
/etc/init.d/nodogsplash restart

LAN_IP=$(uci -q get network.lan.ipaddr | cut -d/ -f1)
echo ""
echo "=============================================="
echo " PortalFlow est installé."
echo " Adresse du routeur : http://${LAN_IP}:8787"
echo " Code administrateur : ${KEY}"
echo " (à saisir dans l'application PortalFlow)"
echo "=============================================="
