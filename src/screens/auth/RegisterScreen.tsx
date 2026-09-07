import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import { Text, TextInput, Button, Card, HelperText, useTheme } from 'react-native-paper';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';

export const RegisterScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { registerOwner } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  // Outlet States
  const [outletName, setOutletName] = useState('');
  const [outletPhone, setOutletPhone] = useState('');
  const [outletAddress, setOutletAddress] = useState('');

  // Owner States
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPw, setOwnerPw] = useState('');

  // UI States
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Error Flags
  const [errors, setErrors] = useState({
    outletName: false,
    ownerName: false,
    ownerEmail: false,
    ownerPhone: false,
    ownerPw: false,
  });

  const handleRegister = async () => {
    // Reset errors & error message
    setErrors({
      outletName: false,
      ownerName: false,
      ownerEmail: false,
      ownerPhone: false,
      ownerPw: false,
    });
    setErrorMessage(null);

    // Validasi input
    let newErrors = {
      outletName: !outletName.trim(),
      ownerName: !ownerName.trim(),
      ownerEmail: !ownerEmail.trim() || !ownerEmail.includes('@'),
      ownerPhone: !ownerPhone.trim(),
      ownerPw: ownerPw.length < 6,
    };

    setErrors(newErrors);

    const hasError = Object.values(newErrors).some(err => err);
    if (hasError) return;

    setLoading(true);
    const { error } = await registerOwner(
      outletName.trim(),
      outletPhone.trim(),
      outletAddress.trim(),
      ownerName.trim(),
      ownerPhone.trim(),
      ownerEmail.trim().toLowerCase(),
      ownerPw
    );
    setLoading(false);

    if (error) {
      setErrorMessage(error);
    } else {
      Alert.alert(
        'Pendaftaran Berhasil',
        'Akun dan Outlet Anda telah sukses dibuat. Silakan masuk (login). Jika Anda mengaktifkan verifikasi email di Supabase, silakan konfirmasi email Anda terlebih dahulu.',
        [{ text: 'OK', onPress: () => navigation.navigate('Login') }]
      );
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text variant="headlineMedium" style={styles.title}>
            Daftar Akun & Outlet
          </Text>
          <Text variant="bodyMedium" style={styles.subtitle}>
            Lengkapi data di bawah ini untuk mendirikan outlet baru Anda.
          </Text>
        </View>

        <Card style={styles.card}>
          <Card.Content>
            {errorMessage && (
              <View style={[styles.errorContainer, { backgroundColor: theme.colors.errorContainer }]}>
                <Text style={{ color: theme.colors.onErrorContainer }}>{errorMessage}</Text>
              </View>
            )}

            {/* SEKSI 1: DATA OUTLET */}
            <Text variant="titleMedium" style={styles.sectionTitle}>
              1. Informasi Outlet
            </Text>

            <TextInput
              label="Nama Outlet *"
              value={outletName}
              onChangeText={setOutletName}
              mode="outlined"
              error={errors.outletName}
              style={styles.input}
              left={<TextInput.Icon icon="storefront" />}
            />
            {errors.outletName && (
              <HelperText type="error" visible={errors.outletName}>
                Nama outlet wajib diisi
              </HelperText>
            )}

            <TextInput
              label="Nomor HP Outlet"
              value={outletPhone}
              onChangeText={setOutletPhone}
              mode="outlined"
              keyboardType="phone-pad"
              style={styles.input}
              left={<TextInput.Icon icon="phone" />}
            />

            <TextInput
              label="Alamat Lengkap Outlet"
              value={outletAddress}
              onChangeText={setOutletAddress}
              mode="outlined"
              multiline
              numberOfLines={2}
              style={styles.input}
              left={<TextInput.Icon icon="map-marker" />}
            />

            {/* SEKSI 2: DATA PEMILIK */}
            <Text variant="titleMedium" style={[styles.sectionTitle, { marginTop: 20 }]}>
              2. Data Pemilik (Owner)
            </Text>

            <TextInput
              label="Nama Pemilik *"
              value={ownerName}
              onChangeText={setOwnerName}
              mode="outlined"
              error={errors.ownerName}
              style={styles.input}
              left={<TextInput.Icon icon="account" />}
            />
            {errors.ownerName && (
              <HelperText type="error" visible={errors.ownerName}>
                Nama pemilik wajib diisi
              </HelperText>
            )}

            <TextInput
              label="Nomor HP Pemilik *"
              value={ownerPhone}
              onChangeText={setOwnerPhone}
              mode="outlined"
              keyboardType="phone-pad"
              error={errors.ownerPhone}
              style={styles.input}
              left={<TextInput.Icon icon="cellphone" />}
            />
            {errors.ownerPhone && (
              <HelperText type="error" visible={errors.ownerPhone}>
                Nomor HP wajib diisi
              </HelperText>
            )}

            <TextInput
              label="Email Pemilik *"
              value={ownerEmail}
              onChangeText={setOwnerEmail}
              mode="outlined"
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.ownerEmail}
              style={styles.input}
              left={<TextInput.Icon icon="email" />}
            />
            {errors.ownerEmail && (
              <HelperText type="error" visible={errors.ownerEmail}>
                Format email tidak valid
              </HelperText>
            )}

            <TextInput
              label="Kata Sandi *"
              value={ownerPw}
              onChangeText={setOwnerPw}
              mode="outlined"
              secureTextEntry={!showPassword}
              error={errors.ownerPw}
              style={styles.input}
              left={<TextInput.Icon icon="lock" />}
              right={
                <TextInput.Icon
                  icon={showPassword ? 'eye-off' : 'eye'}
                  onPress={() => setShowPassword(!showPassword)}
                />
              }
            />
            {errors.ownerPw && (
              <HelperText type="error" visible={errors.ownerPw}>
                Kata sandi minimal 6 karakter
              </HelperText>
            )}

            <Button
              mode="contained"
              loading={loading}
              disabled={loading}
              onPress={handleRegister}
              style={styles.button}
              contentStyle={styles.buttonContent}
            >
              Daftar & Buat Toko
            </Button>
          </Card.Content>
        </Card>

        <View style={styles.footer}>
          <Text variant="bodyMedium">Sudah memiliki akun?</Text>
          <Button onPress={() => navigation.navigate('Login')} compact>
            Masuk Sekarang
          </Button>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.primary,
  },
  scrollContainer: {
    flexGrow: 1,
    padding: 20,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 20,
  },
  title: {
    fontWeight: 'bold',
    color: COLORS.accent,
    marginBottom: 5,
  },
  subtitle: {
    textAlign: 'center',
    color: '#666',
  },
  card: {
    elevation: 4,
    borderRadius: 8,
    paddingBottom: 10,
  },
  sectionTitle: {
    fontWeight: 'bold',
    color: COLORS.accent,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
    paddingBottom: 5,
  },
  input: {
    marginBottom: 5,
  },
  button: {
    marginTop: 25,
    borderRadius: 8,
  },
  buttonContent: {
    paddingVertical: 6,
  },
  errorContainer: {
    padding: 10,
    borderRadius: 4,
    marginBottom: 15,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 25,
    marginBottom: 20,
  },
});
