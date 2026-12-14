import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { View, Alert, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../../config/supabase';
import { useAuth } from '../../context/AuthContext';
import { useAppTheme } from '../../context/ThemeContext';
import { TYPE, FONTS } from '../../constants/typography';
import { formatRupiah } from '../../constants/theme';
import { Customer, TargetGender, PromoVoucher } from '../../types';
import { ListScreenShell, EmptyState, Sheet, FormField, SkeletonRows } from '../../components';
import { catalogMetaService, getGenderMeta } from '../../services/catalogMetaService';
import { promoService } from '../../services/promoService';

const isNewCustomer = (createdAt: string): boolean => {
  const created = new Date(createdAt);
  const oneMonthAgo = new Date();
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
  return created >= oneMonthAgo;
};

export const ManageCustomers: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { colors } = useAppTheme();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [promos, setPromos] = useState<PromoVoucher[]>([]);
  const [loading, setLoading] = useState(false);
  const [chip, setChip] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState<TargetGender>('male');
  const [loyaltyPoints, setLoyaltyPoints] = useState('50');
  const [tier, setTier] = useState('Bronze');
  const [haircutNotes, setHaircutNotes] = useState('');
  const [memberCode, setMemberCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [custHistory, setCustHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Promo Voucher modal state
  const [promoFormOpen, setPromoFormOpen] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'nominal'>('percent');
  const [promoValue, setPromoValue] = useState('15');
  const [promoMinOrder, setPromoMinOrder] = useState('50000');
  const [promoGender, setPromoGender] = useState<TargetGender>('unisex');

  const fetchCustomers = useCallback(async () => {
    if (!user?.outlet_id) return;
    setLoading(true);
    try {
      const [{ data, error }, loadedPromos] = await Promise.all([
        supabase
          .from('customers')
          .select('*')
          .eq('outlet_id', user.outlet_id)
          .order('created_at', { ascending: false }),
        promoService.list(user.outlet_id),
      ]);

      if (error) throw error;
      const enriched = await catalogMetaService.enrichCustomers(
        user.outlet_id,
        (data as Customer[]) || []
      );
      setCustomers(enriched);
      setPromos(loadedPromos);
      // Promo versi lama hanya tersimpan di perangkat pemilik: unggah sekali ke server.
      if (user.role === 'owner' && (await promoService.uploadLegacyLocal(user.outlet_id, loadedPromos))) {
        setPromos(await promoService.list(user.outlet_id));
      }
    } catch {
      Alert.alert('Gagal', 'Tidak dapat memuat data pelanggan.');
    } finally {
      setLoading(false);
    }
  }, [user?.outlet_id]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const counts = useMemo(() => {
    const male = customers.filter((c) => c.gender === 'male').length;
    const female = customers.filter((c) => c.gender === 'female').length;
    return {
      all: customers.length,
      male,
      female,
      promos: promos.length,
    };
  }, [customers, promos]);

  const filteredCustomers = useMemo(() => {
    if (chip === 'male') return customers.filter((c) => c.gender === 'male');
    if (chip === 'female') return customers.filter((c) => c.gender === 'female');
    if (chip === 'vip') return customers.filter((c) => (c.loyalty_points || 0) >= 100 || c.tier === 'VIP' || c.tier === 'Gold');
    return customers;
  }, [customers, chip]);

  const openForm = async (cust?: Customer) => {
    if (cust) {
      setEditId(cust.id);
      setName(cust.name);
      setPhone(cust.phone || '');
      setEmail(cust.email || '');
      setGender(cust.gender || 'male');
      setLoyaltyPoints(String(cust.loyalty_points ?? 50));
      setTier(cust.tier || 'Bronze');
      setHaircutNotes(cust.haircut_notes || '');
      setMemberCode(cust.member_card_id || cust.member_code || '');
      setCustHistory([]);
      setFormOpen(true);
      setLoadingHistory(true);
      try {
        const { data: txData } = await supabase
          .from('transactions')
          .select('id, created_at, total_amount, payment_method, transaction_items(quantity, price, product_service:products_services(name), employee:profiles(name))')
          .eq('customer_id', cust.id)
          .eq('status', 'success')
          .order('created_at', { ascending: false })
          .limit(15);
        setCustHistory(txData || []);
      } catch {
        setCustHistory([]);
      } finally {
        setLoadingHistory(false);
      }
    } else {
      setEditId(null);
      setName('');
      setPhone('');
      setEmail('');
      setGender(chip === 'female' ? 'female' : 'male');
      setLoyaltyPoints('50');
      setTier('Bronze');
      setHaircutNotes('');
      setMemberCode(`MBR-${Math.floor(1000 + Math.random() * 9000)}`);
      setCustHistory([]);
      setFormOpen(true);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !user?.outlet_id) return;

    setSaving(true);
    try {
      const basePayload = {
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        haircut_notes: haircutNotes.trim() || null,
        member_card_id: memberCode.trim() || null,
        outlet_id: user.outlet_id,
      };
      const extPayload = {
        ...basePayload,
        gender,
        loyalty_points: parseInt(loyaltyPoints, 10) || 0,
        tier,
      };

      let savedId = editId;
      if (editId) {
        const { error } = await supabase.from('customers').update(extPayload).eq('id', editId);
        if (error) {
          const { error: fbErr } = await supabase.from('customers').update(basePayload).eq('id', editId);
          if (fbErr) throw fbErr;
        }
      } else {
        const { data: ins, error } = await supabase
          .from('customers')
          .insert(extPayload)
          .select('id')
          .single();
        if (error) {
          const { data: fbIns, error: fbErr } = await supabase
            .from('customers')
            .insert(basePayload)
            .select('id')
            .single();
          if (fbErr) throw fbErr;
          savedId = fbIns?.id || null;
        } else {
          savedId = ins?.id || null;
        }
      }

      if (savedId) {
        await catalogMetaService.saveCustomerMeta(user.outlet_id, savedId, {
          gender,
          loyalty_points: parseInt(loyaltyPoints, 10) || 0,
          tier,
        });
      }

      setFormOpen(false);
      fetchCustomers();
    } catch {
      Alert.alert('Gagal', 'Tidak dapat menyimpan data pelanggan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePromo = async () => {
    if (!promoCode.trim() || !promoTitle.trim() || !user?.outlet_id) return;
    const value = parseFloat(promoValue) || 0;
    if (value <= 0 || (promoType === 'percent' && value > 100)) {
      Alert.alert('Promo', promoType === 'percent' ? 'Isi persen diskon antara 1 dan 100.' : 'Isi nominal diskon lebih dari 0.');
      return;
    }
    const newPromo = {
      outlet_id: user.outlet_id,
      code: promoCode.trim().toUpperCase(),
      title: promoTitle.trim(),
      description: promoDesc.trim() || null,
      discount_type: promoType,
      discount_value: value,
      min_order: parseFloat(promoMinOrder) || 0,
      max_discount: null,
      target_gender: promoGender,
      is_active: true,
    };
    const error = await promoService.save(newPromo);
    if (error) {
      Alert.alert('Promo tidak tersimpan', error);
      return;
    }
    setPromos(await promoService.list(user.outlet_id));
    setPromoFormOpen(false);
  };

  const handleDeletePromo = async (id: string) => {
    if (!user?.outlet_id) return;
    const error = await promoService.remove(id);
    if (error) {
      Alert.alert('Promo tidak terhapus', error);
      return;
    }
    setPromos(await promoService.list(user.outlet_id));
  };

  const handleDelete = (id: string) => {
    Alert.alert('Konfirmasi Hapus', 'Apakah Anda yakin ingin menghapus pelanggan ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('customers').delete().eq('id', id);
            if (error) throw error;
            fetchCustomers();
          } catch {
            Alert.alert('Gagal', 'Tidak dapat menghapus pelanggan.');
          }
        },
      },
    ]);
  };

  const getInitials = (n: string) =>
    n
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

  return (
    <>
      <ListScreenShell
        title="Pelanggan, Member & Promo"
        subtitle={`${counts.all} member terdaftar • ${counts.promos} voucher aktif`}
        stats={[
          { label: 'Member Pria', value: String(counts.male) },
          { label: 'Member Wanita', value: String(counts.female) },
          { label: 'Voucher Promo', value: String(counts.promos) },
        ]}
        chips={[
          { label: `Semua (${counts.all})`, value: 'all' },
          { label: `👨 Pria (${counts.male})`, value: 'male' },
          { label: `👩 Wanita (${counts.female})`, value: 'female' },
          { label: '🌟 VIP & Loyalty', value: 'vip' },
          { label: `🎟️ Voucher Promo (${counts.promos})`, value: 'promos' },
        ]}
        activeChip={chip}
        onChipPress={setChip}
        onAdd={() => {
          if (chip === 'promos') {
            setPromoCode('');
            setPromoTitle('');
            setPromoDesc('');
            setPromoType('percent');
            setPromoValue('15');
            setPromoMinOrder('50000');
            setPromoGender('unisex');
            setPromoFormOpen(true);
          } else {
            openForm();
          }
        }}
        onRefresh={fetchCustomers}
        refreshing={loading}
      >
        {loading ? (
          <SkeletonRows rows={4} />
        ) : chip === 'promos' ? (
          promos.map((pr) => {
            const gMeta = getGenderMeta(pr.target_gender);
            return (
              <View
                key={pr.id}
                style={[
                  styles.promoCard,
                  { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                ]}
              >
                <View style={[styles.promoTicketBadge, { backgroundColor: colors.accentLight }]}>
                  <MaterialCommunityIcons name="ticket-percent-outline" size={24} color={colors.accent} />
                  <Text style={{ fontSize: 12, fontFamily: FONTS.monoSemiBold, color: colors.accent, marginTop: 2 }}>
                    {pr.code}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[TYPE.cardTitle, { color: colors.text }]}>{pr.title}</Text>
                    <View style={{ backgroundColor: gMeta.bg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: gMeta.color }}>
                        {gMeta.shortLabel}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                    {pr.description ||
                      `Diskon ${
                        pr.discount_type === 'percent' ? pr.discount_value + '%' : formatRupiah(pr.discount_value)
                      } • Min. belanja ${formatRupiah(pr.min_order)}`}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => handleDeletePromo(pr.id)}>
                  <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.error} />
                </TouchableOpacity>
              </View>
            );
          })
        ) : filteredCustomers.length === 0 ? (
          <EmptyState
            icon="account-search"
            message="Belum ada pelanggan di segmen ini. Ketuk + untuk menambahkan."
          />
        ) : (
          filteredCustomers.map((item) => {
            const gMeta = getGenderMeta(item.gender);
            const memId = item.member_card_id || item.member_code;
            const pts = item.loyalty_points ?? 50;
            const tierLabel = item.tier || (pts >= 250 ? 'Gold' : pts >= 100 ? 'Silver' : 'Bronze');

            return (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.78}
                onPress={() => openForm(item)}
                style={[
                  styles.custCard,
                  { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                ]}
              >
                <View style={[styles.avatarCircle, { backgroundColor: gMeta.bg }]}>
                  <Text style={{ fontSize: 14, fontFamily: FONTS.sansBold, color: gMeta.color }}>
                    {getInitials(item.name)}
                  </Text>
                </View>

                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={[TYPE.cardTitle, { color: colors.text }]}>{item.name}</Text>
                    <View style={{ backgroundColor: gMeta.bg, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: gMeta.color }}>
                        {gMeta.shortLabel}
                      </Text>
                    </View>
                    <View style={{ backgroundColor: colors.accentLight, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ fontSize: 10, fontFamily: FONTS.sansBold, color: colors.accent }}>
                        ★ {tierLabel} · {pts} Poin
                      </Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 3 }}>
                    {memId ? `ID: ${memId} · ` : ''}
                    {item.phone || 'Tanpa No. HP'}
                  </Text>

                  {item.haircut_notes ? (
                    <Text
                      style={{
                        fontSize: 11,
                        color: colors.text,
                        backgroundColor: colors.fill,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 6,
                        marginTop: 5,
                      }}
                      numberOfLines={1}
                    >
                      ✂️ Formula: {item.haircut_notes}
                    </Text>
                  ) : null}
                </View>

                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textLight} />
              </TouchableOpacity>
            );
          })
        )}
      </ListScreenShell>

      {/* Form Pelanggan */}
      <Sheet
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        title={editId ? 'Profil & Loyalty Pelanggan' : 'Tambah Member Pelanggan'}
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
              }}
              onPress={() => setFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                flex: 1.6,
                backgroundColor: colors.accent,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
              }}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Member</Text>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <FormField label="NAMA LENGKAP PELANGGAN" value={name} onChangeText={setName} placeholder="Nama pelanggan" />

        <FormField
          label="SEGMEN GENDER PELANGGAN"
          type="seg"
          value={gender}
          options={[
            { label: '👨 Pria (Gentlemen)', value: 'male' },
            { label: '👩 Wanita (Ladies)', value: 'female' },
            { label: '👦 Anak', value: 'kids' },
          ]}
          onSelect={(v) => setGender(v as TargetGender)}
        />

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField label="NOMOR WHATSAPP" value={phone} onChangeText={setPhone} placeholder="08xxxxxxxxxx" />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="KODE MEMBER"
              value={memberCode}
              onChangeText={setMemberCode}
              placeholder="MBR-001"
            />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField
              label="POIN LOYALTY"
              type="num"
              value={loyaltyPoints}
              onChangeText={setLoyaltyPoints}
              placeholder="50"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="LEVEL MEMBER"
              type="chips"
              value={tier}
              options={[
                { label: 'Bronze', value: 'Bronze' },
                { label: 'Silver', value: 'Silver' },
                { label: 'Gold', value: 'Gold' },
                { label: 'VIP', value: 'VIP' },
              ]}
              onSelect={setTier}
            />
          </View>
        </View>

        <FormField
          label="CATATAN FORMULA & GAYA RAMBUT FAVORIT"
          value={haircutNotes}
          onChangeText={setHaircutNotes}
          placeholder="Contoh: Taper Fade 1.5 samping, atas tekstur / Coloring Ash Brown nomor 7.1"
          multiline
        />

        {editId ? (
          <>
            <View style={{ borderTopWidth: 1, borderTopColor: colors.divider, marginTop: 6, paddingTop: 14, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={[TYPE.overline, { color: colors.textSecondary }]}>
                  RIWAYAT KUNJUNGAN ({custHistory.length} TRANSAKSI)
                </Text>
                <Text style={[TYPE.monoSm, { color: colors.accent }]}>
                  Total: {formatRupiah(custHistory.reduce((s, t) => s + Number(t.total_amount || 0), 0))}
                </Text>
              </View>
              {loadingHistory ? (
                <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: 12 }} />
              ) : custHistory.length === 0 ? (
                <Text style={[TYPE.bodyMuted, { color: colors.textLight, paddingVertical: 8 }]}>
                  Belum ada riwayat transaksi tercatat untuk pelanggan ini.
                </Text>
              ) : (
                custHistory.map((tx: any) => {
                  const itemsDesc = (tx.transaction_items || [])
                    .map((it: any) => `${it.product_service?.name || 'Item'} (x${it.quantity})`)
                    .join(', ');
                  return (
                    <View
                      key={tx.id}
                      style={{
                        backgroundColor: colors.fill,
                        borderRadius: 12,
                        padding: 10,
                        marginBottom: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={[TYPE.monoXs, { color: colors.textSecondary }]}>
                          {new Date(tx.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </Text>
                        <Text style={[{ fontFamily: FONTS.monoSemiBold, fontSize: 12 }, { color: colors.numberInk }]}>
                          {formatRupiah(tx.total_amount)}
                        </Text>
                      </View>
                      <Text style={[TYPE.label, { color: colors.text, marginTop: 3 }]} numberOfLines={2}>
                        {itemsDesc || 'Transaksi POS'}
                      </Text>
                    </View>
                  );
                })
              )}
            </View>

            <TouchableOpacity
              style={{
                marginTop: 8,
                paddingVertical: 14,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.error,
                alignItems: 'center',
              }}
              onPress={() => {
                setFormOpen(false);
                handleDelete(editId);
              }}
            >
              <Text style={[TYPE.body, { color: colors.error }]}>Hapus Pelanggan</Text>
            </TouchableOpacity>
          </>
        ) : null}
      </Sheet>

      {/* Form Tambah Voucher Promo */}
      <Sheet
        visible={promoFormOpen}
        onClose={() => setPromoFormOpen(false)}
        title="Buat Voucher Promo Baru"
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
              }}
              onPress={() => setPromoFormOpen(false)}
            >
              <Text style={[TYPE.body, { color: colors.text }]}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{
                flex: 1.6,
                backgroundColor: colors.accent,
                borderRadius: 14,
                paddingVertical: 15,
                alignItems: 'center',
              }}
              onPress={handleSavePromo}
            >
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Simpan Voucher</Text>
            </TouchableOpacity>
          </View>
        }
      >
        <FormField
          label="KODE VOUCHER (UNIK)"
          value={promoCode}
          onChangeText={(v) => setPromoCode(v.toUpperCase())}
          placeholder="Contoh: GENTLE20 / LADIESGLOW"
        />
        <FormField
          label="JUDUL PROMO"
          value={promoTitle}
          onChangeText={setPromoTitle}
          placeholder="Contoh: Diskon 20% Perawatan Wanita"
        />
        <FormField
          label="SEGMEN TARGET"
          type="seg"
          value={promoGender}
          options={[
            { label: '✨ Semua', value: 'unisex' },
            { label: '👨 Pria', value: 'male' },
            { label: '👩 Wanita', value: 'female' },
          ]}
          onSelect={(v) => setPromoGender(v as TargetGender)}
        />
        <FormField
          label="TIPE POTONGAN"
          type="seg"
          value={promoType}
          options={[
            { label: 'Persentase (%)', value: 'percent' },
            { label: 'Nominal (Rp)', value: 'nominal' },
          ]}
          onSelect={(v) => setPromoType(v as 'percent' | 'nominal')}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormField
              label={promoType === 'percent' ? 'BESAR DISKON (%)' : 'NOMINAL DISKON (RP)'}
              type="num"
              value={promoValue}
              onChangeText={setPromoValue}
              placeholder="15"
            />
          </View>
          <View style={{ flex: 1 }}>
            <FormField
              label="MINIMAL TRANSAKSI (RP)"
              type="num"
              value={promoMinOrder}
              onChangeText={setPromoMinOrder}
              placeholder="50000"
            />
          </View>
        </View>
      </Sheet>
    </>
  );
};

const styles = StyleSheet.create({
  custCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    gap: 12,
  },
  promoTicketBadge: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 88,
  },
});
