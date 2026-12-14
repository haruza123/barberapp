import React, { useEffect, useState, useCallback } from 'react';
import { View, TouchableOpacity, FlatList, Alert } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';
import { SkeletonRows } from '../../components';

interface AuditEntry {
  id: string;
  user_name: string | null;
  action: string;
  target_type: string;
  details: string | null;
  old_value?: Record<string, unknown> | null;
  new_value?: Record<string, unknown> | null;
  created_at: string;
}

const showValue = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '(kosong)';
  const text = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return text.length > 40 ? `${text.slice(0, 40)}...` : text;
};

/** Baris "kolom: lama -> baru" untuk perubahan; hanya ada pada catatan sesudah migrasi audit. */
const changeLines = (entry: AuditEntry): string[] => {
  if (!entry.old_value || !entry.new_value) return [];
  return Object.keys(entry.old_value).slice(0, 5).map(
    (key) => `${key}: ${showValue(entry.old_value?.[key])} -> ${showValue(entry.new_value?.[key])}`,
  );
};

const ACTION_ICONS: Record<string, string> = {
  void_transaction: 'cancel',
  delete_employee: 'account-remove',
  update_price: 'currency-usd',
  reset_password: 'lock-reset',
  create_employee: 'account-plus',
  delete_product: 'package-variant-remove',
  update_product: 'package-variant',
  closing_shift: 'cash-register',
};

const ACTION_LABELS: Record<string, string> = {
  void_transaction: 'Void Transaksi',
  delete_employee: 'Hapus Karyawan',
  update_price: 'Ubah Harga',
  reset_password: 'Reset Password',
  create_employee: 'Tambah Karyawan',
  delete_product: 'Hapus Produk',
  update_product: 'Ubah Produk',
  closing_shift: 'Tutup Kasir (Closing)',
};

export const AuditLogScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user && user.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Halaman Audit Log hanya dapat diakses oleh Owner.');
      navigation.goBack();
    }
  }, [user, navigation]);

  const fetchLogs = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('audit_logs')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      setLogs(data || []);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const formatTime = (iso: string) => {
    const d = new Date(iso);
    const date = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return `${date}, ${time}`;
  };

  const renderItem = ({ item }: { item: AuditEntry }) => {
    const iconName = ACTION_ICONS[item.action] || 'information-outline';
    const label = ACTION_LABELS[item.action] || item.action;
    const isVoid = item.action === 'void_transaction';

    return (
      <View style={{
        flexDirection: 'row',
        paddingVertical: 14,
        paddingHorizontal: 18,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
      }}>
        <View style={{
          width: 40, height: 40, borderRadius: 12,
          backgroundColor: isVoid ? colors.errorLight : colors.fill,
          alignItems: 'center', justifyContent: 'center', marginRight: 12,
        }}>
          <MaterialCommunityIcons
            name={iconName as any}
            size={20}
            color={isVoid ? colors.error : colors.text}
          />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>{label}</Text>
            <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{formatTime(item.created_at)}</Text>
          </View>
          {item.details && (
            <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={2}>{item.details}</Text>
          )}
          {changeLines(item).map((line) => (
            <Text key={line} style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>{line}</Text>
          ))}
          {item.user_name && (
            <Text style={[TYPE.monoXs, { color: colors.textLight, marginTop: 4 }]}>oleh {item.user_name}</Text>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 }}>
        <TouchableOpacity
          style={{ width: 38, height: 38, borderRadius: 12, borderWidth: 1, borderColor: colors.borderSubtle, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}
          onPress={() => navigation.goBack()}
        >
          <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={[TYPE.h3, { color: colors.text }]}>Riwayat Aktivitas</Text>
        </View>
        <TouchableOpacity onPress={fetchLogs} style={{ padding: 6 }}>
          <MaterialCommunityIcons name="refresh" size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: 18, paddingTop: 10 }}>
          <SkeletonRows rows={8} />
        </View>
      ) : logs.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons name="clipboard-text-clock-outline" size={48} color={colors.divider} />
          <Text style={[TYPE.bodyMuted, { color: colors.textLight, marginTop: 12 }]}>Belum ada riwayat aktivitas</Text>
        </View>
      ) : (
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: 40 }}
        />
      )}
    </SafeAreaView>
  );
};
