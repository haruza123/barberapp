import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, Alert, TouchableOpacity, TextInput, useWindowDimensions } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';

const STEPS = [
  { icon: 'storefront-outline' as const, num: '1', title: 'Daftarkan outlet', desc: 'Isi nama, alamat, dan kontak barbershop Anda' },
  { icon: 'content-cut' as const, num: '2', title: 'Tambah layanan', desc: 'Setup daftar layanan potong, styling, dan produk' },
  { icon: 'account-group-outline' as const, num: '3', title: 'Undang tim', desc: 'Tambah kasir dan barber ke outlet Anda' },
];

export const RegisterScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { registerOwner } = useAuth();
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const [outletName, setOutletName] = useState('');
  const [outletPhone, setOutletPhone] = useState('');
  const [outletAddress, setOutletAddress] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPw, setOwnerPw] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState({ outletName: false, ownerName: false, ownerEmail: false, ownerPhone: false, ownerPw: false });

  const handleRegister = async () => {
    setErrorMessage(null);
    const newErrors = {
      outletName: !outletName.trim(),
      ownerName: !ownerName.trim(),
      ownerEmail: !ownerEmail.trim() || !ownerEmail.includes('@'),
      ownerPhone: !ownerPhone.trim(),
      ownerPw: ownerPw.length < 6,
    };
    setErrors(newErrors);
    if (Object.values(newErrors).some((e) => e)) return;

    setLoading(true);
    const { error } = await registerOwner(outletName.trim(), outletPhone.trim(), outletAddress.trim(), ownerName.trim(), ownerPhone.trim(), ownerEmail.trim().toLowerCase(), ownerPw);
    setLoading(false);

    if (error) {
      setErrorMessage(error);
    }
    // Jika berhasil, AuthContext sudah auto-login via onAuthStateChange
    // dan navigasi akan otomatis ke dashboard
  };

  const renderField = (icon: string, label: string, value: string, onChangeText: (t: string) => void, hasError: boolean, errorMsg: string, opts?: { keyboard?: 'email-address' | 'phone-pad'; secure?: boolean; multiline?: boolean }) => (
    <View style={{ marginBottom: 14 }}>
      <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>{label}</Text>
      <View style={[s.inputRow, { borderColor: hasError ? colors.error : colors.borderSubtle, backgroundColor: colors.surface }]}>
        <MaterialCommunityIcons name={icon as any} size={18} color={colors.textLight} style={{ marginRight: 10 }} />
        <TextInput
          style={[s.input, { color: colors.text, fontFamily: FONTS.sans }]}
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={colors.textLight}
          keyboardType={opts?.keyboard || 'default'}
          secureTextEntry={opts?.secure && !showPassword}
          autoCapitalize={opts?.keyboard === 'email-address' ? 'none' : 'sentences'}
          multiline={opts?.multiline}
          numberOfLines={opts?.multiline ? 2 : 1}
        />
        {opts?.secure && (
          <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
            <MaterialCommunityIcons name={showPassword ? 'eye-off' : 'eye'} size={20} color={colors.textLight} />
          </TouchableOpacity>
        )}
      </View>
      {hasError && <Text style={[TYPE.label, { color: colors.error, marginTop: 4 }]}>{errorMsg}</Text>}
    </View>
  );

  const formContent = (
    <>
      {!isTablet && (
        <View style={s.header}>
          <Text style={[TYPE.h1, { color: colors.text }]}>Daftar Akun</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 4 }]}>Lengkapi data untuk mendirikan outlet baru.</Text>
        </View>
      )}

      <View style={[s.card, { backgroundColor: colors.surface, borderColor: isTablet ? 'transparent' : colors.borderSubtle, borderWidth: isTablet ? 0 : 1 }]}>
        {errorMessage && (
          <View style={[s.errorBox, { backgroundColor: colors.errorLight }]}>
            <Text style={[TYPE.body, { color: colors.error }]}>{errorMessage}</Text>
          </View>
        )}

        {isTablet ? (
          <View style={s.tabletFormGrid}>
            {/* Left column: Outlet */}
            <View style={s.tabletFormCol}>
              <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 14 }]}>Informasi Outlet</Text>
              {renderField('storefront-outline', 'NAMA OUTLET', outletName, setOutletName, errors.outletName, 'Nama outlet wajib diisi')}
              {renderField('phone-outline', 'NO. HP OUTLET', outletPhone, setOutletPhone, false, '', { keyboard: 'phone-pad' })}
              {renderField('map-marker-outline', 'ALAMAT', outletAddress, setOutletAddress, false, '', { multiline: true })}
            </View>
            {/* Right column: Owner */}
            <View style={s.tabletFormCol}>
              <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 14 }]}>Data Pemilik</Text>
              {renderField('account-outline', 'NAMA PEMILIK', ownerName, setOwnerName, errors.ownerName, 'Nama pemilik wajib diisi')}
              {renderField('cellphone', 'NO. HP PEMILIK', ownerPhone, setOwnerPhone, errors.ownerPhone, 'Nomor HP wajib diisi', { keyboard: 'phone-pad' })}
              {renderField('email-outline', 'EMAIL', ownerEmail, setOwnerEmail, errors.ownerEmail, 'Format email tidak valid', { keyboard: 'email-address' })}
              {renderField('lock-outline', 'KATA SANDI', ownerPw, setOwnerPw, errors.ownerPw, 'Minimal 6 karakter', { secure: true })}
            </View>
          </View>
        ) : (
          <>
            <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 14 }]}>Informasi Outlet</Text>
            {renderField('storefront-outline', 'NAMA OUTLET', outletName, setOutletName, errors.outletName, 'Nama outlet wajib diisi')}
            {renderField('phone-outline', 'NO. HP OUTLET', outletPhone, setOutletPhone, false, '', { keyboard: 'phone-pad' })}
            {renderField('map-marker-outline', 'ALAMAT', outletAddress, setOutletAddress, false, '', { multiline: true })}

            <View style={[s.divider, { borderTopColor: colors.divider }]} />

            <Text style={[TYPE.cardTitle, { color: colors.text, marginBottom: 14 }]}>Data Pemilik</Text>
            {renderField('account-outline', 'NAMA PEMILIK', ownerName, setOwnerName, errors.ownerName, 'Nama pemilik wajib diisi')}
            {renderField('cellphone', 'NO. HP PEMILIK', ownerPhone, setOwnerPhone, errors.ownerPhone, 'Nomor HP wajib diisi', { keyboard: 'phone-pad' })}
            {renderField('email-outline', 'EMAIL', ownerEmail, setOwnerEmail, errors.ownerEmail, 'Format email tidak valid', { keyboard: 'email-address' })}
            {renderField('lock-outline', 'KATA SANDI', ownerPw, setOwnerPw, errors.ownerPw, 'Minimal 6 karakter', { secure: true })}
          </>
        )}

        <TouchableOpacity
          style={[s.submitBtn, { backgroundColor: colors.accent, opacity: loading ? 0.7 : 1 }]}
          onPress={handleRegister}
          disabled={loading}
        >
          {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Daftar & Buat Outlet</Text>}
        </TouchableOpacity>
      </View>

      <View style={[s.footer, isTablet && { justifyContent: 'flex-start' }]}>
        <Text style={[TYPE.body, { color: colors.textSecondary }]}>Sudah punya akun?</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Login')}>
          <Text style={[TYPE.body, { color: colors.accent, marginLeft: 6 }]}>Masuk</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  if (isTablet) {
    return (
      <View style={[s.tabletRoot, { backgroundColor: colors.background }]}>
        {/* Left branding panel */}
        <View style={[s.brandPanel, { backgroundColor: '#18181B' }]}>
          <View style={s.brandContent}>
            <View style={[s.brandLogo, { backgroundColor: colors.accent }]}>
              <MaterialCommunityIcons name="content-cut" size={28} color="#FFFFFF" />
            </View>
            <Text style={[s.brandTitle, { fontFamily: FONTS.sansExtraBold }]}>Mulai Gratis</Text>
            <Text style={[s.brandSub, { fontFamily: FONTS.sansMedium }]}>
              Buat outlet pertama Anda dalam hitungan menit.
            </Text>

            <View style={s.stepsContainer}>
              {STEPS.map((step, i) => (
                <View key={step.num} style={s.stepRow}>
                  <View style={s.stepLeft}>
                    <View style={[s.stepCircle, { backgroundColor: i === 0 ? 'rgba(197,155,39,0.2)' : 'rgba(255,255,255,0.08)' }]}>
                      <MaterialCommunityIcons name={step.icon} size={20} color={i === 0 ? '#C59B27' : '#AAAAAA'} />
                    </View>
                    {i < STEPS.length - 1 && <View style={s.stepLine} />}
                  </View>
                  <View style={s.stepText}>
                    <Text style={[s.stepTitle, { fontFamily: FONTS.sansSemiBold, color: i === 0 ? '#FFFFFF' : '#BBBBBB' }]}>{step.title}</Text>
                    <Text style={[s.stepDesc, { fontFamily: FONTS.sans }]}>{step.desc}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          <TouchableOpacity style={s.backToLogin} onPress={() => navigation.navigate('Login')}>
            <MaterialCommunityIcons name="arrow-left" size={18} color="#999999" />
            <Text style={[s.backToLoginText, { fontFamily: FONTS.sansMedium }]}>Kembali ke halaman masuk</Text>
          </TouchableOpacity>
        </View>

        {/* Right form panel */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.formPanel}>
          <ScrollView contentContainerStyle={s.tabletFormScroll} keyboardShouldPersistTaps="handled">
            <Text style={[TYPE.h2, { color: colors.text, marginBottom: 6 }]}>Daftar Akun</Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 28 }]}>Lengkapi data outlet dan pemilik.</Text>
            {formContent}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[s.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        {formContent}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const s = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, padding: 20, paddingBottom: 60, justifyContent: 'flex-start' },
  header: { alignItems: 'center', marginBottom: 24, marginTop: 10 },
  card: { borderRadius: 20, padding: 20 },
  errorBox: { padding: 12, borderRadius: 12, marginBottom: 16 },
  divider: { borderTopWidth: 1, marginVertical: 18 },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  input: { flex: 1, fontSize: 14, padding: 0 },
  submitBtn: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 20 },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 24, marginBottom: 20 },

  // Tablet grid for form fields
  tabletFormGrid: { flexDirection: 'row', gap: 24 },
  tabletFormCol: { flex: 1 },

  // Tablet split layout
  tabletRoot: { flex: 1, flexDirection: 'row' },
  brandPanel: {
    width: '38%',
    justifyContent: 'space-between',
    padding: 40,
  },
  brandContent: { flex: 1, justifyContent: 'center' },
  brandLogo: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  brandTitle: {
    fontSize: 28,
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  brandSub: {
    fontSize: 14,
    color: '#AAAAAA',
    lineHeight: 22,
    marginTop: 6,
    maxWidth: 280,
  },

  // Steps
  stepsContainer: { marginTop: 36 },
  stepRow: {
    flexDirection: 'row',
    marginBottom: 0,
  },
  stepLeft: {
    alignItems: 'center',
    marginRight: 16,
    width: 40,
  },
  stepCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLine: {
    width: 2,
    height: 24,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginVertical: 4,
  },
  stepText: {
    flex: 1,
    paddingTop: 4,
    paddingBottom: 20,
  },
  stepTitle: {
    fontSize: 14,
    color: '#FFFFFF',
    marginBottom: 2,
  },
  stepDesc: {
    fontSize: 12,
    color: '#888888',
    lineHeight: 17,
  },

  backToLogin: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
  },
  backToLoginText: {
    fontSize: 13,
    color: '#999999',
    marginLeft: 8,
  },

  formPanel: { flex: 1 },
  tabletFormScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 48,
    paddingVertical: 40,
  },
});
