import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList, ScrollView, Alert } from 'react-native';
import {
  Text,
  Button,
  Card,
  List,
  IconButton,
  TextInput,
  ActivityIndicator,
  useTheme,
  Portal,
  Dialog,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { Expense, ExpenseCategory } from '../../types';

export const RecordExpenseScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  // Data States
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(false);

  // Form States
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCat, setSelectedCat] = useState<ExpenseCategory | null>(null);
  const [saving, setSaving] = useState(false);

  // Modal Picker
  const [catPickerVisible, setCatPickerVisible] = useState(false);

  const fetchData = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const today = new Date().toISOString().split('T')[0];

      // 1. Ambil Kategori Pengeluaran
      const { data: catData, error: catErr } = await supabase
        .from('expense_categories')
        .select('*')
        .eq('outlet_id', user.outlet_id);

      if (catErr) throw catErr;
      setCategories((catData as ExpenseCategory[]) || []);

      // 2. Ambil Riwayat Pengeluaran Hari Ini
      const { data: expData, error: expErr } = await supabase
        .from('expenses')
        .select('*, category:expense_categories(*)')
        .eq('outlet_id', user.outlet_id)
        .eq('expense_date', today)
        .order('created_at', { ascending: false });

      if (expErr) throw expErr;
      setExpenses((expData as Expense[]) || []);
    } catch (err) {
      console.error('Error fetching expenses:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  const handleSave = async () => {
    if (!amount || !selectedCat || !user?.outlet_id) {
      Alert.alert('Perhatian', 'Harap isi jumlah nominal dan pilih kategori pengeluaran.');
      return;
    }

    setSaving(true);
    try {
      const today = new Date().toISOString().split('T')[0];

      const { error } = await supabase.from('expenses').insert({
        outlet_id: user.outlet_id,
        category_id: selectedCat.id,
        amount: parseFloat(amount) || 0,
        description: description.trim() || null,
        cashier_id: user.id,
        expense_date: today,
      });

      if (error) throw error;

      Alert.alert('Sukses', 'Pengeluaran berhasil dicatat.');
      setAmount('');
      setDescription('');
      setSelectedCat(null);
      fetchData();
    } catch (err) {
      console.error('Error saving expense:', err);
      Alert.alert('Gagal', 'Tidak dapat mencatat pengeluaran.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    Alert.alert('Konfirmasi Hapus', 'Apakah Anda yakin ingin menghapus catatan pengeluaran ini?', [
      { text: 'Tidak' },
      {
        text: 'Ya, Hapus',
        onPress: async () => {
          try {
            const { error } = await supabase.from('expenses').delete().eq('id', id);
            if (error) throw error;
            fetchData();
          } catch (err) {
            console.error('Error deleting expense:', err);
          }
        },
      },
    ]);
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
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Catat Pengeluaran Kasir
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <Card style={[styles.formCard, { backgroundColor: colors.surface }]}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.cardTitle}>
                Form Catat Pengeluaran
              </Text>

              {/* Picker Kategori Pengeluaran */}
              <Button
                mode="outlined"
                onPress={() => setCatPickerVisible(true)}
                style={styles.pickerButton}
                icon="tag"
              >
                Kategori: {selectedCat ? selectedCat.name : 'Pilih Kategori *'}
              </Button>

              <TextInput
                label="Nominal Pengeluaran (Rp) *"
                value={amount}
                onChangeText={setAmount}
                mode="outlined"
                keyboardType="numeric"
                style={styles.input}
              />

              <TextInput
                label="Keterangan / Catatan"
                value={description}
                onChangeText={setDescription}
                mode="outlined"
                multiline
                numberOfLines={2}
                style={styles.input}
              />

              <Button
                mode="contained"
                onPress={handleSave}
                loading={saving}
                disabled={saving}
                style={styles.saveBtn}
                buttonColor="#e53935"
              >
                Simpan Pengeluaran
              </Button>
            </Card.Content>
          </Card>

          {/* RIWAYAT PENGELUARAN HARI INI */}
          <Text variant="titleMedium" style={[styles.sectionTitle, { color: colors.text }]}>
            Pengeluaran Hari Ini
          </Text>
          <FlatList
            scrollEnabled={false}
            data={expenses}
            keyExtractor={item => item.id}
            renderItem={({ item }) => (
              <List.Item
                title={item.category?.name || 'Tanpa Kategori'}
                description={`${formatRupiah(item.amount)} | Ket: ${item.description || '-'}`}
                left={props => <List.Icon {...props} icon="currency-usd-off" color="#e53935" />}
                right={() => (
                  <IconButton
                    icon="delete"
                    iconColor={theme.colors.error}
                    size={20}
                    onPress={() => handleDelete(item.id)}
                  />
                )}
                style={[styles.historyItem, { backgroundColor: colors.surface }]}
              />
            )}
            ListEmptyComponent={
              <View style={{ padding: 20, alignItems: 'center' }}>
                <Text style={{ color: colors.textLight, fontSize: 12 }}>Belum ada pengeluaran hari ini.</Text>
              </View>
            }
          />
        </ScrollView>
      )}

      {/* PORTAL DIALOGS */}
      <Portal>
        <Dialog visible={catPickerVisible} onDismiss={() => setCatPickerVisible(false)}>
          <Dialog.Title>Pilih Kategori Pengeluaran</Dialog.Title>
          <Dialog.Content>
            <ScrollView style={{ maxHeight: 200 }}>
              {categories.map(cat => (
                <List.Item
                  key={cat.id}
                  title={cat.name}
                  onPress={() => {
                    setSelectedCat(cat);
                    setCatPickerVisible(false);
                  }}
                />
              ))}
              {categories.length === 0 && (
                <Text style={{ color: colors.textLight, textAlign: 'center', padding: 15 }}>
                  Belum ada kategori pengeluaran terdaftar. Tambahkan di menu Owner.
                </Text>
              )}
            </ScrollView>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCatPickerVisible(false)}>Tutup</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontWeight: 'bold',
    marginLeft: 10,
  },
  scrollContainer: {
    padding: 15,
  },
  formCard: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    elevation: 3,
    marginBottom: 20,
  },
  cardTitle: {
    fontWeight: 'bold',
    marginBottom: 15,
  },
  pickerButton: {
    marginBottom: 12,
    borderRadius: 4,
  },
  input: {
    marginBottom: 12,
  },
  saveBtn: {
    marginTop: 10,
    borderRadius: 8,
    paddingVertical: 4,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
  },
  historyItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
