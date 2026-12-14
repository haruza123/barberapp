import React, { useState, useRef } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, TextInput, Alert, Animated } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { supabase } from '../../config/supabase';
import { TYPE, FONTS } from '../../constants/typography';
import { FormField } from '../../components';

const STEPS = ['welcome', 'outlet', 'service', 'done'] as const;
type Step = (typeof STEPS)[number];

export const OnboardingScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user, outlet, refreshProfile, dismissOnboarding } = useAuth();
  const { colors } = useAppTheme();

  const [step, setStep] = useState<Step>('welcome');
  const [saving, setSaving] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  // Outlet profile fields
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('21:00');
  const [outletAddress, setOutletAddress] = useState(outlet?.address || '');
  const [outletPhone, setOutletPhone] = useState(outlet?.phone || '');

  // First service fields
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceDuration, setServiceDuration] = useState('30');
  const [serviceCommission, setServiceCommission] = useState('10');

  const stepIndex = STEPS.indexOf(step);

  const animateProgress = (toStep: number) => {
    Animated.timing(progress, {
      toValue: toStep / (STEPS.length - 1),
      duration: 300,
      useNativeDriver: false,
    }).start();
  };

  const goNext = () => {
    const nextIdx = stepIndex + 1;
    if (nextIdx < STEPS.length) {
      setStep(STEPS[nextIdx]);
      animateProgress(nextIdx);
    }
  };

  const goBack = () => {
    const prevIdx = stepIndex - 1;
    if (prevIdx >= 0) {
      setStep(STEPS[prevIdx]);
      animateProgress(prevIdx);
    }
  };

  const handleSaveOutlet = async () => {
    if (!outlet?.id) return;
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        shift_start_time: shiftStart,
        shift_end_time: shiftEnd,
      };
      if (outletAddress.trim()) payload.address = outletAddress.trim();
      if (outletPhone.trim()) payload.phone = outletPhone.trim();

      const { error } = await supabase.from('outlets').update(payload).eq('id', outlet.id);
      if (error) throw error;
      await refreshProfile();
      goNext();
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveService = async () => {
    if (!serviceName.trim()) {
      Alert.alert('Gagal', 'Nama layanan wajib diisi');
      return;
    }
    if (!servicePrice || parseFloat(servicePrice) <= 0) {
      Alert.alert('Gagal', 'Harga harus lebih dari 0');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('products_services').insert({
        outlet_id: outlet?.id,
        name: serviceName.trim(),
        price: parseFloat(servicePrice),
        cost_price: 0,
        type: 'service',
        stock: 0,
        commission_type: 'percentage',
        commission_value: parseFloat(serviceCommission) || 0,
        duration: parseInt(serviceDuration) || 30,
      });
      if (error) throw error;
      goNext();
    } catch (err: any) {
      Alert.alert('Gagal', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleFinish = async () => {
    dismissOnboarding();
    navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] });
  };

  const ProgressBar = () => (
    <View style={[st.progressTrack, { backgroundColor: colors.fillStrong }]}>
      <Animated.View
        style={[
          st.progressFill,
          {
            backgroundColor: colors.accent,
            width: progress.interpolate({
              inputRange: [0, 1],
              outputRange: ['0%', '100%'],
            }),
          },
        ]}
      />
    </View>
  );

  const StepIndicator = () => (
    <View style={st.stepRow}>
      {STEPS.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View
            style={[
              st.stepDot,
              {
                backgroundColor: i <= stepIndex ? colors.accent : colors.fillStrong,
                borderColor: i <= stepIndex ? colors.accent : colors.border,
              },
            ]}
          >
            {i < stepIndex ? (
              <MaterialCommunityIcons name="check" size={12} color="#FFFFFF" />
            ) : (
              <Text style={[{ fontSize: 11, fontFamily: FONTS.monoSemiBold, color: i <= stepIndex ? '#FFFFFF' : colors.textLight }]}>{i + 1}</Text>
            )}
          </View>
          {i < STEPS.length - 1 && (
            <View style={[st.stepLine, { backgroundColor: i < stepIndex ? colors.accent : colors.fillStrong }]} />
          )}
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={[st.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {step !== 'welcome' && step !== 'done' && (
        <View style={st.header}>
          <TouchableOpacity onPress={goBack} style={[st.backBtn, { borderColor: colors.borderSubtle }]}>
            <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <ProgressBar />
          </View>
        </View>
      )}

      {step !== 'welcome' && step !== 'done' && <StepIndicator />}

      <ScrollView contentContainerStyle={st.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

        {/* STEP 1: Welcome */}
        {step === 'welcome' && (
          <View style={st.centerContent}>
            <View style={[st.iconCircle, { backgroundColor: colors.accentLight }]}>
              <MaterialCommunityIcons name="content-cut" size={48} color={colors.accent} />
            </View>
            <Text style={[TYPE.h1, { color: colors.text, textAlign: 'center', marginTop: 24 }]}>
              Selamat Datang di{'\n'}BarberEase POS
            </Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center', marginTop: 10, maxWidth: 300 }]}>
              Mari siapkan outlet Anda dalam beberapa langkah singkat agar siap menerima pelanggan.
            </Text>

            <View style={[st.featureList, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
              {[
                { icon: 'storefront-outline', text: 'Atur profil & jam operasional outlet' },
                { icon: 'content-cut', text: 'Tambah layanan pertama Anda' },
                { icon: 'rocket-launch-outline', text: 'Langsung siap pakai!' },
              ].map((item, i) => (
                <View key={i} style={[st.featureRow, i < 2 && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}>
                  <View style={[st.featureIcon, { backgroundColor: colors.fill }]}>
                    <MaterialCommunityIcons name={item.icon as any} size={20} color={colors.text} />
                  </View>
                  <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{item.text}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={[st.primaryBtn, { backgroundColor: colors.accent }]}
              onPress={goNext}
              activeOpacity={0.8}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Mulai Setup</Text>
              <MaterialCommunityIcons name="arrow-right" size={20} color="#FFFFFF" style={{ marginLeft: 8 }} />
            </TouchableOpacity>

            <TouchableOpacity onPress={handleFinish} style={{ marginTop: 16 }}>
              <Text style={[TYPE.label, { color: colors.textLight }]}>Lewati, nanti saja</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 2: Outlet Profile */}
        {step === 'outlet' && (
          <View>
            <Text style={[TYPE.h2, { color: colors.text, marginBottom: 6 }]}>Profil Outlet</Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 20 }]}>
              Lengkapi informasi dasar outlet Anda.
            </Text>

            <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={[st.outletHeader, { backgroundColor: colors.fill }]}>
                <MaterialCommunityIcons name="storefront-outline" size={24} color={colors.text} />
                <Text style={[TYPE.title, { color: colors.text, marginLeft: 10 }]}>{outlet?.name || 'Outlet'}</Text>
              </View>

              <View style={{ padding: 18 }}>
                <FormField label="ALAMAT" value={outletAddress} onChangeText={setOutletAddress} placeholder="Jl. Contoh No. 123" />
                <FormField label="NO. TELEPON" value={outletPhone} onChangeText={setOutletPhone} placeholder="08xxxxxxxxxx" />

                <Text style={[TYPE.overline, { color: colors.textLight, marginTop: 8, marginBottom: 10 }]}>JAM OPERASIONAL</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <FormField label="BUKA" value={shiftStart} onChangeText={setShiftStart} placeholder="09:00" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField label="TUTUP" value={shiftEnd} onChangeText={setShiftEnd} placeholder="21:00" />
                  </View>
                </View>
              </View>
            </View>

            <TouchableOpacity
              style={[st.primaryBtn, { backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }]}
              onPress={handleSaveOutlet}
              disabled={saving}
              activeOpacity={0.8}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Lanjut</Text>
                  <MaterialCommunityIcons name="arrow-right" size={20} color="#FFFFFF" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 3: First Service */}
        {step === 'service' && (
          <View>
            <Text style={[TYPE.h2, { color: colors.text, marginBottom: 6 }]}>Layanan Pertama</Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 20 }]}>
              Tambahkan satu layanan untuk memulai. Anda bisa menambah lebih banyak nanti.
            </Text>

            <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={{ padding: 18 }}>
                <FormField label="NAMA LAYANAN" value={serviceName} onChangeText={setServiceName} placeholder="cth: Cukur Rambut" />
                <FormField label="HARGA" type="money" value={servicePrice} onChangeText={setServicePrice} placeholder="35000" />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <FormField label="DURASI (MENIT)" type="num" value={serviceDuration} onChangeText={setServiceDuration} placeholder="30" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FormField label="KOMISI (%)" type="num" value={serviceCommission} onChangeText={setServiceCommission} placeholder="10" />
                  </View>
                </View>
              </View>
            </View>

            <View style={[st.tipBox, { backgroundColor: colors.accentLight }]}>
              <MaterialCommunityIcons name="lightbulb-outline" size={18} color={colors.accentDark} />
              <Text style={[TYPE.label, { color: colors.accentDark, flex: 1, marginLeft: 8 }]}>
                Tip: Layanan populer di barbershop biasanya Cukur Rambut, Cukur + Cuci, Shaving, dan Hair Coloring.
              </Text>
            </View>

            <TouchableOpacity
              style={[st.primaryBtn, { backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }]}
              onPress={handleSaveService}
              disabled={saving}
              activeOpacity={0.8}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan & Lanjut</Text>
                  <MaterialCommunityIcons name="arrow-right" size={20} color="#FFFFFF" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity onPress={goNext} style={{ marginTop: 12, alignSelf: 'center' }}>
              <Text style={[TYPE.label, { color: colors.textLight }]}>Lewati langkah ini</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* STEP 4: Done */}
        {step === 'done' && (
          <View style={st.centerContent}>
            <View style={[st.iconCircle, { backgroundColor: colors.successLight }]}>
              <MaterialCommunityIcons name="check-circle" size={48} color={colors.success} />
            </View>
            <Text style={[TYPE.h1, { color: colors.text, textAlign: 'center', marginTop: 24 }]}>
              Outlet Siap!
            </Text>
            <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, textAlign: 'center', marginTop: 10, maxWidth: 300 }]}>
              Selamat! Outlet Anda sudah siap menerima pelanggan. Anda bisa mulai membuat transaksi atau menambah data lainnya.
            </Text>

            <View style={[st.featureList, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
              {[
                { icon: 'point-of-sale', text: 'Buka kasir & buat transaksi' },
                { icon: 'account-plus-outline', text: 'Tambah karyawan & barber' },
                { icon: 'calendar-month-outline', text: 'Terima booking pelanggan' },
              ].map((item, i) => (
                <View key={i} style={[st.featureRow, i < 2 && { borderBottomWidth: 1, borderBottomColor: colors.divider }]}>
                  <View style={[st.featureIcon, { backgroundColor: colors.fill }]}>
                    <MaterialCommunityIcons name={item.icon as any} size={20} color={colors.text} />
                  </View>
                  <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{item.text}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={[st.primaryBtn, { backgroundColor: colors.accent }]}
              onPress={handleFinish}
              activeOpacity={0.8}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Mulai Pakai BarberEase</Text>
              <MaterialCommunityIcons name="arrow-right" size={20} color="#FFFFFF" style={{ marginLeft: 8 }} />
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const st = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 12, paddingBottom: 8 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  progressTrack: { height: 6, borderRadius: 3 },
  progressFill: { height: 6, borderRadius: 3 },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 0 },
  stepDot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stepLine: { width: 40, height: 2, borderRadius: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 18, paddingBottom: 40 },
  centerContent: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 40 },
  iconCircle: { width: 96, height: 96, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  featureList: { borderWidth: 1, borderRadius: 20, marginTop: 28, width: '100%', maxWidth: 360 },
  featureRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  featureIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 16, paddingVertical: 17, marginTop: 28, width: '100%', maxWidth: 360, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  outletHeader: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  tipBox: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 14, padding: 14, marginTop: 16 },
});
