import React, { useEffect, useState, useCallback } from 'react';
import { View, Alert, TouchableOpacity } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE } from '../../constants/typography';
import { ExpenseCategory } from '../../types';
import { ListScreenShell, ListRow, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';

export const ManageExpenseCategories: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();

  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchCategories = useCallback(async () => {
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
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat kategori pengeluaran.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const openForm = (cat?: ExpenseCategory) => {
    if (cat) {
      setEditId(cat.id);
      setName(cat.name);
    } else {
      setEditId(null);
      setName('');
    }
    setFormOpen(true);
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
      setFormOpen(false);
      fetchCategories();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan kategori.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (id: string) => {
    Alert.alert('Hapus Kategori', 'Yakin ingin menghapus kategori ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('expense_categories').delete().eq('id', id);
            if (error) throw error;
            fetchCategories();
          } catch {
            Alert.alert('Gagal', 'Tidak dapat menghapus kategori.');
          }
        },
      },
    ]);
  };

  return (
    <ListScreenShell
      title="Kategori Pengeluaran"
      subtitle={`${categories.length} kategori`}
      stats={[
        { label: 'Kategori', value: String(categories.length) },
        { label: 'Terpakai bulan ini', value: '0' },
      ]}
      onAdd={() => openForm()}
      onRefresh={fetchCategories}
      refreshing={loading}
    >
      {loading ? (
        <SkeletonRows rows={3} />
      ) : categories.length === 0 ? (
        <EmptyState icon="label-multiple-outline" message="Belum ada kategori pengeluaran" />
      ) : (
        categories.map((cat) => (
          <ListRow
            key={cat.id}
            icon="label-multiple-outline"
            title={cat.name}
            meta=""
            onPress={() => openForm(cat)}
          />
        ))
      )}

      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title={editId ? 'Ubah Kategori Pengeluaran' : 'Tambah Kategori Pengeluaran'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 15, alignItems: 'center' }}
              onPress={() => setFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1.6, backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 15, alignItems: 'center', opacity: saving ? 0.7 : 1 }}
              onPress={handleSave}
              disabled={saving || !name.trim()}
            >
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan</Text>}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField label="NAMA KATEGORI" value={name} onChangeText={setName} placeholder="Contoh: Listrik, Sewa" />
        {editId && (
          <TouchableOpacity onPress={() => { setFormOpen(false); handleDelete(editId); }} style={{ marginTop: 8 }}>
            <Text style={[TYPE.body, { color: colors.error, textAlign: 'center' }]}>Hapus kategori ini</Text>
          </TouchableOpacity>
        )}
      </Sheet>
    </ListScreenShell>
  );
};
