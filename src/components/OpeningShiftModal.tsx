import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { formatRupiah } from '../constants/theme';
import { TYPE, FONTS } from '../constants/typography';
import { shiftService, ShiftReport } from '../services/shiftService';
import { Sheet } from './Sheet';
import { FormField } from './FormField';

interface OpeningShiftModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: (amount: number) => void;
}

const QUICK_NOMINALS = [50000, 100000, 150000, 200000, 300000, 500000];

export const OpeningShiftModal: React.FC<OpeningShiftModalProps> = ({ visible, onClose, onSuccess }) => {
  const { user, outlet } = useAuth();
  const { colors } = useAppTheme();

  const [openingCash, setOpeningCash] = useState('100000');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState('');
  const [current, setCurrent] = useState<ShiftReport | null>(null);

  const now = new Date();
  const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // Kasir yang sudah dibuka tercatat di server, bukan di perangkat ini.
  useEffect(() => {
    if (!visible || !user?.outlet_id) return;
    setError('');
    setNotes('');
    shiftService.current().then((res) => {
      if (res.ok) setCurrent(res.data);
      else setError(res.message);
    });
  }, [visible, user?.outlet_id]);

  const handleSave = async () => {
    const rawVal = parseFloat(openingCash.replace(/\D/g, '')) || 0;
    setSaving(true);
    setError('');
    const res = await shiftService.open(rawVal, notes.trim());
    setSaving(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    if (onSuccess) onSuccess(rawVal);
    onClose();
  };

  const currentAmt = parseFloat(openingCash.replace(/\D/g, '')) || 0;

  return (
    <Sheet visible={visible} onClose={onClose} title="Buka Kasir (Modal Awal)">
      <View style={{ paddingBottom: 16, width: '100%' }}>
        {error ? (
          <View style={{ backgroundColor: colors.errorLight, borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <Text style={[TYPE.label, { color: colors.error }]}>{error}</Text>
          </View>
        ) : null}
        {current ? (
          <View style={[styles.infoBanner, { backgroundColor: colors.successLight, borderColor: 'transparent' }]}>
            <MaterialCommunityIcons name="check-circle-outline" size={24} color={colors.successInk} />
            <View style={{ marginLeft: 12, flex: 1 }}>
              <Text style={[TYPE.cardTitle, { color: colors.text }]}>Kasir sudah dibuka</Text>
              <Text style={[TYPE.label, { color: colors.textSecondary }]}>
                Oleh {current.opened_by_name || '-'} dengan modal awal {formatRupiah(current.opening_cash)}. Tutup kasir dulu untuk memulai shift baru.
              </Text>
            </View>
          </View>
        ) : (
        <>
        <View style={[styles.infoBanner, { backgroundColor: colors.fill, borderColor: colors.borderSubtle }]}>
          <MaterialCommunityIcons name="cash-register" size={24} color={colors.accent} />
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={[TYPE.cardTitle, { color: colors.text }]}>Mulai Shift Baru</Text>
            <Text style={[TYPE.label, { color: colors.textSecondary }]}>
              {outlet?.name || 'Outlet'} &bull; {todayLocal}
            </Text>
          </View>
        </View>

        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 14 }]}>
          Masukkan total uang kas kecil (pecahan receh/kembalian) yang ada di laci kasir sebelum melayani transaksi pertama hari ini.
        </Text>

        <FormField
          label="Nominal Modal Kas Kecil (Rp)"
          type="num"
          value={openingCash}
          onChangeText={setOpeningCash}
          placeholder="100000"
        />

        <Text style={[TYPE.labelSemiBold, { color: colors.text, marginTop: 6, marginBottom: 8 }]}>
          Pilihan Cepat:
        </Text>
        <View style={styles.quickGrid}>
          {QUICK_NOMINALS.map((nom) => (
            <TouchableOpacity
              key={nom}
              style={[
                styles.quickChip,
                {
                  backgroundColor: currentAmt === nom ? colors.accentLight : colors.surface,
                  borderColor: currentAmt === nom ? colors.accent : colors.borderSubtle,
                },
              ]}
              onPress={() => setOpeningCash(String(nom))}
            >
              <Text
                style={[
                  TYPE.monoXs,
                  {
                    color: currentAmt === nom ? colors.accent : colors.text,
                    fontWeight: currentAmt === nom ? '700' : '500',
                  },
                ]}
              >
                {formatRupiah(nom)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ marginTop: 12 }}>
          <FormField
            label="Catatan Pecahan Uang (Opsional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Contoh: 10rb (5 lbr), 5rb (10 lbr)"
          />
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }]}
          disabled={saving}
          onPress={handleSave}
        >
          <MaterialCommunityIcons name="check-circle-outline" size={20} color="#FFFFFF" />
          <Text style={[TYPE.title, { color: '#FFFFFF', marginLeft: 8 }]}>
            {saving ? 'Menyimpan...' : 'Buka Kasir Sekarang'}
          </Text>
        </TouchableOpacity>
        </>
        )}
      </View>
    </Sheet>
  );
};

const styles = StyleSheet.create({
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  saveBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 20,
  },
});
