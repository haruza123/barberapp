import React, { useEffect, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Text,
  Button,
  FAB,
  Dialog,
  Portal,
  TextInput,
  List,
  IconButton,
  ActivityIndicator,
  useTheme,
} from 'react-native-paper';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { COLORS } from '../../constants/theme';
import { ExpenseCategory } from '../../types';

export const ManageExpenseCategories: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const theme = useTheme();
  const { colors } = useAppTheme();

  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(false);

  // Dialog States
  const [visible, setVisible] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchCategories = async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('expense_categories')
        .select('*')
        .eq('outlet_id', user.outlet_id)
        .order('name');

      if (error) throw error;
      setCategories((data as ExpenseCategory[]) || []);
    } catch (err) {
      console.error('Error fetching expense categories:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, [user]);

  const handleOpenDialog = (cat?: ExpenseCategory) => {
    if (cat) {
      setEditId(cat.id);
      setName(cat.name);
    } else {
      setEditId(null);
      setName('');
    }
    setVisible(true);
  };

  const handleCloseDialog = () => {
    setVisible(false);
    setEditId(null);
  };

  const handleSave = async () => {
    if (!name.trim() || !user?.outlet_id) return;

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        outlet_id: user.outlet_id,
      };

      if (editId) {
        const { error } = await supabase
          .from('expense_categories')
          .update(payload)
          .eq('id', editId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('expense_categories').insert(payload);
        if (error) throw error;
      }
      handleCloseDialog();
      fetchCategories();
    } catch (err) {
      console.error('Error saving expense category:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const { error } = await supabase.from('expense_categories').delete().eq('id', id);
      if (error) throw error;
      fetchCategories();
    } catch (err) {
      console.error('Error deleting expense category:', err);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <IconButton icon="arrow-left" size={24} onPress={() => navigation.goBack()} />
        <Text variant="titleLarge" style={[styles.headerTitle, { color: colors.text }]}>
          Kategori Pengeluaran
        </Text>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.centered} size="large" />
      ) : (
        <FlatList
          data={categories}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          renderItem={({ item }) => (
            <List.Item
              title={item.name}
              left={props => <List.Icon {...props} icon="tag" color="#e53935" />}
              right={() => (
                <View style={styles.actionRow}>
                  <IconButton icon="pencil" size={20} onPress={() => handleOpenDialog(item)} />
                  <IconButton
                    icon="delete"
                    iconColor={theme.colors.error}
                    size={20}
                    onPress={() => handleDelete(item.id)}
                  />
                </View>
              )}
              style={[styles.listItem, { backgroundColor: colors.surface }]}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Belum ada kategori pengeluaran. Klik + untuk menambahkan.</Text>
            </View>
          }
        />
      )}

      {/* dialog Portal */}
      <Portal>
        <Dialog visible={visible} onDismiss={handleCloseDialog}>
          <Dialog.Title>{editId ? 'Ubah Kategori Pengeluaran' : 'Tambah Kategori Pengeluaran Baru'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Nama Kategori Pengeluaran *"
              value={name}
              onChangeText={setName}
              mode="outlined"
              style={styles.input}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={handleCloseDialog} disabled={saving}>
              Batal
            </Button>
            <Button onPress={handleSave} loading={saving} disabled={saving || !name.trim()}>
              Simpan
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <FAB icon="plus" style={styles.fab} onPress={() => handleOpenDialog()} />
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
  listContainer: {
    padding: 10,
    paddingBottom: 80,
  },
  listItem: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    marginBottom: 8,
    elevation: 1,
  },
  actionRow: {
    flexDirection: 'row',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#888',
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    margin: 16,
    right: 0,
    bottom: 36,
    backgroundColor: COLORS.accent,
  },
  input: {
    marginBottom: 12,
  },
});
