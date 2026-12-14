import React, { useEffect, useState } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { FONTS } from '../../constants/typography';
import { publicBookingService, PublicQueue } from '../../services/publicBookingService';

// Layar antrean untuk TV / tablet di ruang tunggu. Dibuka lewat /antrean/<id outlet>,
// atau dari perangkat yang sudah login (memakai outlet akun itu). Hanya menampilkan nomor.

const REFRESH_MS = 10_000;

interface Props {
  route?: { params?: { outletId?: string } };
}

const pad = (n: number) => n.toString().padStart(3, '0');

export const QueueDisplayScreen: React.FC<Props> = ({ route }) => {
  const { colors } = useAppTheme();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const outletId = route?.params?.outletId || user?.outlet_id || '';

  const [queue, setQueue] = useState<PublicQueue | null>(null);
  const [failed, setFailed] = useState(false);
  const [clock, setClock] = useState(new Date());

  useEffect(() => {
    if (!outletId) return;
    let active = true;
    const load = async () => {
      const data = await publicBookingService.queue(outletId).catch(() => null);
      if (!active) return;
      // Gagal memuat: nomor terakhir tetap ditampilkan, hanya diberi tanda.
      if (data) setQueue(data);
      setFailed(!data);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [outletId]);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const wide = width >= 900;
  const servingSize = wide ? 148 : 84;

  if (!outletId) {
    return (
      <SafeAreaView style={[styles.container, styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.text, fontFamily: FONTS.sansBold, fontSize: 18 }}>Outlet belum dipilih</Text>
        <Text style={{ color: colors.textSecondary, marginTop: 6, textAlign: 'center' }}>
          Buka layar ini dari menu Antrean di aplikasi kasir, atau pakai tautan antrean outlet.
        </Text>
      </SafeAreaView>
    );
  }

  const serving = queue?.serving || [];
  const waiting = queue?.waiting || [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={{ color: colors.text, fontFamily: FONTS.sansBold, fontSize: wide ? 28 : 20 }} numberOfLines={1}>
          {queue?.outlet_name || 'Antrean'}
        </Text>
        <Text style={{ color: colors.textSecondary, fontFamily: FONTS.monoMedium, fontSize: wide ? 24 : 16 }}>
          {clock.getHours().toString().padStart(2, '0')}:{clock.getMinutes().toString().padStart(2, '0')}
        </Text>
      </View>

      <View style={[styles.body, { flexDirection: wide ? 'row' : 'column' }]}>
        <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }, wide ? { flex: 3 } : { flexShrink: 0 }]}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>SEDANG DILAYANI</Text>
          {serving.length === 0 ? (
            <Text style={{ color: colors.textSecondary, fontSize: wide ? 22 : 16, marginTop: 16 }}>
              {queue ? 'Belum ada yang dilayani' : failed ? 'Antrean belum bisa ditampilkan' : 'Memuat antrean...'}
            </Text>
          ) : (
            <View style={styles.servingRow}>
              {serving.map((n) => (
                <Text
                  key={n}
                  style={{ color: colors.accent, fontFamily: FONTS.monoSemiBold, fontSize: servingSize, lineHeight: servingSize * 1.1 }}
                >
                  {pad(n)}
                </Text>
              ))}
            </View>
          )}
        </View>

        <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, flex: wide ? 2 : 1 }]}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            MENUNGGU{waiting.length ? ` · ${waiting.length}` : ''}
          </Text>
          {waiting.length === 0 ? (
            <Text style={{ color: colors.textSecondary, fontSize: wide ? 20 : 15, marginTop: 16 }}>
              {queue ? 'Tidak ada antrean menunggu' : ''}
            </Text>
          ) : (
            <View style={styles.waitingWrap}>
              {waiting.slice(0, 18).map((n, index) => (
                <View
                  key={n}
                  style={[
                    styles.waitingChip,
                    { borderColor: colors.borderSubtle, backgroundColor: index === 0 ? colors.accentLight : colors.fill },
                  ]}
                >
                  <Text style={{ color: index === 0 ? colors.accent : colors.text, fontFamily: FONTS.monoSemiBold, fontSize: wide ? 34 : 24 }}>
                    {pad(n)}
                  </Text>
                </View>
              ))}
              {waiting.length > 18 && (
                <Text style={{ color: colors.textSecondary, alignSelf: 'center', fontSize: 16 }}>
                  +{waiting.length - 18} lagi
                </Text>
              )}
            </View>
          )}
        </View>
      </View>

      <Text style={{ color: failed ? colors.error : colors.textSecondary, fontSize: 13, textAlign: 'center', paddingBottom: 12 }}>
        {failed
          ? 'Tidak bisa memuat antrean. Mencoba lagi...'
          : `Selesai hari ini: ${queue?.done_count ?? 0} · diperbarui tiap 10 detik`}
      </Text>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 8,
    gap: 16,
  },
  body: { flex: 1, padding: 16, gap: 16 },
  panel: { borderWidth: 1, borderRadius: 16, padding: 24 },
  label: { fontFamily: FONTS.sansBold, fontSize: 14, letterSpacing: 1 },
  servingRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 40, rowGap: 8, marginTop: 8 },
  waitingWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  waitingChip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 8 },
});
