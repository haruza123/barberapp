import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Linking,
  Platform,
  Alert,
  TextInput as RNTextInput,
} from 'react-native';
import { Text } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { FONTS, TYPE } from '../constants/typography';
import { IconTile } from './IconTile';

interface AppDownloadModalProps {
  visible: boolean;
  onClose: () => void;
  isOwner?: boolean;
}

interface DownloadLinksConfig {
  winExeUrl: string;
  macDmgUrl: string;
  androidApkUrl: string;
  version: string;
}

const DEFAULT_LINKS: DownloadLinksConfig = {
  winExeUrl: process.env.EXPO_PUBLIC_WINDOWS_INSTALLER_URL || '',
  macDmgUrl: process.env.EXPO_PUBLIC_MAC_INSTALLER_URL || '',
  androidApkUrl: process.env.EXPO_PUBLIC_ANDROID_INSTALLER_URL || '',
  version: '1.0.1',
};

const STORAGE_KEY = '@barberease_download_links_v1';

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({ visible, onClose, isOwner = false }) => {
  const { colors, language } = useAppTheme();
  const isEn = language === 'en';

  const [links, setLinks] = useState<DownloadLinksConfig>(DEFAULT_LINKS);
  const [editMode, setEditMode] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          for (const key of ['winExeUrl', 'macDmgUrl', 'androidApkUrl'] as const) {
            if (typeof saved[key] !== 'string' || saved[key].startsWith('https://github.com/barberease-pos/releases/')) {
              delete saved[key];
            }
          }
          setLinks({ ...DEFAULT_LINKS, ...saved });
        } catch {
          // ignore
        }
      }
    }).catch(error => console.warn('Gagal membaca link unduhan:', error));

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handler = (e: any) => {
        e.preventDefault();
        setDeferredPrompt(e);
      };
      window.addEventListener('beforeinstallprompt', handler as any);
      return () => window.removeEventListener('beforeinstallprompt', handler as any);
    }
  }, []);

  const saveLinks = async () => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(links));
      setEditMode(false);
      Alert.alert(
        isEn ? 'Saved' : 'Tersimpan',
        isEn ? 'Installer download links updated.' : 'Link unduhan installer berhasil diperbarui.'
      );
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan link.');
    }
  };

  const handleInstallPwa = async () => {
    if (Platform.OS === 'web' && deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return;
    }
    notify(
      isEn ? 'Install Web App (PWA)' : 'Pasang Web App (PWA)',
      isEn
        ? '• Chrome / Edge (Windows & Mac): Click the "Install App" icon on the right side of the address bar.\n• Safari (iPhone & iPad): Tap Share -> "Add to Home Screen".'
        : '• Chrome / Edge (PC & Android): Klik ikon "Install Aplikasi" di sebelah kanan kolom URL browser.\n• Safari (iPhone & iPad): Ketuk tombol Share -> pilih "Add to Home Screen" (Tambahkan ke Layar Utama).'
    );
  };

  const notify = (title: string, message: string) => {
    if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
    else Alert.alert(title, message);
  };

  const handleDownload = (platformName: string, url: string) => {
    if (!url || !/^https:\/\//i.test(url.trim())) {
      notify(
        isEn ? 'Link Not Configured' : 'Link Belum Diatur',
        isEn
          ? `Please build the ${platformName} installer or set your release link first.`
          : `Silakan jalankan perintah build untuk ${platformName} atau atur link Google Drive / GitHub Release terlebih dahulu.`
      );
      return;
    }
    Linking.openURL(url.trim()).catch(() => {
      notify('Info', `URL: ${url}`);
    });
  };

  const platforms = [
    {
      key: 'win',
      title: 'Windows Desktop (.EXE)',
      subtitle: isEn ? 'Windows 10 / 11 (64-bit) Cashier PC & Laptop' : 'PC & Laptop Kasir Windows 10 / 11 (64-bit)',
      badge: 'Setup .EXE',
      icon: 'microsoft-windows',
      color: '#0078D4',
      bg: '#E8F4FD',
      onPress: () => handleDownload('Windows (.exe)', links.winExeUrl),
    },
    {
      key: 'mac',
      title: 'macOS Desktop (.DMG)',
      subtitle: isEn ? 'Apple Silicon (M1–M4) & Intel Mac' : 'MacBook / iMac Apple Silicon (M1–M4) & Intel',
      badge: 'Installer .DMG',
      icon: 'apple',
      color: '#111827',
      bg: '#F3F4F6',
      onPress: () => handleDownload('macOS (.dmg)', links.macDmgUrl),
    },
    {
      key: 'apk',
      title: 'Android Mobile & Tablet (.APK)',
      subtitle: isEn ? 'Direct APK installer for Android Phones & POS Tablets' : 'File APK langsung untuk HP & Tablet Kasir Android',
      badge: 'Android .APK',
      icon: 'android',
      color: '#10B981',
      bg: '#E6F9F1',
      onPress: () => handleDownload('Android (.apk)', links.androidApkUrl),
    },
    {
      key: 'pwa',
      title: isEn ? 'Web App / iOS & iPadOS (PWA)' : 'Web App / iPhone & iPad (PWA)',
      subtitle: isEn ? 'Install directly from browser without App Store' : 'Pasang instan ke layar utama tanpa perlu toko aplikasi',
      badge: isEn ? 'Instant Install' : 'Pasang Instan',
      icon: 'cellphone-link',
      color: '#8B5CF6',
      bg: '#F3EEFF',
      onPress: handleInstallPwa,
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={[s.card, { backgroundColor: colors.surface }]}>
          {/* Header */}
          <View style={s.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <IconTile icon="download-circle-outline" size={24} tileSize={44} color="#2563EB" bg="#E8F0FE" />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={[TYPE.h3, { color: colors.text }]}>
                  {isEn ? 'Download & Install App' : 'Unduh & Pasang Aplikasi'}
                </Text>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                  {isEn
                    ? `Multi-Platform POS v${links.version} (.EXE, .DMG, .APK, PWA)`
                    : `Tersedia untuk PC Windows, Mac, Android & iOS (v${links.version})`}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={s.closeBtn}>
              <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
            {!editMode ? (
              <>
                {platforms.map((p) => (
                  <TouchableOpacity
                    key={p.key}
                    style={[s.platformRow, { borderColor: colors.borderSubtle, backgroundColor: colors.background }]}
                    activeOpacity={0.75}
                    onPress={p.onPress}
                  >
                    <View style={[s.platformIcon, { backgroundColor: p.bg }]}>
                      <MaterialCommunityIcons name={p.icon as any} size={26} color={p.color} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 14 }}>
                      <Text style={[TYPE.cardTitle, { color: colors.text }]}>{p.title}</Text>
                      <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>{p.subtitle}</Text>
                    </View>
                    <View style={[s.dlPill, { backgroundColor: colors.accent }]}>
                      <MaterialCommunityIcons name="download" size={14} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 11, fontFamily: FONTS.sansBold, marginLeft: 4 }}>
                        {p.badge}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}

                {/* Auto-Sync & Update Info Banner */}
                <View style={[s.infoBox, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                    <MaterialCommunityIcons name="cloud-sync-outline" size={18} color={colors.accent} />
                    <Text style={[TYPE.labelSemiBold, { color: colors.text, marginLeft: 6 }]}>
                      {isEn ? 'Cloud Sync & Updates' : 'Sinkronisasi Cloud & Pembaruan'}
                    </Text>
                  </View>
                  <Text style={[TYPE.label, { color: colors.textSecondary, lineHeight: 18 }]}>
                    {isEn
                      ? 'Connected devices share the same cloud database. The desktop installer includes its own web build. Install a new desktop release to update that build.'
                      : 'Perangkat yang terhubung memakai basis data cloud yang sama. Installer desktop membawa build web sendiri. Pasang rilis desktop terbaru untuk memperbarui build itu.'}
                  </Text>
                </View>

                {isOwner && (
                  <TouchableOpacity
                    style={[s.configBtn, { borderColor: colors.border }]}
                    onPress={() => setEditMode(true)}
                  >
                    <MaterialCommunityIcons name="cog-outline" size={16} color={colors.textSecondary} />
                    <Text style={[TYPE.labelSemiBold, { color: colors.textSecondary, marginLeft: 6 }]}>
                      {isEn ? 'Configure Custom Download URLs (.exe / .dmg / .apk)' : 'Atur Link File Installer (.exe / .dmg / .apk)'}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <View style={{ gap: 12 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary, marginBottom: 4 }]}>
                  Masukkan link unduhan file installer Anda (misal dari GitHub Releases, Google Drive, atau Hosting Anda):
                </Text>

                <View>
                  <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 4 }]}>VERSI APLIKASI</Text>
                  <RNTextInput
                    value={links.version}
                    onChangeText={(v) => setLinks({ ...links, version: v })}
                    style={[s.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                    placeholder="2.0.0"
                  />
                </View>

                <View>
                  <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 4 }]}>LINK WINDOWS (.EXE)</Text>
                  <RNTextInput
                    value={links.winExeUrl}
                    onChangeText={(v) => setLinks({ ...links, winExeUrl: v })}
                    style={[s.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                    placeholder="https://.../BarberEase-Setup.exe"
                    autoCapitalize="none"
                  />
                </View>

                <View>
                  <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 4 }]}>LINK MACOS (.DMG)</Text>
                  <RNTextInput
                    value={links.macDmgUrl}
                    onChangeText={(v) => setLinks({ ...links, macDmgUrl: v })}
                    style={[s.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                    placeholder="https://.../BarberEase.dmg"
                    autoCapitalize="none"
                  />
                </View>

                <View>
                  <Text style={[TYPE.overline, { color: colors.textLight, marginBottom: 4 }]}>LINK ANDROID (.APK)</Text>
                  <RNTextInput
                    value={links.androidApkUrl}
                    onChangeText={(v) => setLinks({ ...links, androidApkUrl: v })}
                    style={[s.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                    placeholder="https://.../BarberEase.apk"
                    autoCapitalize="none"
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    style={[s.actionBtn, { borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => setEditMode(false)}
                  >
                    <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.actionBtn, { backgroundColor: colors.accent, flex: 1.5 }]}
                    onPress={saveLinks}
                  >
                    <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Link</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    borderRadius: 24,
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  platformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
  },
  platformIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    marginLeft: 8,
  },
  infoBox: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 4,
  },
  configBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
