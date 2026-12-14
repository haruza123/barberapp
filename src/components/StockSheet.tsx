import React, { useCallback, useEffect, useState } from 'react';
import { View, Alert, TouchableOpacity } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { formatRupiah } from '../constants/theme';
import { TYPE, FONTS } from '../constants/typography';
import { Sheet } from './Sheet';
import { FormField } from './FormField';
import {
  stockService,
  previewStock,
  STOCK_TYPE_LABELS,
  StockEntryType,
  StockMovement,
} from '../services/stockService';

interface StockSheetProps {
  visible: boolean;
  onClose: () => void;
  product: { id: string; name: string; stock: number } | null;
  /** Boleh mencatat mutasi; tanpa izin hanya riwayat yang tampil. */
  canEdit: boolean;
  onChanged: (newStock: number) => void;
}

const ENTRY_OPTIONS = [
  { label: 'Stok masuk', value: 'in' },
  { label: 'Koreksi', value: 'adjust' },
  { label: 'Opname', value: 'opname' },
];

const QTY_LABELS: Record<StockEntryType, string> = {
  in: 'JUMLAH MASUK',
  adjust: 'SELISIH (+ / -)',
  opname: 'HASIL HITUNG FISIK',
};

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
};

export const StockSheet: React.FC<StockSheetProps> = ({ visible, onClose, product, canEdit, onChanged }) => {
  const { colors } = useAppTheme();
  const [entryType, setEntryType] = useState<StockEntryType>('in');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [supplier, setSupplier] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [saving, setSaving] = useState(false);
  const [current, setCurrent] = useState(0);
  const [history, setHistory] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const productId = product?.id;

  const loadHistory = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setHistoryError('');
    try {
      setHistory(await stockService.history(productId));
    } catch (err: any) {
      setHistoryError(err?.message || 'Riwayat stok tidak dapat dimuat.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    if (!visible || !product) return;
    setEntryType('in');
    setQty('');
    setReason('');
    setUnitCost('');
    setSupplier('');
    setInvoiceNo('');
    setCurrent(product.stock);
    setHistory([]);
    loadHistory();
    // Hanya saat lembar dibuka untuk produk lain; stok sesudahnya diikuti lewat `current`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, productId]);

  if (!product) return null;

  const parsedQty = /^-?\d+$/.test(qty.trim()) ? parseInt(qty.trim(), 10) : NaN;
  const entry = {
    type: entryType,
    qty: parsedQty,
    reason,
    unitCost: unitCost ? parseFloat(unitCost) || null : null,
    supplier,
    invoiceNo,
  };
  const preview = qty.trim() ? previewStock(current, entry) : null;

  const handleSave = async () => {
    const check = previewStock(current, entry);
    if ('error' in check) {
      Alert.alert('Periksa isian', check.error);
      return;
    }
    setSaving(true);
    try {
      const after = await stockService.adjust(product.id, entry);
      setCurrent(after);
      setQty('');
      setReason('');
      onChanged(after);
      loadHistory();
    } catch (err: any) {
      Alert.alert('Stok tidak tersimpan', err?.message || 'Coba lagi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={`Stok: ${product.name}`}>
      <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.fill, marginBottom: 16 }}>
        <Text style={[TYPE.overline, { color: colors.textSecondary }]}>STOK SAAT INI</Text>
        <Text style={[TYPE.h2, { color: colors.text, marginTop: 2 }]}>{current}</Text>
      </View>

      {canEdit && (
        <>
          <FormField
            label="JENIS MUTASI"
            type="seg"
            value={entryType}
            options={ENTRY_OPTIONS}
            onSelect={(v) => { setEntryType(v as StockEntryType); setQty(''); }}
          />
          <FormField
            label={QTY_LABELS[entryType]}
            type={entryType === 'adjust' ? 'text' : 'num'}
            value={qty}
            onChangeText={setQty}
            placeholder={entryType === 'adjust' ? '-2' : '0'}
          />
          {entryType === 'in' && (
            <>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <FormField label="HARGA MODAL / UNIT" type="money" value={unitCost} onChangeText={setUnitCost} placeholder="0" />
                </View>
                <View style={{ flex: 1 }}>
                  <FormField label="NOMOR NOTA" value={invoiceNo} onChangeText={setInvoiceNo} placeholder="Opsional" />
                </View>
              </View>
              <FormField label="SUPPLIER" value={supplier} onChangeText={setSupplier} placeholder="Opsional" />
            </>
          )}
          <FormField
            label={entryType === 'adjust' ? 'ALASAN (WAJIB)' : 'CATATAN'}
            value={reason}
            onChangeText={setReason}
            placeholder={entryType === 'adjust' ? 'Rusak, hilang, salah input' : 'Opsional'}
          />

          {preview && (
            <Text style={[TYPE.label, { color: 'error' in preview ? colors.error : colors.textSecondary, marginBottom: 10 }]}>
              {'error' in preview ? preview.error : `Stok menjadi ${preview.after} (${preview.after - current >= 0 ? '+' : ''}${preview.after - current})`}
            </Text>
          )}

          <TouchableOpacity
            style={{
              backgroundColor: colors.accent,
              borderRadius: 14,
              paddingVertical: 14,
              alignItems: 'center',
              opacity: saving || !qty.trim() ? 0.6 : 1,
              marginBottom: 20,
            }}
            onPress={handleSave}
            disabled={saving || !qty.trim()}
          >
            {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
              <Text style={[TYPE.body, { color: '#FFFFFF' }]}>Catat mutasi</Text>
            )}
          </TouchableOpacity>
        </>
      )}

      <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 6 }]}>RIWAYAT STOK</Text>
      {loading && history.length === 0 ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginVertical: 16 }} />
      ) : historyError ? (
        <Text style={[TYPE.label, { color: colors.error }]}>{historyError}</Text>
      ) : history.length === 0 ? (
        <Text style={[TYPE.label, { color: colors.textSecondary }]}>Belum ada mutasi.</Text>
      ) : (
        history.map((m) => {
          const detail = [
            m.reason,
            m.supplier && `Supplier ${m.supplier}`,
            m.invoice_no && `Nota ${m.invoice_no}`,
            m.unit_cost != null && `Modal ${formatRupiah(m.unit_cost)}`,
          ].filter(Boolean).join(' · ');
          return (
            <View key={m.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[TYPE.body, { color: colors.text, fontFamily: FONTS.sansSemiBold }]}>
                  {STOCK_TYPE_LABELS[m.type] || m.type}
                </Text>
                <Text style={[TYPE.monoBody, { color: m.qty_change < 0 ? colors.error : colors.successInk }]}>
                  {m.qty_change > 0 ? '+' : ''}{m.qty_change}
                </Text>
              </View>
              <Text style={[TYPE.monoXs, { color: colors.textSecondary, marginTop: 2 }]}>
                {m.qty_before} {'->'} {m.qty_after} · {formatWhen(m.created_at)}{m.actor_name ? ` · ${m.actor_name}` : ''}
              </Text>
              {!!detail && (
                <Text style={[TYPE.label, { color: colors.textSecondary, marginTop: 2 }]}>{detail}</Text>
              )}
            </View>
          );
        })
      )}
    </Sheet>
  );
};
