import React, { useEffect, useState, useCallback } from 'react';
import { View, Alert, Platform, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import * as Clipboard from 'expo-clipboard';
import { supabase, supabaseDetached } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { formatRupiah } from '../../constants/theme';
import { TYPE, FONTS } from '../../constants/typography';
import { Profile, UserRole, BarberGenderScope } from '../../types';
import { PERMISSIONS, effectivePermissions } from '../../constants/permissions';
import { EmployeeHrSheet } from '../../components/EmployeeHrSheet';
import { employeeHrService } from '../../services/employeeHrService';
import { ListScreenShell, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { biometricService } from '../../services/biometricService';
import {
  catalogMetaService,
  BARBER_TIER_OPTIONS,
  BARBER_SPECIALTY_OPTIONS,
  DAYS_OF_WEEK_ID,
} from '../../services/catalogMetaService';

export const ManageEmployees: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();

  useEffect(() => {
    if (user && user.role !== 'owner') {
      Alert.alert('Akses Ditolak', 'Halaman Kelola Karyawan hanya dapat diakses oleh Owner.');
      navigation.goBack();
    }
  }, [user, navigation]);

  const [employees, setEmployees] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);
  const [chip, setChip] = useState('all');

  // Reset password state
  const [resetPwOpen, setResetPwOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetting, setResetting] = useState(false);

  // Staff PIN state
  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [pinTarget, setPinTarget] = useState<Profile | null>(null);
  const [staffPinInput, setStaffPinInput] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  // Edit form state
  const [editOpen, setEditOpen] = useState(false);
  const [permDraft, setPermDraft] = useState<string[]>([]);
  const [savingPerms, setSavingPerms] = useState(false);
  const [hrAvailable, setHrAvailable] = useState(false);
  const [hrEmployee, setHrEmployee] = useState<Profile | null>(null);

  useEffect(() => {
    let active = true;
    employeeHrService.isAvailable().then((ok) => { if (active) setHrAvailable(ok); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [selectedEmp, setSelectedEmp] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('employee');
  const [basicSalary, setBasicSalary] = useState('');
  const [commissionPercentage, setCommissionPercentage] = useState('');
  const [tier, setTier] = useState('Senior Barber');
  const [servesGender, setServesGender] = useState<BarberGenderScope>('all');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [offDays, setOffDays] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);

  // Add form state
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  // 'pin' = staf tanpa email, masuk kasir dengan PIN di perangkat outlet.
  const [newLoginType, setNewLoginType] = useState<'pin' | 'email'>('pin');
  const [newPin, setNewPin] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('employee');
  const [newBasicSalary, setNewBasicSalary] = useState('2500000');
  const [newCommission, setNewCommission] = useState('15');
  const [newTier, setNewTier] = useState('Senior Barber');
  const [newServesGender, setNewServesGender] = useState<BarberGenderScope>('all');
  const [newSpecialties, setNewSpecialties] = useState<string[]>([
    'Taper & Skin Fade',
    'Korean Two-Block & Comma',
  ]);
  const [newOffDays, setNewOffDays] = useState<string[]>([]);

  const fetchEmployees = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .neq('id', user.id)
        .order('name');

      if (error) throw error;
      const raw = (data as Profile[]) || [];
      const enriched = await catalogMetaService.enrichBarbers(user.outlet_id, raw);
      setEmployees(enriched);
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data karyawan.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id, user?.id]);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  const filtered = employees.filter((e) => {
    if (chip === 'all') return true;
    if (chip === 'male_spec') return e.role === 'employee' && (e.serves_gender === 'male' || e.serves_gender === 'all');
    if (chip === 'female_spec') return e.role === 'employee' && (e.serves_gender === 'female' || e.serves_gender === 'all');
    return e.role === chip;
  });
  const barberCount = employees.filter((e) => e.role === 'employee').length;
  const cashierCount = employees.filter((e) => e.role === 'cashier').length;

  const roleOptions = [
    { label: '✂️ Barber / Stylist', value: 'employee' },
    { label: '🖥️ Kasir', value: 'cashier' },
  ];

  const genderScopeOptions: { label: string; value: BarberGenderScope }[] = [
    { label: '✨ Pria & Wanita', value: 'all' },
    { label: '👨 Khusus Pria', value: 'male' },
    { label: '👩 Khusus Wanita', value: 'female' },
  ];

  // --- Edit handlers ---
  const handleOpenEdit = (emp: Profile) => {
    setSelectedEmp(emp);
    setPermDraft(effectivePermissions(emp));
    setName(emp.name);
    setPhone(emp.phone || '');
    setRole(emp.role);
    setBasicSalary(emp.basic_salary.toString());
    setCommissionPercentage(emp.commission_percentage.toString());
    setTier(emp.tier || 'Senior Barber');
    setServesGender(emp.serves_gender || 'all');
    setSpecialties(emp.specialties || []);
    setOffDays(emp.off_days || []);
    setBio(emp.bio || '');
    setEditOpen(true);
  };

  const handleCloseEdit = () => {
    setEditOpen(false);
    setSelectedEmp(null);
  };

  const handleSaveEdit = async () => {
    if (!selectedEmp || !name.trim() || !user?.outlet_id) return;
    setSaving(true);
    try {
      const baseUpdate = {
        name: name.trim(),
        phone: phone.trim() || null,
        role,
        basic_salary: parseFloat(basicSalary) || 0,
        commission_percentage: parseFloat(commissionPercentage) || 0,
      };
      const extUpdate = {
        ...baseUpdate,
        tier,
        serves_gender: servesGender,
        specialties,
        off_days: offDays,
        bio: bio.trim() || null,
      };

      const { error } = await supabase.from('profiles').update(extUpdate).eq('id', selectedEmp.id);
      if (error) {
        const { error: fbErr } = await supabase.from('profiles').update(baseUpdate).eq('id', selectedEmp.id);
        if (fbErr) throw fbErr;
      }

      await catalogMetaService.saveBarberMeta(user.outlet_id, selectedEmp.id, {
        tier,
        serves_gender: servesGender,
        specialties,
        off_days: offDays,
        bio: bio.trim() || null,
      });

      handleCloseEdit();
      fetchEmployees();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memperbarui data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  // --- Add handlers ---
  const handleOpenAdd = () => {
    setNewName('');
    setNewLoginType('pin');
    setNewPin('');
    setNewEmail('');
    setNewPassword('');
    setNewPhone('');
    setNewRole('employee');
    setNewBasicSalary('2500000');
    setNewCommission('15');
    setNewTier('Senior Barber');
    setNewServesGender('all');
    setNewSpecialties(['Taper & Skin Fade', 'Korean Two-Block & Comma']);
    setNewOffDays([]);
    setAddOpen(true);
  };

  // Staf tanpa email: profil dibuat server (RPC create_pin_staff), tidak ada akun login.
  const handleAddPinStaff = async () => {
    if (!newName.trim() || !user?.outlet_id) {
      Alert.alert('Gagal', 'Nama wajib diisi');
      return;
    }
    if (newPin && !/^\d{6}$/.test(newPin)) {
      Alert.alert('Gagal', 'PIN harus tepat 6 angka');
      return;
    }
    if (newRole === 'cashier' && !newPin) {
      Alert.alert('Gagal', 'Kasir tanpa email wajib punya PIN 6 angka');
      return;
    }

    setSaving(true);
    try {
      const { data: staffId, error } = await supabase.rpc('create_pin_staff', {
        p_name: newName.trim(),
        p_role: newRole,
        p_pin: newPin || null,
        p_phone: newPhone.trim() || null,
        p_basic_salary: parseFloat(newBasicSalary) || 0,
        p_commission: parseFloat(newCommission) || 0,
      });
      if (error) throw error;

      if (newRole === 'employee' && typeof staffId === 'string') {
        const { error: metaError } = await supabase
          .from('profiles')
          .update({ tier: newTier, serves_gender: newServesGender, specialties: newSpecialties, off_days: newOffDays })
          .eq('id', staffId);
        if (metaError) console.warn('Gagal menyimpan detail barber:', metaError.message);
      }

      setAddOpen(false);
      fetchEmployees();
      Alert.alert(
        'Karyawan Berhasil Ditambahkan',
        newPin
          ? `${newName.trim()} bisa masuk kasir dengan PIN yang baru dibuat. Sampaikan PIN-nya sekarang: PIN tidak bisa dilihat lagi, hanya bisa diganti.`
          : `${newName.trim()} sudah terdaftar dan bisa dipilih sebagai barber di kasir.`
      );
    } catch (err: any) {
      const missing = err?.code === 'PGRST202' || /could not find the function/i.test(err?.message || '');
      Alert.alert(
        'Gagal',
        missing
          ? 'Server belum mendukung staf tanpa email. Jalankan migrasi 20261213000000_pin_staff_and_cashier_sessions.sql dulu.'
          : err?.message || 'Gagal menambah karyawan'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddEmployee = async () => {
    if (newLoginType === 'pin') return handleAddPinStaff();
    if (!newName.trim() || !newEmail.trim() || !newPassword.trim() || !user?.outlet_id) {
      Alert.alert('Gagal', 'Nama, email, dan kata sandi wajib diisi');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Gagal', 'Kata sandi minimal 6 karakter');
      return;
    }
    if (!newEmail.includes('@')) {
      Alert.alert('Gagal', 'Format email tidak valid');
      return;
    }

    setSaving(true);
    try {
      const { data: authData, error: authError } = await supabaseDetached.auth.signUp({
        email: newEmail.trim(),
        password: newPassword,
        options: {
          data: {
            name: newName.trim(),
            role: newRole,
            outlet_id: user.outlet_id,
            phone: newPhone.trim() || null,
            basic_salary: parseFloat(newBasicSalary) || 0,
            commission_percentage: parseFloat(newCommission) || 0,
          },
        },
      });

      if (authError) throw authError;
      if (!authData.user) throw new Error('Gagal membuat akun');

      // Akun baru lahir tanpa outlet; owner menempatkannya ke outlet aktifnya lewat server.
      const { error: assignError } = await supabase.rpc('assign_new_staff', {
        p_staff_id: authData.user.id,
        p_email: newEmail.trim(),
      });
      if (assignError) throw assignError;

      const baseUpsert = {
        id: authData.user.id,
        email: newEmail.trim(),
        name: newName.trim(),
        role: newRole,
        outlet_id: user.outlet_id,
        phone: newPhone.trim() || null,
        basic_salary: parseFloat(newBasicSalary) || 0,
        commission_percentage: parseFloat(newCommission) || 0,
      };

      const { error: profileError } = await supabase.from('profiles').upsert({
        ...baseUpsert,
        tier: newTier,
        serves_gender: newServesGender,
        specialties: newSpecialties,
        off_days: newOffDays,
      });

      if (profileError) {
        const { error: fbErr } = await supabase.from('profiles').upsert(baseUpsert);
        if (fbErr) throw fbErr;
      }

      await catalogMetaService.saveBarberMeta(user.outlet_id, authData.user.id, {
        tier: newTier,
        serves_gender: newServesGender,
        specialties: newSpecialties,
        off_days: newOffDays,
      });

      setAddOpen(false);
      fetchEmployees();
      await supabase.rpc('insert_audit_log', {
        p_action: 'create_employee',
        p_target_type: 'profile',
        p_target_id: authData.user.id,
        p_details: `Tambah ${newRole === 'cashier' ? 'kasir' : 'barber'}: ${newName.trim()} (${newEmail.trim()})`,
      });

      const credText = `Email: ${newEmail.trim()}\nKata Sandi: ${newPassword}`;
      Alert.alert(
        'Karyawan Berhasil Ditambahkan',
        `${newName.trim()}\n\n${credText}\n\nSegera informasikan kredensial ini secara langsung.`,
        [
          { text: 'Salin Kredensial', onPress: () => Clipboard.setStringAsync(credText) },
          { text: 'OK' },
        ]
      );
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Gagal menambah karyawan');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveFromOutlet = (id: string) => {
    const message = 'Apakah Anda yakin ingin memutuskan tautan outlet karyawan ini?';
    const remove = async () => {
      try {
        const emp = employees.find((e) => e.id === id);
        const { error } = await supabase.rpc('release_staff', { p_staff_id: id });
        if (error) throw error;
        await supabase.rpc('insert_audit_log', {
          p_action: 'delete_employee',
          p_target_type: 'profile',
          p_target_id: id,
          p_details: `Hapus karyawan: ${emp?.name || 'Unknown'} dari outlet`,
        });
        fetchEmployees();
      } catch {
        if (Platform.OS === 'web') window.alert('Tidak dapat menghapus karyawan.');
        else Alert.alert('Gagal', 'Tidak dapat menghapus karyawan.');
      }
    };
    // Alert.alert dengan tombol tidak muncul di web/desktop, jadi di sana pakai konfirmasi browser.
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void remove();
      return;
    }
    Alert.alert('Konfirmasi Hapus Karyawan', message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const handleOpenPin = (emp: Profile) => {
    setPinTarget(emp);
    setStaffPinInput('');
    handleCloseEdit();
    setPinSheetOpen(true);
  };

  const handleSaveStaffPin = async () => {
    if (!pinTarget) return;
    if (staffPinInput.length !== 6 || !/^\d{6}$/.test(staffPinInput)) {
      Alert.alert('Gagal', 'PIN harus terdiri dari tepat 6 angka.');
      return;
    }
    setPinSaving(true);
    try {
      const res = await biometricService.setStaffPin(pinTarget.id, staffPinInput);
      if (!res.success) throw new Error(res.message);
      Alert.alert('Berhasil', `PIN 6-digit untuk ${pinTarget.name} berhasil disimpan. Catat sekarang: PIN tidak bisa dilihat lagi, hanya bisa diganti.`);
      setPinSheetOpen(false);
      fetchEmployees();
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Tidak dapat menyimpan PIN');
    } finally {
      setPinSaving(false);
    }
  };

  const handleClearStaffPin = async () => {
    if (!pinTarget) return;
    setPinSaving(true);
    try {
      await biometricService.clearStaffPin(pinTarget.id);
      Alert.alert('PIN Dihapus', `PIN untuk ${pinTarget.name} telah dinonaktifkan.`);
      setPinSheetOpen(false);
      fetchEmployees();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menghapus PIN.');
    } finally {
      setPinSaving(false);
    }
  };

  const handleGenerateRandomPin = () => {
    const random = Math.floor(100000 + Math.random() * 900000).toString();
    setStaffPinInput(random);
  };

  const handleSavePermissions = async () => {
    if (!selectedEmp) return;
    setSavingPerms(true);
    try {
      const { data, error } = await supabase.rpc('set_staff_permissions', {
        p_staff_id: selectedEmp.id,
        p_permissions: permDraft,
      });
      if (error) throw error;
      const saved = Array.isArray(data) ? (data as string[]) : permDraft;
      setPermDraft(saved);
      setSelectedEmp({ ...selectedEmp, permissions: saved });
      fetchEmployees();
      Alert.alert('Tersimpan', `Izin ${selectedEmp.name} diperbarui.`);
    } catch (err: any) {
      Alert.alert('Izin tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSavingPerms(false);
    }
  };

  const handleOpenResetPw = (emp: Profile) => {
    setResetTarget(emp);
    setResetNewPw('');
    handleCloseEdit();
    setResetPwOpen(true);
  };

  const handleSendResetEmail = async () => {
    if (!resetTarget?.email) return;
    setResetting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(resetTarget.email);
      if (error) throw error;
      setResetPwOpen(false);
      Alert.alert('Berhasil', `Link reset password telah dikirim ke ${resetTarget.email}`);
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Gagal mengirim email reset');
    } finally {
      setResetting(false);
    }
  };

  const getInitials = (n: string) => {
    const parts = n.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return n.slice(0, 2).toUpperCase();
  };

  const getRoleLabel = (r: UserRole) => (r === 'cashier' ? 'kasir' : 'barber');

  const toggleItemInArray = (list: string[], item: string, setter: (v: string[]) => void) => {
    if (list.includes(item)) setter(list.filter((x) => x !== item));
    else setter([...list, item]);
  };

  return (
    <ListScreenShell
      title="Kelola Kapster & Staf"
      subtitle={`${employees.length} staf • Spesialisasi Pria/Wanita & Jadwal Libur`}
      stats={[
        { label: 'Barber/Stylist', value: String(barberCount) },
        { label: 'Kasir', value: String(cashierCount) },
      ]}
      chips={[
        { label: 'Semua', value: 'all' },
        { label: '✂️ Barber/Stylist', value: 'employee' },
        { label: '👨 Spesialis Pria', value: 'male_spec' },
        { label: '👩 Stylist Wanita', value: 'female_spec' },
        { label: '🖥️ Kasir', value: 'cashier' },
      ]}
      activeChip={chip}
      onChipPress={setChip}
      onAdd={handleOpenAdd}
      onRefresh={fetchEmployees}
      refreshing={loading}
    >
      {loading ? (
        <SkeletonRows rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState icon="account-group-outline" message="Belum ada karyawan di filter ini" />
      ) : (
        filtered.map((emp) => {
          const isBarber = emp.role === 'employee';
          const genderLabel =
            emp.serves_gender === 'male'
              ? '👨 Khusus Pria'
              : emp.serves_gender === 'female'
              ? '👩 Khusus Wanita'
              : '✨ Pria & Wanita';
          const genderBg =
            emp.serves_gender === 'male'
              ? '#DBEAFE'
              : emp.serves_gender === 'female'
              ? '#FCE7F3'
              : '#D1FAE5';
          const genderColor =
            emp.serves_gender === 'male'
              ? '#2563EB'
              : emp.serves_gender === 'female'
              ? '#DB2777'
              : '#059669';

          return (
            <TouchableOpacity
              key={emp.id}
              activeOpacity={0.78}
              onPress={() => handleOpenEdit(emp)}
              style={[
                styles.empCard,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <View style={[styles.avatarBox, { backgroundColor: colors.text }]}>
                <Text style={{ fontSize: 15, fontFamily: FONTS.sansBold, color: colors.surface }}>
                  {getInitials(emp.name)}
                </Text>
              </View>

              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[TYPE.cardTitle, { color: colors.text }]}>{emp.name}</Text>
                  {isBarber && (
                    <View
                      style={{
                        backgroundColor: colors.accentLight,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: colors.accent }}>
                        {emp.tier || 'Senior Barber'}
                      </Text>
                    </View>
                  )}
                  {isBarber && (
                    <View
                      style={{
                        backgroundColor: genderBg,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: genderColor }}>
                        {genderLabel}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 3 }}>
                  {isBarber
                    ? emp.rating_count
                      ? `★ ${emp.rating_avg} (${emp.rating_count} ulasan) · `
                      : 'Belum ada ulasan · '
                    : 'Kasir POS · '}
                  Komisi {emp.commission_percentage}% · Gaji {formatRupiah(emp.basic_salary)}
                  {emp.has_pin ? ' · 🔑 PIN Aktif' : ''}
                  {emp.email ? '' : ' · Tanpa email'}
                </Text>

                {isBarber && emp.specialties && emp.specialties.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {emp.specialties.map((sp, idx) => (
                      <View
                        key={idx}
                        style={{
                          backgroundColor: colors.fill,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                        }}
                      >
                        <Text style={{ fontSize: 10, color: colors.textSecondary }}>✂️ {sp}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {isBarber && emp.off_days && emp.off_days.length > 0 && (
                  <Text style={{ fontSize: 11, color: colors.warningInk, marginTop: 5, fontFamily: FONTS.sansSemiBold }}>
                    🗓️ Libur Rutin: {emp.off_days.join(', ')}
                  </Text>
                )}
              </View>

              <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textLight} />
            </TouchableOpacity>
          );
        })
      )}

      {/* Edit Sheet */}
      <Sheet
        visible={editOpen}
        onClose={handleCloseEdit}
        title="Edit Profil & Spesialisasi Staf"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={handleCloseEdit}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleSaveEdit}
              disabled={saving || !name.trim()}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Profil</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField label="NAMA LENGKAP" value={name} onChangeText={setName} placeholder="Nama karyawan" />
        <FormField label="NOMOR HP / WHATSAPP" value={phone} onChangeText={setPhone} placeholder="08xxxxxxxxxx" />
        <FormField
          label="PERAN"
          type="seg"
          value={role}
          options={roleOptions}
          onSelect={(v) => setRole(v as UserRole)}
        />

        {role === 'employee' && (
          <>
            <FormField
              label="LEVEL / JABATAN KAPSTER & STYLIST"
              type="chips"
              value={tier}
              options={BARBER_TIER_OPTIONS.map((t) => ({ label: t, value: t }))}
              onSelect={setTier}
            />

            <FormField
              label="SEGMEN PELANGGAN YANG DILAYANI"
              type="seg"
              value={servesGender}
              options={genderScopeOptions}
              onSelect={(v) => setServesGender(v as BarberGenderScope)}
            />

            <View style={{ marginBottom: 16 }}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
                KEAHLIAN KHUSUS (TAMPIL DI BOOKING CUSTOMER)
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {BARBER_SPECIALTY_OPTIONS.map((sp) => {
                  const active = specialties.includes(sp);
                  return (
                    <TouchableOpacity
                      key={sp}
                      onPress={() => toggleItemInArray(specialties, sp, setSpecialties)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        borderWidth: 1,
                        backgroundColor: active ? colors.accentLight : colors.fill,
                        borderColor: active ? colors.accent : colors.borderSubtle,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: active ? FONTS.sansBold : FONTS.sansMedium,
                          color: active ? colors.accent : colors.text,
                        }}
                      >
                        {active ? '✓ ' : '+ '}
                        {sp}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={{ marginBottom: 16 }}>
              <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>
                HARI LIBUR RUTIN (TIDAK BISA DI-BOOKING PELANGGAN)
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {DAYS_OF_WEEK_ID.map((day) => {
                  const isOff = offDays.includes(day);
                  return (
                    <TouchableOpacity
                      key={day}
                      onPress={() => toggleItemInArray(offDays, day, setOffDays)}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 8,
                        borderWidth: 1,
                        backgroundColor: isOff ? colors.errorLight : colors.fill,
                        borderColor: isOff ? colors.error : colors.borderSubtle,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: isOff ? FONTS.sansBold : FONTS.sansMedium,
                          color: isOff ? colors.error : colors.text,
                        }}
                      >
                        {day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField label="GAJI POKOK" type="money" value={basicSalary} onChangeText={setBasicSalary} placeholder="0" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField label="KOMISI DEFAULT (%)" type="num" value={commissionPercentage} onChangeText={setCommissionPercentage} placeholder="15" />
          </View>
        </View>

        {selectedEmp && hrAvailable && (
          <TouchableOpacity
            style={{ marginBottom: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}
            onPress={() => { const emp = selectedEmp; handleCloseEdit(); setHrEmployee(emp); }}
          >
            <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>Data kepegawaian & riwayat</Text>
          </TouchableOpacity>
        )}

        {selectedEmp && selectedEmp.role !== 'owner' && 'permissions' in selectedEmp && (
          <View style={{ marginTop: 6, marginBottom: 12 }}>
            <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8 }]}>IZIN AKUN</Text>
            {PERMISSIONS.map((perm) => {
              const on = permDraft.includes(perm.key);
              return (
                <TouchableOpacity
                  key={perm.key}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 }}
                  onPress={() => setPermDraft(on ? permDraft.filter((k) => k !== perm.key) : [...permDraft, perm.key])}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name={on ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={20}
                    color={on ? colors.accent : colors.textLight}
                  />
                  <Text style={[TYPE.body, { color: colors.text, flex: 1 }]}>{perm.label}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={{ marginTop: 8, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}
              onPress={handleSavePermissions}
              disabled={savingPerms}
            >
              <Text style={[TYPE.body, { color: colors.text, fontWeight: '600' }]}>
                {savingPerms ? 'Menyimpan...' : 'Simpan izin'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {selectedEmp && (
          <>
            <TouchableOpacity
              onPress={() => handleOpenPin(selectedEmp)}
              style={{
                marginTop: 10,
                paddingVertical: 12,
                paddingHorizontal: 16,
                borderRadius: 12,
                backgroundColor: colors.accentLight,
                borderWidth: 1,
                borderColor: colors.accent,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <MaterialCommunityIcons name="dialpad" size={20} color={colors.accent} />
              <Text style={[TYPE.body, { color: colors.accent, fontWeight: '700' }]}>
                {selectedEmp.has_pin ? '🔑 Ganti PIN Kasir' : '🔑 Atur PIN Kasir / Stylist (6 Digit)'}
              </Text>
            </TouchableOpacity>

            {!!selectedEmp.email && (
              <TouchableOpacity onPress={() => handleOpenResetPw(selectedEmp)} style={{ marginTop: 10, paddingVertical: 8 }}>
                <Text style={[TYPE.body, { color: colors.textSecondary, textAlign: 'center' }]}>Reset Kata Sandi</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => { handleCloseEdit(); handleRemoveFromOutlet(selectedEmp.id); }} style={{ marginTop: 4, paddingVertical: 8 }}>
              <Text style={[TYPE.body, { color: colors.error, textAlign: 'center' }]}>Hapus dari outlet</Text>
            </TouchableOpacity>
          </>
        )}
      </Sheet>

      <EmployeeHrSheet
        visible={!!hrEmployee}
        onClose={() => setHrEmployee(null)}
        outletId={user?.outlet_id || ''}
        employee={hrEmployee}
      />

      {/* Add Sheet */}
      <Sheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah Kapster / Staf Baru"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => setAddOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleAddEmployee}
              disabled={saving || !newName.trim() || (newLoginType === 'email' && (!newEmail.trim() || !newPassword.trim()))}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField label="NAMA LENGKAP" value={newName} onChangeText={setNewName} placeholder="Nama karyawan" />
        <FormField
          label="CARA MASUK"
          type="seg"
          value={newLoginType}
          options={[
            { label: 'PIN saja', value: 'pin' },
            { label: 'Email + kata sandi', value: 'email' },
          ]}
          onSelect={(v) => setNewLoginType(v as 'pin' | 'email')}
        />
        <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: -8, marginBottom: 14 }]}>
          {newLoginType === 'pin'
            ? 'Tanpa email. Dipilih di perangkat kasir outlet lalu masuk dengan PIN.'
            : 'Punya akun sendiri, bisa masuk dari HP pribadi (absensi, komisi, slip gaji).'}
        </Text>
        {newLoginType === 'pin' ? (
          <FormField
            label={newRole === 'cashier' ? 'PIN 6 ANGKA' : 'PIN 6 ANGKA (OPSIONAL)'}
            value={newPin}
            onChangeText={(v) => setNewPin(v.replace(/[^0-9]/g, '').slice(0, 6))}
            placeholder="Contoh: 482915"
            type="num"
          />
        ) : (
          <>
            <FormField label="EMAIL" value={newEmail} onChangeText={setNewEmail} placeholder="email@contoh.com" />
            <FormField label="KATA SANDI" value={newPassword} onChangeText={setNewPassword} placeholder="Minimal 6 karakter" secure />
          </>
        )}
        <FormField label="NOMOR HP" value={newPhone} onChangeText={setNewPhone} placeholder="08xxxxxxxxxx" />
        <FormField
          label="PERAN"
          type="seg"
          value={newRole}
          options={roleOptions}
          onSelect={(v) => setNewRole(v as UserRole)}
        />
        {newRole === 'employee' && (
          <>
            <FormField
              label="LEVEL / JABATAN"
              type="chips"
              value={newTier}
              options={BARBER_TIER_OPTIONS.map((t) => ({ label: t, value: t }))}
              onSelect={setNewTier}
            />
            <FormField
              label="SEGMEN PELANGGAN YANG DILAYANI"
              type="seg"
              value={newServesGender}
              options={genderScopeOptions}
              onSelect={(v) => setNewServesGender(v as BarberGenderScope)}
            />
          </>
        )}
        <FormField label="GAJI POKOK" type="money" value={newBasicSalary} onChangeText={setNewBasicSalary} placeholder="0" />
        <FormField label="KOMISI (%)" type="num" value={newCommission} onChangeText={setNewCommission} placeholder="15" />
      </Sheet>

      {/* Reset Password Sheet */}
      <Sheet
        visible={resetPwOpen}
        onClose={() => setResetPwOpen(false)}
        title="Reset Kata Sandi"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => setResetPwOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: resetting ? 0.7 : 1 }}
              onPress={handleSendResetEmail}
              disabled={resetting}
            >
              {resetting ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Kirim Link Reset</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.body, { color: colors.text, marginBottom: 8 }]}>
          Kirim link reset password ke email karyawan:
        </Text>
        <Text style={[TYPE.title, { color: colors.accent, marginBottom: 4 }]}>
          {resetTarget?.name}
        </Text>
        <Text style={[TYPE.bodyMuted, { color: colors.textSecondary, marginBottom: 16 }]}>
          {resetTarget?.email}
        </Text>
      </Sheet>

      {/* Staff PIN Sheet */}
      <Sheet
        visible={pinSheetOpen}
        onClose={() => setPinSheetOpen(false)}
        title="Atur PIN Kasir & Karyawan"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {pinTarget?.has_pin ? (
              <TouchableOpacity
                style={{ flex: 1, borderWidth: 1, borderColor: colors.error, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
                onPress={handleClearStaffPin}
                disabled={pinSaving}
              >
                <Text style={[TYPE.body, { color: colors.error }]}>Hapus PIN</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
                onPress={() => setPinSheetOpen(false)}
              >
                <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: pinSaving || staffPinInput.length !== 6 ? 0.7 : 1 }}
              onPress={handleSaveStaffPin}
              disabled={pinSaving || staffPinInput.length !== 6}
            >
              {pinSaving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF', fontWeight: '700' }]}>Simpan PIN</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <Text style={[TYPE.body, { color: colors.text, marginBottom: 4 }]}>
          PIN Akses Cepat untuk:
        </Text>
        <Text style={[TYPE.title, { color: colors.accent, marginBottom: 4 }]}>
          {pinTarget?.name} ({pinTarget ? getRoleLabel(pinTarget.role) : ''})
        </Text>
        <FormField
          label="PIN 6 DIGIT"
          value={staffPinInput}
          onChangeText={(v) => setStaffPinInput(v.replace(/[^0-9]/g, '').slice(0, 6))}
          placeholder="Contoh: 123456"
          type="num"
        />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 16 }}>
          <Text style={[TYPE.label, { color: colors.textLight }]}>{staffPinInput.length}/6 digit</Text>
          <TouchableOpacity
            onPress={handleGenerateRandomPin}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
          >
            <MaterialCommunityIcons name="shuffle-variant" size={16} color={colors.accent} />
            <Text style={[TYPE.label, { color: colors.accent, fontWeight: '700' }]}>Acak PIN 🎲</Text>
          </TouchableOpacity>
        </View>
      </Sheet>
    </ListScreenShell>
  );
};

const styles = StyleSheet.create({
  empCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    gap: 12,
  },
  avatarBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
