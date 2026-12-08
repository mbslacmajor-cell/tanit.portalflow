#!/usr/bin/env python3
"""Génère install.sh (fichier unique autonome) à partir du dossier files/."""
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'files')
FILES = [
    ('/usr/lib/portalflow/common.sh', '644'),
    ('/usr/bin/portalflow-apply', '755'),
    ('/etc/init.d/portalflow', '755'),
    ('/www-portalflow/portalflow/health', '755'),
    ('/www-portalflow/portalflow/config', '755'),
    ('/www-portalflow/portalflow/go', '755'),
]
out = ['''#!/bin/sh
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
''']
for path, mode in FILES:
    body = open(ROOT + path, encoding='utf-8').read()
    assert 'PFEOF' not in body
    out.append(f"cat > {path} <<'PFEOF'\n{body}PFEOF\nchmod {mode} {path}\n")
out.append('''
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
''')
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'install.sh'), 'w', encoding='utf-8').write('\n'.join(out))
