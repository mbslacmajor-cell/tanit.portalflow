# PortalFlow APK local

Cette application Expo est un compagnon mobile pour une passerelle captive que vous contrôlez. Elle permet de saisir l’adresse du gateway, tester son API locale, saisir une URL de destination et envoyer une configuration après action de l’utilisateur.

## Limite importante

Android ne permet pas à une application de rejoindre silencieusement n’importe quel Wi-Fi. Selon la version Android, l’utilisateur doit confirmer la connexion ou ouvrir les réglages réseau. L’application ne contourne pas cette protection.

L’application ne configure pas directement un modem arbitraire. Elle appelle uniquement une API que vous installez et authentifiez sur votre OpenWrt, Raspberry Pi ou passerelle Linux.

## API attendue sur la passerelle

`GET /portalflow/health`

```json
{
  "name": "PortalFlow Gateway",
  "apiVersion": "1",
  "authenticated": true
}
```

`POST /portalflow/config`

```json
{
  "redirectUrl": "https://www.facebook.com/votre-page"
}
```

Réponse attendue : HTTP 200 avec un JSON de confirmation. L’API doit vérifier une authentification forte, limiter les adresses autorisées et journaliser les changements. Ne l’exposez pas directement sur Internet sans HTTPS, authentification et filtrage réseau.

L’API doit ensuite traduire `redirectUrl` en configuration OpenNDS. Elle doit notamment installer le ThemeSpec PortalFlow, configurer le walled garden nécessaire, conserver le blocage IPv6 avant authentification et désactiver le flow offloading incompatible avec le contrôle du portail.

## Installation et test

```sh
npm install
npx expo start
```

Pour un APK de développement Android, il faut un environnement Android ou un service de build Expo/EAS. Après installation d’EAS CLI et connexion à votre compte :

```sh
npx eas build:configure
npx eas build --platform android --profile preview
```

Le fichier `app.json` autorise les appels HTTP vers une adresse locale de gateway (`usesCleartextTraffic`). Pour un déploiement réel, préférez HTTPS avec un certificat valide ou une API strictement limitée au réseau local.

## Obtenir l'APK via GitHub (sans installer Android Studio)

1. Poussez ce projet sur GitHub (branche `main`).
2. Onglet **Actions** : le workflow « Build APK » se lance automatiquement (≈10–15 min).
3. Onglet **Releases** : téléchargez `PortalFlow.apk` depuis la release « PortalFlow (dernier build) ».
4. Sur le téléphone Android : ouvrez le fichier, autorisez « Installer des applications inconnues » si demandé, puis installez.

## Service côté passerelle

L'application ne fonctionne que si `gateway/portalflow_gateway.py` tourne sur votre passerelle : voir `gateway/README.md`.

## Compatibilité modems / routeurs

L'application fonctionne avec **n'importe quel modem** pour : rechercher le modem sur le Wi-Fi (adresses courantes + passerelle du réseau), reconnaître sa marque et ouvrir son interface d'administration dans l'application.

L'envoi automatique du lien de redirection (« Appliquer à la passerelle ») nécessite le service `gateway/portalflow_gateway.py` sur un appareil du réseau (routeur OpenWrt, Raspberry Pi ou PC Linux). Les modems d'opérateur (box) n'ont en général pas de portail captif intégré : aucune application ne peut l'imposer de l'extérieur. Les systèmes OpenWrt, MikroTik et Ubiquiti UniFi gèrent les portails captifs nativement.
