import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Network from 'expo-network';

const DEFAULT_GATEWAY = 'http://192.168.50.1:8787';
const TIMEOUT_MS = 8000;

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
  const gatewayUrl = useMemo(() => normalizeGateway(gateway), [gateway]);

  async function scanNetwork() {
    setScanning(true);
    setDevices([]);
    setStatus({ type: 'working', text: 'Recherche de votre modem sur le réseau Wi-Fi…' });
    try {
      const state = await Network.getNetworkStateAsync();
      if (state.type !== Network.NetworkStateType.WIFI || !state.isConnected) {
        setStatus({ type: 'error', text: 'Le téléphone n’est pas connecté à un Wi-Fi. Touchez « Ouvrir les réglages Wi-Fi », rejoignez le réseau du modem, puis relancez la recherche.' });
        return;
      }
      const candidates = [];
      const ip = await Network.getIpAddressAsync();
      const match = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(ip || '');
      if (match) {
        candidates.push(`${match[1]}.${match[2]}.${match[3]}.1`, `${match[1]}.${match[2]}.${match[3]}.254`);
      }
      COMMON_GATEWAYS.forEach((g) => candidates.push(g));
      const unique = [...new Set(candidates)];
      const results = (await Promise.all(unique.map(probeDevice))).filter((d) => d.reachable);
      setDevices(results);
      if (results.length === 0) {
        setStatus({ type: 'error', text: 'Aucun modem trouvé. Vérifiez que le Wi-Fi du modem est bien connecté (coupez les données mobiles), ou saisissez son adresse à la main.' });
      } else {
        setStatus({ type: 'success', text: `${results.length} appareil(s) trouvé(s). Touchez celui de votre modem pour le sélectionner.` });
      }
    } catch {
      setStatus({ type: 'error', text: 'Recherche impossible. Saisissez l’adresse du modem à la main.' });
    } finally {
      setScanning(false);
    }
  }

  function pickDevice(device) {
    setGateway(device.portalflow ? `http://${device.ip}:8787` : `http://${device.ip}`);
    if (device.portalflow) {
      setStatus({ type: 'success', text: `Service PortalFlow détecté sur ${device.ip}. Saisissez le lien du portail, puis « Appliquer à la passerelle ».` });
    } else if (device.brand && PORTAL_CAPABLE.includes(device.brand)) {
      setStatus({ type: 'working', text: `${device.brand} détecté sur ${device.ip}. Ce modem gère les portails captifs : ouvrez son interface pour activer le portail, ou installez le service PortalFlow.` });
    } else {
      setStatus({ type: 'working', text: `Modem détecté sur ${device.ip}${device.brand ? ` (${device.brand})` : ''}. Il n’a pas de portail captif intégré : ouvrez son interface pour le régler, ou installez le service PortalFlow sur un Raspberry Pi / PC du réseau.` });
    }
  }

  async function openWifiSettings() {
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
      setStatus({ type: 'success', text: `Passerelle détectée : ${data.name || 'PortalFlow Gateway'} · API v${data.apiVersion || '1'}` });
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirectUrl: target.trim() })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setStatus({ type: 'success', text: 'Configuration envoyée. Les nouveaux clients passeront par le portail.' });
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
          <Text style={styles.title}>Votre gateway, maîtrisé.</Text>
          <Text style={styles.subtitle}>Connectez l’application à une passerelle que vous contrôlez, puis appliquez une destination pour le portail Wi-Fi.</Text>
        </View>

        <View style={styles.warning}>
          <Text style={styles.warningMark}>!</Text>
          <Text style={styles.warningText}><Text style={styles.bold}>Android protège la connexion Wi-Fi.</Text> L’application peut tester et configurer votre gateway après autorisation, mais ne peut pas rejoindre silencieusement n’importe quel Wi-Fi.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>01 / PASSERELLE</Text>
          <Text style={styles.heading}>Adresse du gateway</Text>
          <Text style={styles.help}>API locale PortalFlow installée sur OpenWrt ou Raspberry Pi.</Text>
          <TextInput value={gateway} onChangeText={setGateway} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} placeholder="http://192.168.50.1:8787" placeholderTextColor="#617593" />
          <Pressable style={[styles.ghostButton, (busy || scanning) && styles.disabled]} onPress={scanNetwork} disabled={busy || scanning}>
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
          <Pressable style={[styles.secondaryButton, busy && styles.disabled]} onPress={testGateway} disabled={busy}><Text style={styles.secondaryText}>Tester la passerelle</Text><Text style={styles.arrow}>→</Text></Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>02 / DESTINATION</Text>
          <Text style={styles.heading}>Lien du portail</Text>
          <Text style={styles.help}>La page sera proposée avant la validation OpenNDS.</Text>
          <TextInput value={target} onChangeText={setTarget} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} placeholder="https://www.facebook.com/votre-page" placeholderTextColor="#617593" />
          <Pressable style={[styles.primaryButton, busy && styles.disabled]} onPress={applyConfiguration} disabled={busy}><Text style={styles.primaryText}>{busy ? 'Traitement…' : 'Appliquer à la passerelle'}</Text><Text style={styles.primaryArrow}>→</Text></Pressable>
        </View>

        <View style={[styles.statusBox, styles[`status_${status.type}`]]}><View style={styles.statusDot} /><Text style={styles.statusText}>{status.text}</Text></View>

        <Pressable style={styles.wifiButton} onPress={openWifiSettings}><Text style={styles.wifiIcon}>⌁</Text><View style={styles.wifiCopy}><Text style={styles.wifiTitle}>Ouvrir les réglages Wi-Fi</Text><Text style={styles.wifiHelp}>Rejoignez le Wi-Fi de votre passerelle, puis revenez dans l’application.</Text></View><Text style={styles.arrow}>↗</Text></Pressable>

        <View style={styles.steps}><Text style={styles.sectionLabel}>FLUX SÉCURISÉ</Text><Text style={styles.step}>1  Rejoindre le SSID invité</Text><Text style={styles.step}>2  Tester l’API de la passerelle</Text><Text style={styles.step}>3  Envoyer le lien de redirection</Text><Text style={styles.step}>4  Valider l’accès dans OpenNDS</Text></View>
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
