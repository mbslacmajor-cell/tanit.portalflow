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

## Compatibilité

L'application trouve et identifie n'importe quel modem, et ouvre son interface d'administration. Pour afficher votre page aux clients du Wi-Fi, installez le portail PortalFlow sur un routeur OpenWrt : voir `gateway/README.md`.

## Dépannage : « le package semble ne pas être valide »

Le fichier publié est vérifié à chaque build (intégrité du zip + signature). Si Android refuse l'installation :
1. Désinstallez l'ancienne version de PortalFlow (Réglages → Applications).
2. Supprimez le fichier `PortalFlow.apk` déjà téléchargé, puis retéléchargez-le sur un Wi-Fi stable.
3. Comparez la taille avec celle indiquée dans la page de la release (un fichier plus petit est incomplet).
4. Ouvrez le fichier depuis l'application « Fichiers » / « Téléchargements », pas depuis un aperçu.
