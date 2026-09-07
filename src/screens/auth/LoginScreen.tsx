import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { Text, TextInput, Button, Card, HelperText, useTheme } from 'react-native-paper';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';

export const LoginScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { login } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [emailError, setEmailError] = useState(false);
  const [passwordError, setPasswordError] = useState(false);

  const handleLogin = async () => {
    // Reset errors
    setEmailError(false);
    setPasswordError(false);
    setErrorMessage(null);

    // Validasi sederhana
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

    if (error) {
      setErrorMessage(error);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text variant="headlineLarge" style={styles.title}>
            BarberEase POS
          </Text>
          <Text variant="bodyLarge" style={styles.subtitle}>
            Kelola transaksi dan operasional barber Anda dengan mudah.
          </Text>
        </View>

        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleLarge" style={styles.cardTitle}>
              Masuk Akun
            </Text>

            {errorMessage && (
              <View style={[styles.errorContainer, { backgroundColor: theme.colors.errorContainer }]}>
                <Text style={{ color: theme.colors.onErrorContainer }}>{errorMessage}</Text>
              </View>
            )}

            <TextInput
              label="Email"
              value={email}
              onChangeText={setEmail}
              mode="outlined"
              keyboardType="email-address"
              autoCapitalize="none"
              error={emailError}
              style={styles.input}
              left={<TextInput.Icon icon="email" />}
            />
            {emailError && (
              <HelperText type="error" visible={emailError}>
                Format email tidak valid
              </HelperText>
            )}

            <TextInput
              label="Kata Sandi"
              value={password}
              onChangeText={setPassword}
              mode="outlined"
              secureTextEntry={!showPassword}
              error={passwordError}
              style={styles.input}
              left={<TextInput.Icon icon="lock" />}
              right={
                <TextInput.Icon
                  icon={showPassword ? 'eye-off' : 'eye'}
                  onPress={() => setShowPassword(!showPassword)}
                />
              }
            />
            {passwordError && (
              <HelperText type="error" visible={passwordError}>
                Kata sandi minimal 6 karakter
              </HelperText>
            )}

            <Button
              mode="contained"
              loading={loading}
              disabled={loading}
              onPress={handleLogin}
              style={styles.button}
              contentStyle={styles.buttonContent}
            >
              Masuk
            </Button>
          </Card.Content>
        </Card>

        <View style={styles.footer}>
          <Text variant="bodyMedium">Belum mendaftarkan Outlet Anda?</Text>
          <Button onPress={() => navigation.navigate('Register')} compact>
            Daftar Outlet Baru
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
    justifyContent: 'center',
    padding: 20,
  },
  header: {
    alignItems: 'center',
    marginBottom: 30,
  },
  title: {
    fontWeight: 'bold',
    color: COLORS.accent,
    marginBottom: 5,
  },
  subtitle: {
    textAlign: 'center',
    color: '#ccc',
    paddingHorizontal: 20,
  },
  card: {
    elevation: 4,
    borderRadius: 8,
  },
  cardTitle: {
    fontWeight: 'bold',
    marginBottom: 20,
    textAlign: 'center',
  },
  input: {
    marginBottom: 5,
  },
  button: {
    marginTop: 15,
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
  },
});
