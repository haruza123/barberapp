import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, TextInput } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { FONTS, TYPE } from '../../constants/typography';
import { Profile } from '../../types';
import { staffSessionService, StaffSessionResult } from '../../services/staffSessionService';

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return (parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
};

const MESSAGES: Partial<Record<StaffSessionResult, string>> = {
  wrong: 'PIN salah. Coba lagi.',
  locked: 'Terlalu banyak percobaan. Tunggu 5 menit, lalu coba lagi.',
  no_pin: 'Kasir ini belum punya PIN. Minta owner mengaturnya di Kelola Karyawan.',
  forbidden: 'Kasir ini tidak terdaftar di outlet perangkat ini.',
  offline: 'Tidak ada koneksi, PIN tidak bisa diperiksa.',
  unavailable: 'Fitur ganti kasir belum aktif di server.',
};

/**
 * Perangkat kasir bersama: pilih nama kasir lalu masukkan PIN. Muncul setelah perangkat masuk
 * dengan akun kasir, bila outlet punya kasir lain yang ber-PIN.
 */
export const StaffGateScreen: React.FC = () => {
  const { user, outlet, selectCashier, logout } = useAuth();
  const { colors } = useAppTheme();

  const [cashiers, setCashiers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Profile | null>(null);
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<StaffSessionResult | null>(null);
  const pinRef = useRef<TextInput>(null);

  const load = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    setCashiers(await staffSessionService.listCashiers(user.outlet_id));
    setLoading(false);
  }, [user?.outlet_id]);

  useEffect(() => {
    void load();
  }, [load]);

  const choose = (cashier: Profile) => {
    setSelected(cashier);
    setPin('');
    setResult(null);
    setTimeout(() => pinRef.current?.focus(), 50);
  };

  const submit = async (value: string) => {
    if (!selected || checking) return;
    setChecking(true);
    const outcome = await staffSessionService.start(selected.id, value);
    setChecking(false);
    if (outcome === 'ok') {
      selectCashier(selected);
      return;
    }
    setResult(outcome);
    setPin('');
  };

  const onPinChange = (value: string) => {
    const digits = value.replace(/[^0-9]/g, '').slice(0, 6);
    setPin(digits);
    if (result) setResult(null);
    if (digits.length === 6) void submit(digits);
  };

  // Server tidak bisa memeriksa PIN: kasir tetap bisa berjualan atas nama akun perangkat.
  const canContinueAsDevice = result === 'offline' || result === 'unavailable';

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <Text style={[TYPE.overline, { color: colors.textSecondary }]}>{outlet?.name || 'Outlet'}</Text>
          <Text style={[TYPE.h2, { color: colors.text, marginTop: 4 }]}>Siapa yang jaga kasir?</Text>
          <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 6 }]}>
            Pilih nama Anda, lalu masukkan PIN 6 angka.
          </Text>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            {loading ? (
              <View style={styles.centerRow}>
                <ActivityIndicator size="small" color={colors.accent} />
              </View>
            ) : cashiers.length === 0 ? (
              <View style={styles.centerRow}>
                <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center' }]}>
                  Daftar kasir tidak bisa dimuat.
                </Text>
                <TouchableOpacity onPress={load} style={{ marginTop: 10 }} accessibilityRole="button">
                  <Text style={[TYPE.labelSemiBold, { color: colors.accentDark }]}>Muat ulang</Text>
                </TouchableOpacity>
              </View>
            ) : (
              cashiers.map((cashier, index) => {
                const active = selected?.id === cashier.id;
                return (
                  <TouchableOpacity
                    key={cashier.id}
                    onPress={() => choose(cashier)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.row,
                      index > 0 && { borderTopWidth: 1, borderTopColor: colors.borderSubtle },
                      active && { backgroundColor: colors.accentLight },
                    ]}
                  >
                    <View style={[styles.avatar, { backgroundColor: active ? colors.accent : colors.fill }]}>
                      <Text
                        style={{
                          fontFamily: FONTS.sansBold,
                          fontSize: 14,
                          color: active ? colors.accentOnAccent : colors.text,
                        }}
                      >
                        {initialsOf(cashier.name)}
                      </Text>
                    </View>
                    <Text style={[TYPE.cardTitle, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                      {cashier.name}
                    </Text>
                    <MaterialCommunityIcons
                      name={active ? 'check-circle' : 'chevron-right'}
                      size={20}
                      color={active ? colors.accent : colors.textLight}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </View>

          {selected && (
            <View style={{ marginTop: 20 }}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>
                PIN {selected.name.toUpperCase()}
              </Text>
              <View
                style={[
                  styles.pinWrap,
                  {
                    backgroundColor: colors.surface,
                    borderColor: result && !canContinueAsDevice ? colors.error : colors.border,
                  },
                ]}
              >
                <TextInput
                  ref={pinRef}
                  value={pin}
                  onChangeText={onPinChange}
                  editable={!checking}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={6}
                  placeholder="••••••"
                  placeholderTextColor={colors.textLight}
                  accessibilityLabel={`PIN ${selected.name}`}
                  style={[styles.pinInput, { color: colors.text, fontFamily: FONTS.monoSemiBold }]}
                />
                {checking && <ActivityIndicator size="small" color={colors.accent} />}
              </View>
              {result && MESSAGES[result] && (
                <Text style={[TYPE.label, { color: colors.error, marginTop: 8 }]}>{MESSAGES[result]}</Text>
              )}
            </View>
          )}

          {canContinueAsDevice && user && (
            <TouchableOpacity
              onPress={() => selectCashier(user)}
              accessibilityRole="button"
              style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Lanjut sebagai {user.name}</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity onPress={logout} accessibilityRole="button" style={styles.logout}>
            <MaterialCommunityIcons name="logout" size={16} color={colors.textSecondary} />
            <Text style={[TYPE.label, { color: colors.textSecondary, marginLeft: 6 }]}>
              Keluar dari perangkat ini
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  column: { width: '100%', maxWidth: 420, alignSelf: 'center' },
  card: { marginTop: 20, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  centerRow: { padding: 24, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  avatar: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pinWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pinInput: { flex: 1, fontSize: 22, letterSpacing: 10 },
  secondaryBtn: { marginTop: 16, borderWidth: 1, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 28, paddingVertical: 8 },
});
