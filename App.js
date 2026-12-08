import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Modal, Platform, Pressable, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Network from 'expo-network';

const DEFAULT_GATEWAY = 'http://192.168.50.1:8787';
const TIMEOUT_MS = 8000;
const NOT_WIFI_TEXT = 'Pas de Wi-Fi détecté. Touchez « Ouvrir les réglages Wi-Fi » en haut de l’écran, connectez-vous au réseau de la boutique, puis revenez ici : la recherche démarre toute seule.';
const INSTALL_CMD = 'wget -qO- https://raw.githubusercontent.com/mbslacmajor-cell/tanit.portalflow/main/gateway/openwrt/install.sh | sh';

const COMMON_GATEWAYS = ['192.168.1.1', '192.168.0.1', '192.168.0.254', '192.168.1.254', '192.168.8.1', '192.168.100.1', '192.168.88.1', '192.168.50.1', '192.168.2.1', '192.168.10.1', '10.0.0.1', '10.0.1.1', '172.16.0.1'];

const BRANDS = [
  ['OpenWrt', /openwrt|luci/i],
  ['MikroTik', /mikrotik|routeros/i],
  ['Ubiquiti UniFi', /ubiquiti|unifi/i],
  ['TP-Link', /tp-?link|tplink|archer/i],
  ['Huawei', /huawei|hilink/i],
  ['ZTE', /\bzte\b/i],
  ['ASUS', /asus/i],
  ['Tenda', /tenda/i],
  ['Mercusys', /mercusys/i],
  ['D-Link', /d-?link/i],
  ['Netgear', /netgear/i],
  ['Xiaomi', /xiaomi|miwifi/i],
  ['Linksys', /linksys/i],
  ['Livebox', /livebox/i],
  ['Freebox', /freebox/i]
];

const PORTAL_CAPABLE = ['OpenWrt', 'MikroTik', 'Ubiquiti UniFi'];

function detectBrand(text) {
  const found = BRANDS.find(([, re]) => re.test(text));
  return found ? found[0] : null;
}

async function probeDevice(ip) {
  const result = { ip, portalflow: false, brand: null, title: null, reachable: false };
  const [pf, web] = await Promise.allSettled([
    request(`http://${ip}:8787/portalflow/health`, {}, 2200),
    request(`http://${ip}/`, {}, 2200)
  ]);
  if (pf.status === 'fulfilled' && pf.value.ok) {
    try {
      const data = await pf.value.json();
      if (data && data.apiVersion) {
        result.portalflow = true;
        result.reachable = true;
      }
    } catch {}
  }
  if (web.status === 'fulfilled') {
    result.reachable = true;
    try {
      const server = web.value.headers.get('server') || '';
      const body = (await web.value.text()).slice(0, 6000);
      const title = /<title[^>]*>([^<]{1,80})<\/title>/i.exec(body);
      result.title = title ? title[1].trim() : null;
      result.brand = detectBrand(`${server} ${result.title || ''} ${body}`);
    } catch {}
  }
  return result;
}

const DEFAULT_TARGET = 'https://www.facebook.com/';

function normalizeGateway(value) {
  const raw = value.trim().replace(/\/$/, '');
  return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
}

