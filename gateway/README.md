# Portail Wi-Fi de boutique — installation sur le routeur

But : un client qui rejoint le Wi-Fi de la boutique voit **votre page d'accueil**, touche « Se connecter à Internet », puis arrive sur **votre page Facebook ou votre site**.

## Ce qu'il faut
- Un routeur compatible **OpenWrt** (GL.iNet, TP-Link, Xiaomi, etc. — liste sur openwrt.org/toh), branché par câble sur votre modem actuel. Le Wi-Fi de la boutique devient celui de ce routeur.
- Un téléphone Android avec l'application PortalFlow.

## Installation (une seule fois)
1. Connectez-vous au routeur en SSH : `ssh root@192.168.1.1`
2. Collez la commande :

```
wget -qO- https://raw.githubusercontent.com/mbslacmajor-cell/tanit.portalflow/main/gateway/openwrt/install.sh | sh
```

   Si `wget` refuse HTTPS : `opkg update && opkg install ca-bundle libustream-mbedtls`, puis relancez. Autre solution : copiez `gateway/openwrt/install.sh` depuis un PC avec `scp -O install.sh root@192.168.1.1:/tmp/` puis `sh /tmp/install.sh`.
3. À la fin, le script affiche l'adresse du routeur et le **code administrateur** (à retrouver plus tard avec `cat /etc/portalflow/key`).

## Utilisation avec l'application
1. Connectez le téléphone au Wi-Fi de la boutique, coupez les données mobiles.
2. « Rechercher mon modem » → choisissez l'appareil marqué « ✓ PortalFlow ».
3. Saisissez le code administrateur, touchez « Tester la passerelle ».
4. Renseignez nom de la boutique, message d'accueil et lien Facebook / site, puis « Appliquer à la boutique ».

## Sécurité
- L'API n'écoute que sur le réseau local du routeur (pas depuis Internet).
- Toute modification exige le code administrateur (16 caractères aléatoires).
- Le lien est validé (http/https uniquement) et les textes sont nettoyés avant d'être affichés.

## Tests
`sh gateway/openwrt/test/run-tests.sh` vérifie la logique des scripts sans routeur. Les tests ne remplacent pas un essai sur le matériel réel.

## Autres matériels
`gateway/portalflow_gateway.py` est une version de démonstration pour PC / Raspberry Pi (elle ne crée pas de portail captif à elle seule).
