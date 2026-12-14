import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  TextInput as RNTextInput,
  useWindowDimensions,
  Alert,
} from 'react-native';
import { Text, HelperText, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { FONTS, TYPE } from '../../constants/typography';
import { AppDownloadModal } from '../../components';

const FEATURES = [
  { icon: 'point-of-sale' as const, label: 'POS Kasir & Offline Sync', color: '#F97316' },
  { icon: 'calendar-month-outline' as const, label: 'Booking Online Mandiri', color: '#8B5CF6' },
  { icon: 'chart-bar' as const, label: 'Laporan & Target BEP', color: '#3B82F6' },
  { icon: 'qrcode-scan' as const, label: 'Absensi QR & GPS Selfie', color: '#10B981' },
];

export const LoginScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { login } = useAuth();
  const { colors, language, currency, setLocale } = useAppTheme();
  const isEn = language === 'en';
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState(false);
  const [passwordError, setPasswordError] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);

  const handleLogin = async () => {
    setEmailError(false);
    setPasswordError(false);
    setErrorMessage(null);

    let hasError = false;
    if (!email || !email.includes('@')) {
      setEmailError(true);
      hasError = true;
    }
    if (!password || password.length < 6) {
      setPasswordError(true);
      hasError = true;
    }
    if (hasError) return;

    setLoading(true);
    const { error } = await login(email.trim(), password);
    setLoading(false);
    if (error) setErrorMessage(error);
  };

  const handleForgotPassword = async () => {
    if (!email || !email.includes('@')) {
      setEmailError(true);
      setErrorMessage(isEn ? 'Enter your email first' : 'Masukkan email terlebih dahulu');
      return;
    }
    setResetLoading(true);
    setErrorMessage(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      if (error) throw error;
      setResetSent(true);
      Alert.alert(
        isEn ? 'Email Sent' : 'Email Terkirim',
        isEn
          ? `Password reset link sent to ${email.trim()}.`
          : `Link reset password telah dikirim ke ${email.trim()}. Cek inbox atau folder spam.`
      );
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal mengirim email reset');
    } finally {
      setResetLoading(false);
    }
  };

  const toggleLanguageQuick = () => {
    const nextLang = language === 'id' ? 'en' : 'id';
    const nextCurr = nextLang === 'en' && currency.code === 'IDR' ? 'USD' : nextLang === 'id' && currency.code === 'USD' ? 'IDR' : currency.code;
    setLocale(nextCurr, nextLang);
  };

  const formContent = (
    <>
      {/* Top Bar: Language Toggle + Download App */}
      <View style={styles.topUtilityBar}>
        <TouchableOpacity
          style={[styles.utilityPill, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
          onPress={toggleLanguageQuick}
        >
          <Text style={{ fontSize: 13 }}>{language === 'en' ? '🇺🇸 EN' : '🇮🇩 ID'} · {currency.symbol}</Text>
          <MaterialCommunityIcons name="translate" size={15} color={colors.accent} style={{ marginLeft: 4 }} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.utilityPill, { backgroundColor: colors.accentLight, borderColor: colors.accent }]}
          onPress={() => setDownloadModalOpen(true)}
        >
          <MaterialCommunityIcons name="download-circle-outline" size={16} color={colors.accent} />
          <Text style={[TYPE.labelSemiBold, { color: colors.accent, marginLeft: 5, fontSize: 12 }]}>
            {isEn ? 'Download .EXE / .DMG / .APK' : 'Unduh .EXE / .DMG / .APK'}
          </Text>
        </TouchableOpacity>
      </View>

      {!isTablet && (
        <View style={styles.header}>
          <View style={[styles.mobileLogo, { backgroundColor: colors.accent }]}>
            <MaterialCommunityIcons name="content-cut" size={26} color="#FFFFFF" />
          </View>
          <Text style={[TYPE.h1, { color: colors.text }]}>BarberEase POS</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center', marginTop: 6 }]}>
            {isEn
              ? 'Complete Barbershop & Salon POS System — Ready for Local & Global Outlets.'
              : 'Sistem Kasir, Absensi QR, & Manajemen Barbershop Modern.'}
          </Text>
        </View>
      )}

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: isTablet ? 'transparent' : colors.borderSubtle,
            borderWidth: isTablet ? 0 : 1,
          },
        ]}
      >
        <Text style={[TYPE.h3, { color: colors.text, textAlign: isTablet ? 'left' : 'center', marginBottom: 14 }]}>
          {isEn ? 'Sign In to Outlet' : 'Masuk ke Outlet'}
        </Text>

        {errorMessage && (
          <View style={[styles.errorBox, { backgroundColor: colors.errorLight }]}>
            <Text style={[TYPE.bodyMuted, { color: colors.error }]}>{errorMessage}</Text>
          </View>
        )}

        <>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>EMAIL</Text>
            <View
              style={[
                styles.inputWrap,
                { borderColor: emailError ? colors.error : colors.border, backgroundColor: colors.background },
              ]}
            >
              <MaterialCommunityIcons name="email-outline" size={20} color="#2563EB" style={{ marginRight: 10 }} />
              <RNTextInput
                value={email}
                onChangeText={setEmail}
                placeholder="email@outlet.com"
                placeholderTextColor={colors.textLight}
                keyboardType="email-address"
                autoCapitalize="none"
                style={[styles.input, { color: colors.text, fontFamily: FONTS.sansMedium }]}
              />
            </View>
            {emailError && (
              <HelperText type="error" visible>
                {isEn ? 'Invalid email format' : 'Format email tidak valid'}
              </HelperText>
            )}

            <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, marginTop: 16, fontSize: 12 }]}>
              {isEn ? 'PASSWORD' : 'KATA SANDI'}
            </Text>
            <View
              style={[
                styles.inputWrap,
                { borderColor: passwordError ? colors.error : colors.border, backgroundColor: colors.background },
              ]}
            >
              <MaterialCommunityIcons name="lock-outline" size={20} color="#F97316" style={{ marginRight: 10 }} />
              <RNTextInput
                value={password}
                onChangeText={setPassword}
                placeholder={isEn ? 'Minimum 6 characters' : 'Minimal 6 karakter'}
                placeholderTextColor={colors.textLight}
                secureTextEntry={!showPassword}
                style={[styles.input, { color: colors.text, fontFamily: FONTS.sansMedium }]}
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
                <MaterialCommunityIcons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
            {passwordError && (
              <HelperText type="error" visible>
                {isEn ? 'Password must be at least 6 characters' : 'Kata sandi minimal 6 karakter'}
              </HelperText>
            )}

            <TouchableOpacity onPress={handleForgotPassword} disabled={resetLoading} style={styles.forgotWrap}>
              <Text style={[TYPE.label, { color: colors.accent }]}>
                {resetLoading
                  ? isEn ? 'Sending...' : 'Mengirim...'
                  : resetSent
                    ? isEn ? 'Resend reset link' : 'Kirim ulang link reset'
                    : isEn ? 'Forgot password?' : 'Lupa kata sandi?'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.loginBtn, { backgroundColor: colors.accent, opacity: loading ? 0.7 : 1 }]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.title, { color: '#FFFFFF' }]}>{isEn ? 'Sign In' : 'Masuk'}</Text>
              )}
            </TouchableOpacity>
        </>

        {/* Self-Service Customer Booking Shortcut (Like booking.bhcapps.net) */}
        <TouchableOpacity
          style={[styles.kioskBookingBtn, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}
          onPress={() => navigation.navigate('CustomerBooking')}
          activeOpacity={0.75}
        >
          <View style={[styles.kioskIcon, { backgroundColor: '#F3EEFF' }]}>
            <MaterialCommunityIcons name="calendar-check-outline" size={20} color="#8B5CF6" />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={[TYPE.labelSemiBold, { color: colors.text }]}>
              {isEn ? 'Customer Self-Booking / Queue Kiosk' : 'Halaman Booking Pelanggan Mandiri'}
            </Text>
            <Text style={[TYPE.label, { color: colors.textSecondary, fontSize: 11 }]}>
              {isEn ? 'Book appointment & queue without login' : 'Pelanggan pilih layanan, jadwal & kapster sendiri'}
            </Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
        </TouchableOpacity>
      </View>

      <View style={[styles.footer, isTablet && { justifyContent: 'space-evenly', paddingLeft: 0 }]}>
        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary }]}>
          {isEn ? "Don't have an Outlet account?" : 'Belum mendaftarkan Outlet?'}
        </Text>
        <TouchableOpacity onPress={() => navigation.navigate('Register')}>
          <Text style={[TYPE.body, { color: colors.accent, marginLeft: 6 }]}>
            {isEn ? 'Register Outlet' : 'Daftar Outlet'}
          </Text>
        </TouchableOpacity>
      </View>

      <AppDownloadModal visible={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} isOwner />
    </>
  );

  if (isTablet) {
    return (
      <View style={[styles.tabletRoot, { backgroundColor: colors.background }]}>
        {/* Left branding panel */}
        <View style={[styles.brandPanel, { backgroundColor: '#18181B' }]}>
          <View style={styles.brandContent}>
            <View style={[styles.brandLogo, { backgroundColor: colors.accent }]}>
              <MaterialCommunityIcons name="content-cut" size={32} color="#FFFFFF" />
            </View>
            <Text style={[styles.brandTitle, { fontFamily: FONTS.sansExtraBold }]}>BarberEase</Text>
            <Text style={[styles.brandSub, { fontFamily: FONTS.sansMedium }]}>
              {isEn ? 'Global Barbershop & Salon POS Ecosystem' : 'Ekosistem Kasir Barbershop & Salon Modern'}
            </Text>
            <View style={styles.brandDivider} />
            <Text style={[styles.brandTagline, { fontFamily: FONTS.sansMedium }]}>
              {isEn
                ? 'Manage cashier POS, online customer booking, QR staff attendance, automatic commissions, and multi-branch profit reports in one app.'
                : 'Kelola kasir offline-ready, booking online pelanggan, absensi QR & selfie GPS, komisi otomatis, hingga laporan BEP multi-cabang.'}
            </Text>
            <View style={styles.featureGrid}>
              {FEATURES.map((f) => (
                <View key={f.icon} style={styles.featureItem}>
                  <View style={[styles.featureDot, { backgroundColor: f.color }]}>
                    <MaterialCommunityIcons name={f.icon} size={18} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.featureLabel, { fontFamily: FONTS.sansSemiBold }]}>{f.label}</Text>
                </View>
              ))}
            </View>
          </View>
          <Text style={[styles.brandFooter, { fontFamily: FONTS.mono }]}>
            v1.0.1 — Windows (.EXE) · macOS (.DMG) · Android (.APK) · Web PWA
          </Text>
        </View>

        {/* Right form panel */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.formPanel}>
          <ScrollView contentContainerStyle={styles.tabletFormScroll} keyboardShouldPersistTaps="handled">
            {formContent}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        {formContent}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContainer: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  topUtilityBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
    gap: 8,
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  mobileLogo: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  header: { alignItems: 'center', marginBottom: 22 },
  card: {
    borderRadius: 22,
    padding: 22,
  },
  errorBox: { padding: 12, borderRadius: 12, marginBottom: 16 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  input: { flex: 1, fontSize: 15 },
  forgotWrap: {
    alignSelf: 'flex-end',
    marginTop: 12,
  },
  loginBtn: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  kioskBookingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 16,
  },
  kioskIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
  },

  // Tablet split layout
  tabletRoot: { flex: 1, flexDirection: 'row' },
  brandPanel: {
    width: '42%',
    justifyContent: 'space-between',
    padding: 40,
  },
  brandContent: { flex: 1, justifyContent: 'center' },
  brandLogo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  brandTitle: {
    fontSize: 34,
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  brandSub: {
    fontSize: 16,
    color: '#CCCCCC',
    marginTop: 2,
  },
  brandDivider: {
    width: 40,
    height: 3,
    backgroundColor: '#C59B27',
    borderRadius: 2,
    marginVertical: 24,
  },
  brandTagline: {
    fontSize: 14,
    color: '#D4D4D4',
    lineHeight: 22,
    maxWidth: 340,
  },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 32,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  featureDot: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  featureLabel: {
    fontSize: 13,
    color: '#F0F0F0',
  },
  brandFooter: {
    fontSize: 11,
    color: '#888888',
    marginTop: 20,
  },

  formPanel: { flex: 1, justifyContent: 'center' },
  tabletFormScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 48,
    paddingVertical: 40,
    maxWidth: 520,
    alignSelf: 'center',
    width: '100%',
  },
});