function validateTarget(value) {
  try {
    const parsed = new URL(value.trim());
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.hostname.includes('.') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

async function request(url, options = {}, timeout = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function explainError(error, gatewayUrl) {
  if (error && error.name === 'AbortError') {
    return `Aucune réponse de ${gatewayUrl} après ${TIMEOUT_MS / 1000} s. Le téléphone est-il connecté au Wi-Fi de la passerelle ? (les données mobiles peuvent bloquer l’accès : désactivez-les un instant)`;
  }
  if (error && error.message === 'HTTP 401') {
    return 'Code administrateur incorrect. Il s’affiche à la fin de l’installation sur le routeur (ou : cat /etc/portalflow/key).';
  }
  if (error && /^HTTP/.test(error.message || '')) {
    return `La passerelle répond mais pas avec l’API PortalFlow (${error.message}). Vérifiez le port et que le service PortalFlow est démarré.`;
  }
  return `Connexion impossible à ${gatewayUrl}. Vérifiez : 1) Wi-Fi connecté au bon réseau, 2) adresse IP et port, 3) service PortalFlow démarré sur la passerelle.`;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const [gateway, setGateway] = useState(DEFAULT_GATEWAY);
  const [target, setTarget] = useState(DEFAULT_TARGET);
  const [status, setStatus] = useState({ type: 'idle', text: 'Prêt à tester votre passerelle.' });
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [adminUrl, setAdminUrl] = useState(null);
  const [scanned, setScanned] = useState(false);
  const [adminKey, setAdminKey] = useState('');
  const [shopName, setShopName] = useState('');
  const [message, setMessage] = useState('');
  const gatewayUrl = useMemo(() => normalizeGateway(gateway), [gateway]);

  const scanRef = useRef(null);
  const wifiOpenedRef = useRef(false);
  const scanningRef = useRef(false);

  async function scanNetwork(options = {}) {
    if (scanningRef.current) return;
    scanningRef.current = true;
    const attempts = options.retry ? 4 : 1;
    setScanning(true);
    setDevices([]);
    setStatus({ type: 'working', text: options.auto ? 'Recherche automatique de votre modem sur le Wi-Fi…' : 'Recherche de votre modem sur le réseau Wi-Fi…' });
    try {
      let results = [];
      let onWifi = false;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 2500));
        const state = await Network.getNetworkStateAsync();
        onWifi = state.type === Network.NetworkStateType.WIFI && !!state.isConnected;
        if (!onWifi) continue;
        const candidates = [];
        const ip = await Network.getIpAddressAsync();
        const match = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(ip || '');
        if (match) {
          candidates.push(`${match[1]}.${match[2]}.${match[3]}.1`, `${match[1]}.${match[2]}.${match[3]}.254`);
        }
        COMMON_GATEWAYS.forEach((g) => candidates.push(g));
        const unique = [...new Set(candidates)];
        results = (await Promise.all(unique.map(probeDevice))).filter((d) => d.reachable);
        if (results.length > 0) break;
      }
      if (!onWifi) {
        setStatus({ type: options.auto ? 'working' : 'error', text: NOT_WIFI_TEXT });
        return;
      }
      setDevices(results);
      setScanned(true);
      if (results.length === 0) {
        setStatus({ type: 'error', text: 'Wi-Fi connecté, mais aucun modem ne répond. Coupez les données mobiles, vérifiez que vous êtes sur le Wi-Fi de la boutique, ou saisissez l’adresse du modem à la main.' });
      } else {
        const portalflow = results.find((d) => d.portalflow);
        if (portalflow) pickDevice(portalflow);
        else if (results.length === 1) pickDevice(results[0]);
        else setStatus({ type: 'success', text: `${results.length} appareils trouvés. Touchez celui de votre modem pour le sélectionner.` });
      }
    } catch {
      setStatus({ type: 'error', text: 'Recherche impossible. Saisissez l’adresse du modem à la main.' });
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  }
  scanRef.current = scanNetwork;

  useEffect(() => {
    scanRef.current({ auto: true });
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && wifiOpenedRef.current) {
        wifiOpenedRef.current = false;
        scanRef.current({ auto: true, retry: true });
      }
    });
    return () => subscription.remove();
  }, []);

  function pickDevice(device) {
    setGateway(device.portalflow ? `http://${device.ip}:8787` : `http://${device.ip}`);
    if (device.portalflow) {
      setStatus({ type: 'success', text: `Service PortalFlow détecté sur ${device.ip}. Saisissez le lien du portail, puis « Appliquer à la passerelle ».` });
    } else if (device.brand && PORTAL_CAPABLE.includes(device.brand)) {
      setStatus({ type: 'working', text: `${device.brand} détecté sur ${device.ip}. Ce système gère les portails captifs : ouvrez son interface pour l’activer.` });
    } else {
      setStatus({ type: 'working', text: `Modem détecté sur ${device.ip}${device.brand ? ` (${device.brand})` : ''}. Seul, il ne peut pas afficher votre page aux clients : suivez le guide « Installer le portail » plus bas pour ajouter un routeur OpenWrt à la boutique.` });
    }
  }

  function shareInstall() {
    Share.share({ message: INSTALL_CMD });
  }

  async function openWifiSettings() {
    wifiOpenedRef.current = true;
    try {
      if (Platform.OS === 'android') {
        await Linking.sendIntent('android.settings.WIFI_SETTINGS');
      } else {
        await Linking.openSettings();
      }
    } catch {
      Linking.openSettings();
    }
  }

  async function testGateway() {
    setBusy(true);
    setStatus({ type: 'working', text: 'Recherche du service PortalFlow sur la passerelle…' });
    try {
      const response = await request(`${gatewayUrl}/portalflow/health`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      try {
        const cfgResponse = await request(`${gatewayUrl}/portalflow/config`);
        if (cfgResponse.ok) {
          const cfg = await cfgResponse.json();
          if (cfg.redirectUrl) setTarget(cfg.redirectUrl);
          if (cfg.shopName) setShopName(cfg.shopName);
          if (cfg.message) setMessage(cfg.message);
        }
      } catch {}
      setStatus({ type: 'success', text: `Routeur détecté : ${data.name || 'PortalFlow Gateway'}${data.portal === 'running' ? ' · portail actif' : ''}. Saisissez le code administrateur, puis appliquez.` });
    } catch (error) {
      setStatus({ type: 'error', text: explainError(error, gatewayUrl) });
    } finally {
      setBusy(false);
    }
  }

  async function applyConfiguration() {
    if (!validateTarget(target)) {
      Alert.alert('URL invalide', 'Utilisez une adresse HTTP ou HTTPS complète, sans identifiants.');
      return;
    }
    setBusy(true);
    setStatus({ type: 'working', text: 'Envoi de la configuration à la passerelle…' });
    try {
      const response = await request(`${gatewayUrl}/portalflow/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PortalFlow-Key': adminKey.trim() },
        body: JSON.stringify({ redirectUrl: target.trim(), shopName: shopName.trim(), message: message.trim() })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setStatus({ type: 'success', text: 'Portail mis à jour. Les clients qui se connectent à votre Wi-Fi verront votre page, puis seront dirigés vers votre lien (quelques secondes pour appliquer).' });
    } catch (error) {
      setStatus({ type: 'error', text: `Configuration non envoyée. ${explainError(error, gatewayUrl)} Si votre modem n’a pas le service PortalFlow, utilisez « Interface ↗ » pour le régler directement.` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#08101d" />
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.topline}>
          <Text style={styles.brand}>Portal<Text style={styles.brandAccent}>Flow</Text></Text>
          <Text style={styles.version}>APK / GATEWAY</Text>
        </View>

        <View style={styles.hero}>
          <Text style={styles.kicker}>PORTAIL CAPTIF</Text>
          <Text style={styles.title}>Votre Wi-Fi, votre vitrine.</Text>
          <Text style={styles.subtitle}>Vos clients se connectent au Wi-Fi de la boutique et arrivent sur votre page Facebook ou votre site.</Text>
        </View>

        <View style={styles.wifiNow}>
          <Text style={styles.wifiNowStep}>ÉTAPE 1</Text>
          <Text style={styles.wifiNowTitle}>Connectez ce téléphone au Wi-Fi de votre boutique</Text>
          <Text style={styles.wifiNowText}>Touchez le bouton, choisissez le Wi-Fi de votre modem ou routeur, puis revenez dans PortalFlow : la recherche du modem démarre toute seule.</Text>
          <Pressable style={styles.wifiNowButton} onPress={openWifiSettings}><Text style={styles.primaryText}>Ouvrir les réglages Wi-Fi</Text><Text style={styles.primaryArrow}>↗</Text></Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>ÉTAPE 2 / ROUTEUR</Text>
          <Text style={styles.heading}>Routeur de la boutique</Text>
          <Text style={styles.help}>Routeur OpenWrt de la boutique avec PortalFlow installé.</Text>
          <TextInput value={gateway} onChangeText={setGateway} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} placeholder="http://192.168.50.1:8787" placeholderTextColor="#617593" />
          <Pressable style={[styles.ghostButton, (busy || scanning) && styles.disabled]} onPress={() => scanNetwork({})} disabled={busy || scanning}>
            <Text style={styles.secondaryText}>{scanning ? 'Recherche en cours…' : 'Rechercher mon modem'}</Text>
            {scanning ? <ActivityIndicator color="#70e6d1" /> : <Text style={styles.arrow}>⌁</Text>}
          </Pressable>
          {devices.map((d) => (
            <View key={d.ip} style={styles.device}>
              <Pressable style={styles.deviceMain} onPress={() => pickDevice(d)}>
                <Text style={styles.deviceIp}>{d.ip}{d.portalflow ? '  ✓ PortalFlow' : ''}</Text>
                <Text style={styles.deviceMeta}>{d.brand || d.title || 'Appareil réseau'}</Text>
              </Pressable>
              <Pressable style={styles.deviceOpen} onPress={() => setAdminUrl(`http://${d.ip}`)}>
                <Text style={styles.deviceOpenText}>Interface ↗</Text>
              </Pressable>
            </View>
          ))}
          <TextInput value={adminKey} onChangeText={setAdminKey} autoCapitalize="none" autoCorrect={false} secureTextEntry style={styles.input} placeholder="Code administrateur (affiché à l’installation)" placeholderTextColor="#617593" />
          <Pressable style={[styles.secondaryButton, busy && styles.disabled]} onPress={testGateway} disabled={busy}><Text style={styles.secondaryText}>Tester la passerelle</Text><Text style={styles.arrow}>→</Text></Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>ÉTAPE 3 / VOTRE BOUTIQUE</Text>
          <Text style={styles.heading}>Page d’accueil Wi-Fi</Text>
          <Text style={styles.help}>Vos clients voient d’abord cette page, touchent « Se connecter », puis arrivent sur votre lien.</Text>
          <TextInput value={shopName} onChangeText={setShopName} maxLength={60} style={styles.input} placeholder="Nom de la boutique" placeholderTextColor="#617593" />
          <TextInput value={message} onChangeText={setMessage} maxLength={200} multiline style={[styles.input, styles.multiline]} placeholder="Message d’accueil (ex. Bienvenue ! Wi-Fi offert)" placeholderTextColor="#617593" />
          <TextInput value={target} onChangeText={setTarget} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} placeholder="Lien Facebook ou site web" placeholderTextColor="#617593" />
          <Pressable style={[styles.primaryButton, busy && styles.disabled]} onPress={applyConfiguration} disabled={busy}><Text style={styles.primaryText}>{busy ? 'Traitement…' : 'Appliquer à la boutique'}</Text><Text style={styles.primaryArrow}>→</Text></Pressable>
        </View>

        <View style={[styles.statusBox, styles[`status_${status.type}`]]}><View style={styles.statusDot} /><Text style={styles.statusText}>{status.text}</Text></View>

        {scanned && !devices.some((d) => d.portalflow) ? (
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>INSTALLER LE PORTAIL</Text>
            <Text style={styles.heading}>Une seule fois, sur le routeur</Text>
            <Text style={styles.help}>Pour afficher votre page à chaque client, la boutique a besoin d’un routeur OpenWrt branché derrière votre modem actuel (le Wi-Fi de la boutique sera celui de ce routeur).</Text>
            <Text style={styles.step}>1  Branchez le routeur OpenWrt au modem (câble)</Text>
            <Text style={styles.step}>2  Connectez-vous-y en SSH (ssh root@192.168.1.1)</Text>
            <Text style={styles.step}>3  Collez la commande d’installation ci-dessous</Text>
            <Text style={styles.step}>4  Notez le code administrateur affiché</Text>
            <Text style={styles.step}>5  Revenez ici : « Rechercher mon modem »</Text>
            <Pressable style={[styles.ghostButton, { marginTop: 12 }]} onPress={shareInstall}><Text style={styles.secondaryText}>Envoyer la commande (copier / partager)</Text><Text style={styles.arrow}>↗</Text></Pressable>
          </View>
        ) : null}


        <View style={styles.steps}><Text style={styles.sectionLabel}>CE QUE VOIT LE CLIENT</Text><Text style={styles.step}>1  Le client rejoint le Wi-Fi de la boutique</Text><Text style={styles.step}>2  Votre page d’accueil s’affiche toute seule</Text><Text style={styles.step}>3  Il touche « Se connecter à Internet »</Text><Text style={styles.step}>4  Il arrive sur votre Facebook ou votre site</Text></View>
      </ScrollView>
      <Modal visible={!!adminUrl} animationType="slide" onRequestClose={() => setAdminUrl(null)}>
        <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
          <View style={styles.modalBar}>
            <Text style={styles.modalTitle} numberOfLines={1}>{adminUrl}</Text>
            <Pressable onPress={() => setAdminUrl(null)}><Text style={styles.modalClose}>Fermer ✕</Text></Pressable>
          </View>
          {adminUrl ? <WebView source={{ uri: adminUrl }} style={{ flex: 1 }} startInLoadingState javaScriptEnabled domStorageEnabled mixedContentMode="always" /> : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#08101d' },
  container: { padding: 22, paddingBottom: 48 },
  topline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 26, borderBottomWidth: 1, borderBottomColor: '#263956' },
  brand: { color: '#edf3ff', fontSize: 21, fontWeight: '800', letterSpacing: -1 },
  brandAccent: { color: '#70e6d1' },
  version: { color: '#7185a2', fontSize: 10, letterSpacing: 1.2 },
  hero: { paddingVertical: 34 },
  kicker: { color: '#70e6d1', fontSize: 11, fontWeight: '700', letterSpacing: 2 },
  title: { color: '#edf3ff', fontSize: 40, lineHeight: 45, fontWeight: '800', letterSpacing: -1.5, marginTop: 12 },
  subtitle: { color: '#9caec8', fontSize: 15, lineHeight: 23, marginTop: 16 },
  wifiNow: { padding: 18, backgroundColor: '#0d2a2b', borderWidth: 1, borderColor: '#1f5c57', borderRadius: 14, marginBottom: 18 },
  wifiNowStep: { color: '#70e6d1', fontSize: 11, letterSpacing: 2, fontWeight: '800', marginBottom: 6 },
  wifiNowTitle: { color: '#edf3ff', fontSize: 18, fontWeight: '800', lineHeight: 24, marginBottom: 6 },
  wifiNowText: { color: '#9caec8', fontSize: 13, lineHeight: 19, marginBottom: 14 },
  wifiNowButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#70e6d1', borderRadius: 10, paddingVertical: 15, paddingHorizontal: 16 },
  warning: { flexDirection: 'row', gap: 11, padding: 15, backgroundColor: '#302714', borderWidth: 1, borderColor: '#6e5729', borderRadius: 12, marginBottom: 18 },
  warningMark: { color: '#ffd07a', borderWidth: 1, borderColor: '#ffd07a', borderRadius: 11, width: 21, height: 21, textAlign: 'center', lineHeight: 19, fontWeight: '800' },
  warningText: { flex: 1, color: '#d5c49d', fontSize: 12, lineHeight: 18 },
  bold: { color: '#ffd07a', fontWeight: '800' },
  card: { backgroundColor: '#101c2e', borderWidth: 1, borderColor: '#263956', borderRadius: 14, padding: 19, marginBottom: 14 },
  sectionLabel: { color: '#70e6d1', fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  heading: { color: '#edf3ff', fontSize: 21, fontWeight: '800', letterSpacing: -.5, marginTop: 7 },
  help: { color: '#7e93b0', fontSize: 12, lineHeight: 18, marginTop: 8, marginBottom: 14 },
  input: { backgroundColor: '#0a1527', color: '#edf3ff', borderWidth: 1, borderColor: '#365178', borderRadius: 9, paddingHorizontal: 13, paddingVertical: 14, fontSize: 13, marginBottom: 12 },
  primaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#70e6d1', borderRadius: 9, paddingVertical: 14, paddingHorizontal: 15 },
  primaryText: { color: '#07151d', fontWeight: '800', fontSize: 13 },
  primaryArrow: { color: '#07151d', fontSize: 20 },
  secondaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#203554', borderRadius: 9, paddingVertical: 14, paddingHorizontal: 15 },
  secondaryText: { color: '#edf3ff', fontWeight: '700', fontSize: 13 },
  ghostButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: '#365178', borderRadius: 9, paddingVertical: 14, paddingHorizontal: 15, marginBottom: 10 },
  arrow: { color: '#70e6d1', fontSize: 19 },
  disabled: { opacity: .55 },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  device: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0a1527', borderWidth: 1, borderColor: '#365178', borderRadius: 9, marginBottom: 10 },
  deviceMain: { flex: 1, padding: 13 },
  deviceIp: { color: '#edf3ff', fontWeight: '700', fontSize: 14 },
  deviceMeta: { color: '#7e93b0', fontSize: 11, marginTop: 3 },
  deviceOpen: { paddingHorizontal: 13, paddingVertical: 13 },
  deviceOpenText: { color: '#70e6d1', fontWeight: '700', fontSize: 12 },
  modalBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderBottomWidth: 1, borderBottomColor: '#263956', backgroundColor: '#08101d' },
  modalTitle: { flex: 1, color: '#9caec8', fontSize: 12, marginRight: 12 },
  modalClose: { color: '#70e6d1', fontWeight: '800', fontSize: 13 },
  statusBox: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, padding: 13, borderRadius: 10, borderWidth: 1, marginBottom: 14 },
  status_idle: { backgroundColor: '#101c2e', borderColor: '#263956' },
  status_working: { backgroundColor: '#222036', borderColor: '#504878' },
  status_success: { backgroundColor: '#102d2b', borderColor: '#286a61' },
  status_error: { backgroundColor: '#321d25', borderColor: '#713642' },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#70e6d1' },
  statusText: { flex: 1, color: '#b8c9df', fontSize: 12, lineHeight: 17 },
  wifiButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#14243a', borderWidth: 1, borderColor: '#263956', borderRadius: 12, padding: 15, marginBottom: 26 },
  wifiIcon: { color: '#94aaff', fontSize: 29, marginRight: 13 },
  wifiCopy: { flex: 1 },
  wifiTitle: { color: '#edf3ff', fontWeight: '700', fontSize: 13 },
  wifiHelp: { color: '#7e93b0', fontSize: 11, lineHeight: 16, marginTop: 3 },
  steps: { padding: 18, borderTopWidth: 1, borderTopColor: '#263956' },
  step: { color: '#9caec8', fontSize: 12, lineHeight: 23 }
});
