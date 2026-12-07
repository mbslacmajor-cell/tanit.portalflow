# Service PortalFlow pour la passerelle

L'application Android a besoin de ce petit service sur votre routeur / Raspberry Pi / PC Linux.

## Installation (Raspberry Pi, Linux, OpenWrt avec python3)

OpenWrt : `opkg update && opkg install python3-light`

```
scp portalflow_gateway.py root@192.168.50.1:/root/
ssh root@192.168.50.1
python3 /root/portalflow_gateway.py 8787
```

Le service écoute sur le port **8787** (le port 80 est souvent pris par l'interface du routeur).

## Dans l'application

1. Rejoignez le Wi-Fi de la passerelle.
2. Adresse : `http://192.168.50.1:8787` (ou « Détecter depuis le Wi-Fi »).
3. « Tester la passerelle » doit afficher « Passerelle détectée ».
4. Saisissez le lien du portail, puis « Appliquer à la passerelle ».

L'URL enregistrée est servie par `http://IP_DE_LA_PASSERELLE:8787/portalflow/go` (redirection 302) :
utilisez cette adresse comme destination dans votre portail captif.

## Démarrage automatique

Linux (systemd) : créez `/etc/systemd/system/portalflow.service` avec
`ExecStart=/usr/bin/python3 /opt/portalflow/portalflow_gateway.py 8787`, puis `systemctl enable --now portalflow`.

OpenWrt : ajoutez `python3 /root/portalflow_gateway.py 8787 &` dans System → Startup → Local Startup.

## Sécurité

Le service refuse tout client qui n'est pas sur une adresse réseau privée (192.168.x.x, 10.x.x.x, 172.16-31.x.x).
N'ouvrez jamais ce port vers Internet.
