import React, { useContext, useState, useMemo } from 'react';
import { View, StyleSheet, TextInput as RNTextInput, TouchableOpacity, Platform, Modal } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE, FONTS } from '../constants/typography';
import { formatRupiah } from '../constants/theme';
import { SheetGridContext } from './Sheet';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DAYS_HEADER = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function toYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const DatePickerModal: React.FC<{
  visible: boolean;
  value: string;
  title?: string;
  onClose: () => void;
  onSelect: (ymd: string) => void;
}> = ({ visible, value, title = 'Pilih Tanggal', onClose, onSelect }) => {
  const { colors } = useAppTheme();
  const parsed = useMemo(() => {
    const parts = (value || '').split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    return new Date();
  }, [value, visible]);

  const [viewYear, setViewYear] = useState(parsed.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed.getMonth());

  React.useEffect(() => {
    if (visible) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [visible, parsed]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const changeMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setViewMonth(m);
    setViewYear(y);
  };

  const handlePickDay = (day: number) => {
    const ymd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    onSelect(ymd);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.calOverlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} activeOpacity={1} />
        <View style={[styles.calCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
          <View style={styles.calTopRow}>
            <Text style={[TYPE.h4, { color: colors.text }]}>{title}</Text>
            <TouchableOpacity onPress={onClose}>
              <MaterialCommunityIcons name="close" size={22} color={colors.textLight} />
            </TouchableOpacity>
          </View>

          {/* Month & Year Navigator */}
          <View style={[styles.calNavRow, { backgroundColor: colors.fill }]}>
            <TouchableOpacity onPress={() => changeMonth(-1)} style={styles.calNavBtn}>
              <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
            </TouchableOpacity>
            <Text style={[TYPE.cardTitle, { color: colors.text }]}>
              {MONTHS_SHORT[viewMonth]} {viewYear}
            </Text>
            <TouchableOpacity onPress={() => changeMonth(1)} style={styles.calNavBtn}>
              <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          {/* Days of Week Header */}
          <View style={styles.calGrid}>
            {DAYS_HEADER.map((dh) => (
              <View key={dh} style={styles.calCell}>
                <Text style={[TYPE.monoXs, { color: colors.textLight, fontWeight: '700' }]}>{dh}</Text>
              </View>
            ))}
            {calendarCells.map((day, idx) => {
              if (!day) return <View key={`empty-${idx}`} style={styles.calCell} />;
              const cellYMD = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isSelected = cellYMD === value;
              return (
                <TouchableOpacity
                  key={`day-${day}`}
                  style={[
                    styles.calCell,
                    styles.calDayBtn,
                    isSelected && { backgroundColor: colors.accent },
                  ]}
                  onPress={() => handlePickDay(day)}
                  activeOpacity={0.7}
                >
                  <Text style={[
                    TYPE.monoSm,
                    { color: isSelected ? '#FFFFFF' : colors.text, fontWeight: isSelected ? '700' : '500' },
                  ]}>
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Quick Shortcuts */}
          <View style={[styles.calFooter, { borderTopColor: colors.divider }]}>
            <TouchableOpacity
              style={[styles.calQuickBtn, { backgroundColor: colors.fill }]}
              onPress={() => { onSelect(toYMD(new Date())); onClose(); }}
            >
              <Text style={[TYPE.labelSemiBold, { color: colors.accent }]}>Hari Ini</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.calQuickBtn, { backgroundColor: colors.fill }]}
              onPress={() => {
                const now = new Date();
                onSelect(toYMD(new Date(now.getFullYear(), now.getMonth(), 1)));
                onClose();
              }}
            >
              <Text style={[TYPE.labelSemiBold, { color: colors.textSecondary }]}>Awal Bulan</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

export const DateBox: React.FC<{
  label: string;
  value: string;
  onChange: (ymd: string) => void;
}> = ({ label, value, onChange }) => {
  const { colors } = useAppTheme();
  const [open, setOpen] = useState(false);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.dateBox, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
        <Text style={[TYPE.label, { color: colors.textLight }]}>{label}</Text>
        <input
          type="date"
          value={value}
          onChange={(e: any) => onChange(e.target.value)}
          style={{
            border: 'none',
            background: 'transparent',
            color: colors.text,
            fontFamily: FONTS.mono,
            fontSize: 13,
            outline: 'none',
            width: '100%',
            padding: 0,
            marginTop: 2,
          }}
        />
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity
        style={[styles.dateBox, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}
        onPress={() => setOpen(true)}
        activeOpacity={0.7}
      >
        <Text style={[TYPE.label, { color: colors.textLight }]}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3 }}>
          <Text style={{ color: colors.text, fontFamily: FONTS.mono, fontSize: 13 }}>{value}</Text>
          <MaterialCommunityIcons name="calendar-month-outline" size={16} color={colors.accent} />
        </View>
      </TouchableOpacity>
      <DatePickerModal
        visible={open}
        value={value}
        title={`Pilih Tanggal (${label})`}
        onClose={() => setOpen(false)}
        onSelect={onChange}
      />
    </>
  );
};

type FieldType = 'text' | 'num' | 'money' | 'seg' | 'chips' | 'date';

interface SegOption {
  label: string;
  value: string;
}

interface FormFieldProps {
  label: string;
  type?: FieldType;
  value: string;
  onChangeText?: (text: string) => void;
  placeholder?: string;
  options?: SegOption[];
  onSelect?: (value: string) => void;
  multiline?: boolean;
  secure?: boolean;
  editable?: boolean;
  right?: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  type = 'text',
  value,
  onChangeText,
  placeholder,
  options,
  onSelect,
  multiline,
  secure,
  editable,
  right,
}) => {
  const { colors } = useAppTheme();
  const [hideText, setHideText] = useState(true);
  const [dateOpen, setDateOpen] = useState(false);

  const renderInput = () => {
    if (type === 'seg' && options) {
      return (
        <View style={styles.segRow}>
          {options.map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[
                styles.segBtn,
                value === opt.value
                  ? { backgroundColor: colors.text }
                  : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
              ]}
              onPress={() => onSelect?.(opt.value)}
              activeOpacity={0.7}
            >
              <Text style={[styles.segLabel, { color: value === opt.value ? '#FFFFFF' : colors.text, fontFamily: FONTS.sansSemiBold }]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      );
    }

    if (type === 'chips' && options) {
      return (
        <View style={styles.chipsWrap}>
          {options.map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[
                styles.chipBtn,
                value === opt.value
                  ? { backgroundColor: colors.text }
                  : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
              ]}
              onPress={() => onSelect?.(opt.value)}
              activeOpacity={0.7}
            >
              <Text style={[styles.chipLabel, { color: value === opt.value ? '#FFFFFF' : colors.text, fontFamily: FONTS.sansMedium }]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      );
    }

    if (type === 'date') {
      if (Platform.OS === 'web') {
        return (
          <input
            type="date"
            value={value}
            onChange={(e: any) => onChangeText?.(e.target.value)}
            style={{
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: colors.border,
              borderRadius: 13,
              paddingLeft: 14,
              paddingRight: 14,
              paddingTop: 14,
              paddingBottom: 14,
              fontSize: 14,
              fontFamily: 'inherit',
              color: colors.text,
              backgroundColor: 'transparent',
              outline: 'none',
              width: '100%',
              boxSizing: 'border-box' as any,
            }}
          />
        );
      }
      return (
        <>
          <TouchableOpacity
            style={[styles.inputWrap, { borderColor: colors.border, justifyContent: 'space-between' }]}
            onPress={() => setDateOpen(true)}
            activeOpacity={0.7}
          >
            <Text style={{ color: value ? colors.text : colors.textLight, fontFamily: FONTS.mono, fontSize: 14 }}>
              {value || placeholder || 'YYYY-MM-DD'}
            </Text>
            <MaterialCommunityIcons name="calendar-month-outline" size={20} color={colors.accent} />
          </TouchableOpacity>
          <DatePickerModal
            visible={dateOpen}
            value={value}
            title={`Pilih ${label}`}
            onClose={() => setDateOpen(false)}
            onSelect={(ymd) => onChangeText?.(ymd)}
          />
        </>
      );
    }

    if (type === 'money') {
      const numericVal = parseInt(value.replace(/\D/g, ''), 10) || 0;
      return (
        <View style={[styles.inputWrap, { borderColor: colors.border }]}>
          <Text style={[styles.prefix, { color: colors.textLight, fontFamily: FONTS.monoSemiBold }]}>Rp</Text>
          <RNTextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.textLight}
            keyboardType="number-pad"
            style={[styles.input, { color: colors.text, fontFamily: FONTS.mono }]}
          />
          {numericVal > 0 && (
            <Text style={[styles.preview, { fontFamily: FONTS.monoMedium, color: colors.textLight }]}>{formatRupiah(numericVal)}</Text>
          )}
        </View>
      );
    }

    if (secure) {
      return (
        <View style={[styles.inputWrap, { borderColor: colors.border }]}>
          <RNTextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.textLight}
            secureTextEntry={hideText}
            editable={editable}
            style={[styles.input, { color: colors.text, fontFamily: FONTS.sansMedium }]}
          />
          <TouchableOpacity onPress={() => setHideText(!hideText)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <MaterialCommunityIcons name={hideText ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.textSecondary} />
          </TouchableOpacity>
          {right}
        </View>
      );
    }

    return (
      <View style={[
        styles.inputWrap,
        { borderColor: colors.border },
        multiline && { minHeight: 80, alignItems: 'flex-start' },
      ]}>
        <RNTextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textLight}
          keyboardType={type === 'num' ? 'number-pad' : 'default'}
          multiline={multiline}
          editable={editable}
          style={[
            styles.input,
            { color: colors.text, fontFamily: type === 'num' ? FONTS.mono : FONTS.sansMedium },
            multiline && { textAlignVertical: 'top' },
          ]}
        />
        {right}
      </View>
    );
  };

  const isGrid = useContext(SheetGridContext);
  const isFullWidth = type === 'seg' || type === 'chips' || multiline;

  return (
    <View style={[styles.field, isGrid && !isFullWidth && styles.halfField, isGrid && isFullWidth && styles.fullField]}>
      <Text style={[TYPE.overline, { color: colors.textSecondary, marginBottom: 8, fontSize: 12 }]}>{label}</Text>
      {renderInput()}
    </View>
  );
};

const styles = StyleSheet.create({
  field: { marginBottom: 16 },
  halfField: { width: '48%' as any },
  fullField: { width: '100%' as any },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 14 },
  input: { flex: 1, fontSize: 14, fontWeight: '500' },
  prefix: { fontSize: 14, fontWeight: '600', marginRight: 6 },
  preview: { fontSize: 12 },
  segRow: { flexDirection: 'row', gap: 8 },
  segBtn: { flex: 1, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 8, alignItems: 'center' },
  segLabel: { fontSize: 13, fontWeight: '600' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipBtn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 11 },
  chipLabel: { fontSize: 13, fontWeight: '500' },
  dateBox: { flex: 1, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  calOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  calCard: { width: '100%', maxWidth: 360, borderRadius: 22, borderWidth: 1, padding: 18 },
  calTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  calNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, marginBottom: 12 },
  calNavBtn: { padding: 4 },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: '14.28%', height: 40, alignItems: 'center', justifyContent: 'center' },
  calDayBtn: { borderRadius: 10 },
  calFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, borderTopWidth: 1, paddingTop: 12, marginTop: 8 },
  calQuickBtn: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10 },
});
