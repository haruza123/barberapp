import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import * as Print from 'expo-print';
import { printHtmlOnWeb } from '../../utils/printHtml';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../config/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { FONTS, TYPE } from '../../constants/typography';
import { IconTile, BarberPoleStripe, Sheet } from '../../components';
import { Payslip } from '../../types';

export const EmployeeDashboard: React.FC = () => {
  const { user, outlet } = useAuth();
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();

  const [todayCommission, setTodayCommission] = useState(0);
  const [monthlyCommission, setMonthlyCommission] = useState(0);
  const [todayCuts, setTodayCuts] = useState(0);
  const [dailyTarget, setDailyTarget] = useState(8);
  const [todayAtt, setTodayAtt] = useState<{ check_in?: string | null; check_out?: string | null; status?: string } | null>(null);
  const [commSheetOpen, setCommSheetOpen] = useState(false);
  const [payslipSheetOpen, setPayslipSheetOpen] = useState(false);
  const [recentCommItems, setRecentCommItems] = useState<Array<{ id: string; serviceName: string; price: number; commission: number; createdAt: string }>>([]);
  const [myPayslips, setMyPayslips] = useState<Payslip[]>([]);

  const fetchCommissions = async () => {
    if (!user?.id) return;
    try {
      const storedTarget = await AsyncStorage.getItem(`@barberease_daily_cuts_target_${user.id}`);
      if (storedTarget) {
        setDailyTarget(parseInt(storedTarget, 10) || 8);
      }
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).toISOString();
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      const [dailyRes, monthRes, attRes, payslipRes] = await Promise.all([
        supabase
          .from('transaction_items')
          .select('commission_amount, transaction:transactions!inner(*)')
          .eq('employee_id', user.id)
          .eq('transaction.status', 'success')
          .gte('transaction.created_at', startOfDay)
          .lte('transaction.created_at', endOfDay),
        supabase
          .from('transaction_items')
          .select('id, price, commission_amount, product_service:products_services(name), transaction:transactions!inner(*)')
          .eq('employee_id', user.id)
          .eq('transaction.status', 'success')
          .gte('transaction.created_at', startOfMonth),
        supabase
          .from('attendance')
          .select('check_in, check_out, status')
          .eq('user_id', user.id)
          .eq('date', todayStr)
          .limit(1),
        supabase
          .from('payslips')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(12),
      ]);

      if (dailyRes.data) {
        setTodayCommission(dailyRes.data.reduce((sum, item) => sum + Number(item.commission_amount || 0), 0));
        setTodayCuts(dailyRes.data.length);
      }

      if (monthRes.data) {
        setMonthlyCommission(monthRes.data.reduce((sum, item) => sum + Number(item.commission_amount || 0), 0));
        const mapped = monthRes.data
          .map((it: any) => ({
            id: it.id,
            serviceName: it.product_service?.name || 'Layanan Cukur',
            price: Number(it.price || 0),
            commission: Number(it.commission_amount || 0),
            createdAt: it.transaction?.created_at || '',
          }))
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
          .slice(0, 25);
        setRecentCommItems(mapped);
      }

      if (attRes.data && attRes.data.length > 0) {
        setTodayAtt(attRes.data[0]);
      } else {
        setTodayAtt(null);
      }

      if (payslipRes.data) {
        setMyPayslips(payslipRes.data as Payslip[]);
      }
    } catch {
      // commission data is non-critical
    }
  };

  useFocusEffect(useCallback(() => { fetchCommissions(); }, [user]));

  const printPayslipPdf = async (p: Payslip) => {
    const html = `<html><head><meta charset="utf-8"/><style>body{font-family:sans-serif;padding:24px;color:#18181B}h1{font-size:20px;margin:0;color:#C59B27}.sub{font-size:12px;color:#71717A;margin-bottom:16px}table{width:100%;border-collapse:collapse;margin-top:12px}td{padding:8px 4px;border-bottom:1px solid #E4E4E7;font-size:13px}.net{font-weight:bold;font-size:16px;border-top:2px solid #18181B}</style></head><body><h1>SLIP GAJI KARYAWAN — ${outlet?.name || 'BarberEase'}</h1><div class="sub">Nama: ${user?.name || '-'} | Periode: ${p.period_start} s/d ${p.period_end}</div><table><tr><td>Gaji Pokok</td><td style="text-align:right">${formatRupiah(p.basic_salary)}</td></tr><tr><td>Total Komisi Layanan</td><td style="text-align:right">${formatRupiah(p.total_commission)}</td></tr><tr><td>Tunjangan</td><td style="text-align:right">+ ${formatRupiah(p.allowances)}</td></tr><tr><td>Potongan</td><td style="text-align:right">- ${formatRupiah(p.deductions)}</td></tr><tr class="net"><td>Gaji Bersih Diterima</td><td style="text-align:right;color:#16A34A">${formatRupiah(p.net_salary)}</td></tr></table><p style="font-size:11px;color:#71717A;margin-top:20px">Status Pembayaran: <strong>${p.payment_status === 'paid' ? 'LUNAS' : 'PENDING'}</strong></p></body></html>`;
    try {
      if (Platform.OS === 'web') {
        await printHtmlOnWeb(html);
        return;
      }
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Slip Gaji PDF' });
      } else {
        Alert.alert('Berhasil', `Slip gaji disimpan di:\n${uri}`);
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat mencetak slip gaji.');
    }
  };

  const userName = user?.name?.split(' ')[0] || 'Stylist';
  const initials = (user?.name || 'S').split(' ').map((w: string) => w[0]).join('').substring(0, 2).toUpperCase();

  const getAttStatus = () => {
    if (todayAtt?.check_out) {
      const time = todayAtt.check_out.length >= 16 ? todayAtt.check_out.substring(11, 16) : '';
      return {
        label: `Selesai ${time ? `(${time})` : ''}`,
        icon: 'check-circle-outline',
        color: '#64748B',
        bg: colors.fill,
        subtitle: `Shift selesai ${time ? `pukul ${time}` : ''} • Ketuk untuk riwayat`,
      };
    }
    if (todayAtt?.check_in) {
      const time = todayAtt.check_in.length >= 16 ? todayAtt.check_in.substring(11, 16) : '';
      return {
        label: `Masuk ${time}`,
        icon: 'check-circle',
        color: '#16A34A',
        bg: 'rgba(22,163,74,0.12)',
        subtitle: `Hadir ${time ? `pukul ${time}` : ''} • Ketuk untuk check-out`,
      };
    }
    return {
      label: 'Belum Hadir',
      icon: 'clock-alert-outline',
      color: '#DC2626',
      bg: 'rgba(220,38,38,0.12)',
      subtitle: 'Belum absen hari ini • Ketuk untuk check-in',
    };
  };

  const attStatus = getAttStatus();

  const menus = [
    { title: 'Absensi', icon: 'fingerprint', route: 'Attendance' },
    { title: 'Jadwal\nBooking', icon: 'calendar-month-outline', route: 'BookingQueue' },
    { title: 'Komisi\nSaya', icon: 'wallet-outline', action: () => setCommSheetOpen(true) },
    { title: 'Slip Gaji', icon: 'receipt-text-check-outline', action: () => setPayslipSheetOpen(true) },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={false} onRefresh={fetchCommissions} />}
      >
        <View style={styles.centerWrapper}>
          {/* Header */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={{ position: 'relative' }}>
              <View style={[styles.avatar, { backgroundColor: colors.text }]}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.surface, fontFamily: FONTS.sansBold }}>{initials}</Text>
              </View>
              <View style={[styles.avatarBadge, { backgroundColor: colors.accent, borderColor: colors.background }]}>
                <MaterialCommunityIcons name="content-cut" size={10} color="#FFFFFF" />
              </View>
            </View>
            <View style={{ marginLeft: 12, flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[{ ...TYPE.bodyMuted }, { color: colors.textSecondary }]}>Halo, {userName}</Text>
                <View style={{ backgroundColor: colors.fill, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={[TYPE.monoXs, { color: colors.accent, fontSize: 10, fontWeight: '700' }]}>STYLIST</Text>
                </View>
              </View>
              <Text style={[{ ...TYPE.title }, { color: colors.text }]}>{outlet?.name || 'Outlet'}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.attBadge, { backgroundColor: attStatus.bg, borderColor: attStatus.color }]}
            onPress={() => navigation.navigate('Attendance')}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name={attStatus.icon as any} size={15} color={attStatus.color} />
            <Text style={[TYPE.monoXs, { color: attStatus.color, fontWeight: '700', marginLeft: 4 }]}>
              {attStatus.label}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Hero Card with Barber Pole & Gold Accent */}
        <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderWidth: 1 }]}>
          <BarberPoleStripe height={4} style={{ marginBottom: 14 }} />

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="scissors-cutting" size={16} color={colors.accent} />
              <Text style={[TYPE.labelXs, { color: colors.textSecondary, letterSpacing: 0.5 }]}>KOMISI SAYA HARI INI</Text>
            </View>
            <View style={{ backgroundColor: colors.fill, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }}>
              <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>BARBER STATION</Text>
            </View>
          </View>

          <Text style={[styles.heroAmount, { fontFamily: FONTS.monoSemiBold, color: colors.text, marginTop: 6 }]}>
            {formatRupiah(todayCommission)}
          </Text>

          {/* Daily Haircut Target Bar */}
          <View style={{ marginTop: 12, backgroundColor: colors.fill, borderRadius: 12, padding: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={[TYPE.label, { color: colors.text }]}>
                ✂️ {todayCuts} Kepala Dipangkas
              </Text>
              <Text style={[TYPE.monoXs, { color: colors.accent, fontWeight: '700' }]}>
                {todayCuts >= dailyTarget ? '🔥 Target Tercapai!' : `${todayCuts}/${dailyTarget} Kepala`}
              </Text>
            </View>
            <View style={{ height: 6, backgroundColor: colors.border, borderRadius: 3, overflow: 'hidden' }}>
              <View
                style={{
                  height: 6,
                  width: `${Math.min(100, (todayCuts / Math.max(1, dailyTarget)) * 100)}%`,
                  backgroundColor: colors.accent,
                  borderRadius: 3,
                }}
              />
            </View>
          </View>

          <View style={[styles.heroDivider, { backgroundColor: colors.divider }]} />
          <View style={{ flexDirection: 'row' }}>
            <View style={styles.heroStat}>
              <Text style={[{ ...TYPE.label }, { color: colors.textSecondary }]}>Estimasi Bulan ini</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: colors.text }]}>{formatRupiah(monthlyCommission)}</Text>
            </View>
            <View style={[styles.heroStat, { alignItems: 'flex-end' }]}>
              <Text style={[{ ...TYPE.label }, { color: colors.textSecondary }]}>Status Kursi</Text>
              <Text style={[{ ...TYPE.monoTitle }, { color: colors.success }]}>Aktif Siaga</Text>
            </View>
          </View>
        </View>

        {/* Quick Action */}
        <TouchableOpacity
          style={[styles.attendanceBtn, { backgroundColor: colors.text }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Attendance')}
        >
          <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialCommunityIcons name="fingerprint" size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={[{ ...TYPE.title }, { color: colors.surface }]}>Absensi & Presensi</Text>
            <Text style={[{ ...TYPE.label }, { color: colors.textLight }]}>{attStatus.subtitle}</Text>
          </View>
          <MaterialCommunityIcons name="arrow-right" size={22} color={colors.surface} />
        </TouchableOpacity>

        {/* Menu */}
        <Text style={[{ ...TYPE.overline }, { color: colors.textLight, paddingHorizontal: 18, marginTop: 22, marginBottom: 10 }]}>MENU</Text>
        <View style={styles.menuRow}>
          {menus.map((item) => (
            <TouchableOpacity
              key={item.title}
              style={[styles.menuTile, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
              activeOpacity={0.7}
              onPress={() => {
                if ('action' in item && item.action) item.action();
                else if (item.route) navigation.navigate(item.route);
              }}
            >
              <IconTile icon={item.icon} size={23} tileSize={46} radius={15} />
              <Text style={[styles.menuTileLabel, { color: colors.text, fontFamily: FONTS.sansSemiBold }]} numberOfLines={2}>{item.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
        </View>
      </ScrollView>

      {/* Riwayat Komisi Saya Sheet */}
      <Sheet visible={commSheetOpen} onClose={() => setCommSheetOpen(false)} title="Rincian Komisi Saya (Bulan Ini)">
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
          <View style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.fill }}>
            <Text style={[TYPE.label, { color: colors.textSecondary }]}>Hari Ini ({todayCuts}x)</Text>
            <Text style={[TYPE.monoTitle, { color: colors.accent, marginTop: 4 }]}>{formatRupiah(todayCommission)}</Text>
          </View>
          <View style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.fill }}>
            <Text style={[TYPE.label, { color: colors.textSecondary }]}>Total Bulan Ini</Text>
            <Text style={[TYPE.monoTitle, { color: colors.text, marginTop: 4 }]}>{formatRupiah(monthlyCommission)}</Text>
          </View>
        </View>
        {recentCommItems.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <MaterialCommunityIcons name="content-cut" size={38} color={colors.textLight} />
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 8 }]}>
              Belum ada riwayat layanan bulan ini.
            </Text>
          </View>
        ) : (
          recentCommItems.map((item) => (
            <View
              key={item.id}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderBottomColor: colors.divider,
              }}
            >
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={[TYPE.body, { color: colors.text }]}>{item.serviceName}</Text>
                <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]}>
                  {item.createdAt ? new Date(item.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'} · Harga {formatRupiah(item.price)}
                </Text>
              </View>
              <Text style={[TYPE.monoBody, { color: colors.success }]}>+{formatRupiah(item.commission)}</Text>
            </View>
          ))
        )}
      </Sheet>

      {/* Slip Gaji Saya Sheet */}
      <Sheet visible={payslipSheetOpen} onClose={() => setPayslipSheetOpen(false)} title="Daftar Slip Gaji Saya">
        {myPayslips.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <MaterialCommunityIcons name="receipt-text-outline" size={38} color={colors.textLight} />
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginTop: 8 }]}>
              Belum ada slip gaji yang diterbitkan oleh Owner.
            </Text>
          </View>
        ) : (
          myPayslips.map((p) => (
            <View
              key={p.id}
              style={{
                padding: 14,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                backgroundColor: colors.surface,
                marginBottom: 12,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[TYPE.cardTitle, { color: colors.text }]}>
                  {p.period_start} s/d {p.period_end}
                </Text>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: p.payment_status === 'paid' ? colors.successLight : colors.warningLight,
                  }}
                >
                  <Text
                    style={[
                      TYPE.monoXs,
                      { color: p.payment_status === 'paid' ? colors.successInk : colors.warningInk, fontWeight: '700' },
                    ]}
                  >
                    {p.payment_status === 'paid' ? 'LUNAS' : 'PENDING'}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>Gaji Pokok</Text>
                <Text style={[TYPE.monoSm, { color: colors.text }]}>{formatRupiah(p.basic_salary)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>Komisi Layanan</Text>
                <Text style={[TYPE.monoSm, { color: colors.text }]}>+{formatRupiah(p.total_commission)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                <Text style={[TYPE.label, { color: colors.textSecondary }]}>Tunjangan / Potongan</Text>
                <Text style={[TYPE.monoSm, { color: colors.text }]}>
                  +{formatRupiah(p.allowances)} / -{formatRupiah(p.deductions)}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderTopWidth: 1,
                  borderTopColor: colors.divider,
                  marginTop: 10,
                  paddingTop: 10,
                }}
              >
                <View>
                  <Text style={[TYPE.label, { color: colors.textSecondary }]}>Gaji Bersih</Text>
                  <Text style={[TYPE.monoTitle, { color: colors.accent }]}>{formatRupiah(p.net_salary)}</Text>
                </View>
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: colors.accent,
                  }}
                  onPress={() => printPayslipPdf(p)}
                >
                  <MaterialCommunityIcons name="file-pdf-box" size={18} color="#FFFFFF" />
                  <Text style={[TYPE.labelSemiBold, { color: '#FFFFFF', marginLeft: 4 }]}>Unduh PDF</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </Sheet>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  centerWrapper: { maxWidth: 680, width: '100%', alignSelf: 'center' },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarBadge: { position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  attBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, borderWidth: 1 },
  heroCard: { marginHorizontal: 18, borderRadius: 22, padding: 20, marginBottom: 14 },
  heroAmount: { fontSize: 32, fontWeight: '600', marginTop: 8, letterSpacing: -0.64 },
  heroDivider: { height: 1, marginVertical: 18 },
  heroStat: { flex: 1 },
  attendanceBtn: { marginHorizontal: 18, borderRadius: 18, padding: 18, flexDirection: 'row', alignItems: 'center' },
  menuRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18 },
  menuTile: { flex: 1, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 10, alignItems: 'center' },
  menuTileLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 8, lineHeight: 16 },
});
