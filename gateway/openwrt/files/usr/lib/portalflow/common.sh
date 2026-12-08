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
