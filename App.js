import React, { useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Network from 'expo-network';

const DEFAULT_GATEWAY = 'http://192.168.50.1:8787';
const TIMEOUT_MS = 8000;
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

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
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
  const gatewayUrl = useMemo(() => normalizeGateway(gateway), [gateway]);

  async function detectGateway() {
    setBusy(true);
    setStatus({ type: 'working', text: 'Lecture du réseau Wi-Fi…' });
    try {
      const state = await Network.getNetworkStateAsync();
      if (state.type !== Network.NetworkStateType.WIFI || !state.isConnected) {
        setStatus({ type: 'error', text: 'Le téléphone n’est pas connecté à un Wi-Fi. Touchez « Ouvrir les réglages Wi-Fi », rejoignez le réseau de votre passerelle, puis revenez ici.' });
        return;
      }
      const ip = await Network.getIpAddressAsync();
      const match = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(ip || '');
      if (!match) throw new Error('IP illisible');
      const guess = `http://${match[1]}.${match[2]}.${match[3]}.1:8787`;
      setGateway(guess);
      setStatus({ type: 'success', text: `Wi-Fi détecté (IP du téléphone : ${ip}). Adresse probable de la passerelle : ${guess}. Touchez « Tester la passerelle ».` });
    } catch {
      setStatus({ type: 'error', text: 'Impossible de lire l’état du Wi-Fi. Saisissez l’adresse de la passerelle à la main.' });
    } finally {
      setBusy(false);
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
      setStatus({ type: 'error', text: `Configuration non envoyée. ${explainError(error, gatewayUrl)}` });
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
          <Pressable style={[styles.ghostButton, busy && styles.disabled]} onPress={detectGateway} disabled={busy}><Text style={styles.secondaryText}>Détecter depuis le Wi-Fi</Text><Text style={styles.arrow}>⌁</Text></Pressable>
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
