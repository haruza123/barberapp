import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Text,
  Button,
  FAB,
  Dialog,
  Portal,
  TextInput,
  RadioButton,
  List,
  IconButton,
  ActivityIndicator,
  useTheme,
} from 'react-native-paper';
import { supabase, supabaseAdmin } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { Profile, UserRole } from '../../types';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';

export const ManageEmployees: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [employees, setEmployees] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(false);

  // Edit Dialog
  const [editVisible, setEditVisible] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('employee');
  const [basicSalary, setBasicSalary] = useState('');
  const [commissionPercentage, setCommissionPercentage] = useState('');
  const [saving, setSaving] = useState(false);

  // Add Dialog
  const [addVisible, setAddVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('employee');
  const [newBasicSalary, setNewBasicSalary] = useState('2500000');
  const [newCommission, setNewCommission] = useState('10');

  const fetchEmployees = async () => {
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
      setEmployees((data as Profile[]) || []);
    } catch (err) {
      console.error('Error fetching employees:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEmployees();
  }, [user]);

  const handleOpenEditDialog = (emp: Profile) => {
    setSelectedEmp(emp);
    setName(emp.name);
    setPhone(emp.phone || '');
    setRole(emp.role);
    setBasicSalary(emp.basic_salary.toString());
    setCommissionPercentage(emp.commission_percentage.toString());
    setEditVisible(true);
  };

  const handleCloseEditDialog = () => {
    setEditVisible(false);
    setSelectedEmp(null);
  };

  const handleSave = async () => {
    if (!selectedEmp || !name.trim()) return;

    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          name: name.trim(),
          phone: phone.trim() || null,
          role,
          basic_salary: parseFloat(basicSalary) || 0,
          commission_percentage: parseFloat(commissionPercentage) || 0,
        })
        .eq('id', selectedEmp.id);

      if (error) throw error;
      handleCloseEditDialog();
      fetchEmployees();
    } catch (err) {
      console.error('Error updating employee:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenAddDialog = () => {
    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setNewPhone('');
    setNewRole('employee');
    setNewBasicSalary('2500000');
    setNewCommission('10');
    setAddVisible(true);
  };

  const handleAddEmployee = async () => {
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
      const { data: authData, error: authError } = await supabaseAdmin.auth.signUp({
        email: newEmail.trim(),
        password: newPassword,
        options: {
          data: {
            name: newName.trim(),
            role: newRole,
          },
        },
      });

      if (authError) throw authError;
      if (!authData.user) throw new Error('Gagal membuat akun');

      const { error: profileError } = await supabase
        .from('profiles')
        .update({
          outlet_id: user.outlet_id,
          phone: newPhone.trim() || null,
          basic_salary: parseFloat(newBasicSalary) || 0,
          commission_percentage: parseFloat(newCommission) || 0,
        })
        .eq('id', authData.user.id);

      if (profileError) throw profileError;

      setAddVisible(false);
      fetchEmployees();
      Alert.alert('Berhasil', `Karyawan "${newName.trim()}" berhasil ditambahkan.\n\nEmail: ${newEmail.trim()}\nKata Sandi: ${newPassword}`);
    } catch (err: any) {
      Alert.alert('Gagal', err.message || 'Gagal menambah karyawan');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveFromOutlet = async (id: string) => {
    Alert.alert(
      'Konfirmasi Hapus Karyawan',
      'Apakah Anda yakin ingin memutuskan tautan outlet karyawan ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('profiles')
                .update({ outlet_id: null })
                .eq('id', id);

              if (error) throw error;
              fetchEmployees();
            } catch (err) {
              console.error('Error removing employee:', err);
            }
          },
        },
      ]
    );
  };

  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Kelola Karyawan
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={employees}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <List.Item
              title={item.name}
              description={`Peran: ${item.role === 'cashier' ? 'Kasir' : 'Karyawan (Stylist)'}\nGaji Pokok: ${formatRupiah(item.basic_salary)} | Komisi: ${item.commission_percentage}%`}
              descriptionNumberOfLines={2}
              left={props => (
                <List.Icon
                  {...props}
                  icon={item.role === 'cashier' ? 'cash-register' : 'content-cut'}
                  color={item.role === 'cashier' ? '#43a047' : '#5e35b1'}
                />
              )}
              right={() => (
                <View style={styles.actionRow}>
                  <IconButton icon="pencil" size={20} onPress={() => handleOpenEditDialog(item)} />
                  <IconButton
                    icon="account-minus"
                    iconColor={theme.colors.error}
                    size={20}
                    onPress={() => handleRemoveFromOutlet(item.id)}
                  />
                </View>
              )}
              style={styles.listItem}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>Tidak ada karyawan lain di outlet ini.</Text>
              <Text style={styles.emptySubtext}>Klik + untuk menambahkan karyawan baru.</Text>
            </View>
          }
        />
      )}

      {/* Edit Dialog */}
      <Portal>
        <Dialog visible={editVisible} onDismiss={handleCloseEditDialog}>
          <Dialog.Title>Edit Karyawan & Gaji</Dialog.Title>
          <Dialog.Content>
            <TextInput label="Nama Lengkap" value={name} onChangeText={setName} mode="outlined" style={styles.input} />
            <TextInput label="Nomor HP" value={phone} onChangeText={setPhone} mode="outlined" keyboardType="phone-pad" style={styles.input} />
            <Text variant="titleSmall" style={styles.label}>Peran Akun:</Text>
            <RadioButton.Group onValueChange={value => setRole(value as UserRole)} value={role}>
              <View style={styles.radioRow}>
                <View style={styles.radioOption}>
                  <RadioButton value="employee" />
                  <Text>Stylist/Barber</Text>
                </View>
                <View style={styles.radioOption}>
                  <RadioButton value="cashier" />
                  <Text>Kasir</Text>
                </View>
              </View>
            </RadioButton.Group>
            <TextInput label="Gaji Pokok (Rp)" value={basicSalary} onChangeText={setBasicSalary} mode="outlined" keyboardType="numeric" style={styles.input} />
            <TextInput label="Persentase Komisi Default (%)" value={commissionPercentage} onChangeText={setCommissionPercentage} mode="outlined" keyboardType="numeric" style={styles.input} />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleCloseEditDialog} disabled={saving}>Batal</Button>
            <Button onPress={handleSave} loading={saving} disabled={saving || !name.trim()}>Simpan</Button>
          </Dialog.Actions>
        </Dialog>

        {/* Add Dialog */}
        <Dialog visible={addVisible} onDismiss={() => setAddVisible(false)}>
          <Dialog.Title>Tambah Karyawan Baru</Dialog.Title>
          <Dialog.Content>
            <TextInput label="Nama Lengkap *" value={newName} onChangeText={setNewName} mode="outlined" style={styles.input} />
            <TextInput label="Email *" value={newEmail} onChangeText={setNewEmail} mode="outlined" keyboardType="email-address" autoCapitalize="none" style={styles.input} />
            <TextInput label="Kata Sandi *" value={newPassword} onChangeText={setNewPassword} mode="outlined" secureTextEntry style={styles.input} />
            <TextInput label="Nomor HP" value={newPhone} onChangeText={setNewPhone} mode="outlined" keyboardType="phone-pad" style={styles.input} />
            <Text variant="titleSmall" style={styles.label}>Peran:</Text>
            <RadioButton.Group onValueChange={value => setNewRole(value as UserRole)} value={newRole}>
              <View style={styles.radioRow}>
                <View style={styles.radioOption}>
                  <RadioButton value="employee" />
                  <Text>Stylist/Barber</Text>
                </View>
                <View style={styles.radioOption}>
                  <RadioButton value="cashier" />
                  <Text>Kasir</Text>
                </View>
              </View>
            </RadioButton.Group>
            <TextInput label="Gaji Pokok (Rp)" value={newBasicSalary} onChangeText={setNewBasicSalary} mode="outlined" keyboardType="numeric" style={styles.input} />
            <TextInput label="Komisi Default (%)" value={newCommission} onChangeText={setNewCommission} mode="outlined" keyboardType="numeric" style={styles.input} />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAddVisible(false)} disabled={saving}>Batal</Button>
            <Button onPress={handleAddEmployee} loading={saving} disabled={saving || !newName.trim() || !newEmail.trim() || !newPassword.trim()}>Tambah</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <FAB icon="plus" style={styles.fab} onPress={handleOpenAddDialog} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F7FA' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: { fontWeight: 'bold', marginLeft: 10 },
  listContainer: { padding: 10, paddingBottom: 100 },
  listItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  actionRow: { flexDirection: 'row' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyContainer: { padding: 40, alignItems: 'center' },
  emptyText: { color: '#888', textAlign: 'center', fontSize: 14 },
  emptySubtext: { color: '#aaa', textAlign: 'center', fontSize: 12, marginTop: 4 },
  input: { marginBottom: 10 },
  label: { fontWeight: '600', marginTop: 10, marginBottom: 5 },
  radioRow: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 10 },
  radioOption: { flexDirection: 'row', alignItems: 'center' },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 36,
    backgroundColor: COLORS.accent,
  },
});
