import React, { createContext, useContext } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE, FONTS } from '../constants/typography';
import { StatCard } from './StatCard';
import { Chip } from './Chip';

export const TableModeContext = createContext(false);

interface StatItem {
  label: string;
  value: string;
}

interface ChipItem {
  label: string;
  value: string;
}

interface ListScreenShellProps {
  title: string;
  subtitle?: string;
  stats?: StatItem[];
  chips?: ChipItem[];
  activeChip?: string;
  onChipPress?: (value: string) => void;
  onAdd?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: React.ReactNode;
}

export const ListScreenShell: React.FC<ListScreenShellProps> = ({
  title,
  subtitle,
  stats,
  chips,
  activeChip,
  onChipPress,
  onAdd,
  onRefresh,
  refreshing,
  children,
}) => {
  const { colors } = useAppTheme();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const isTablet = width >= 600;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={[TYPE.h3, { color: colors.text }]}>{title}</Text>
          {subtitle ? <Text style={[TYPE.label, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
        </View>
        {isTablet && chips ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexShrink: 1, marginRight: 12 }}>
            <View style={styles.chipRow}>
              {chips.map((c) => (
                <Chip key={c.value} label={c.label} active={activeChip === c.value} onPress={() => onChipPress?.(c.value)} />
              ))}
            </View>
          </ScrollView>
        ) : null}
        {onAdd ? (
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: colors.accent }]}
            onPress={onAdd}
            activeOpacity={0.7}
          >
            {isTablet ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <MaterialCommunityIcons name="plus" size={20} color="#FFFFFF" />
                <Text style={[TYPE.body, { color: '#FFFFFF', marginLeft: 6 }]}>Tambah</Text>
              </View>
            ) : (
              <MaterialCommunityIcons name="plus" size={22} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} tintColor={colors.accent} colors={[colors.accent]} /> : undefined}
      >
        {/* Stats */}
        {stats && stats.length > 0 ? (
          <View style={[styles.statsRow, isTablet && { maxWidth: 600 }]}>
            {stats.map((s) => (
              <StatCard key={s.label} label={s.label} value={s.value} />
            ))}
          </View>
        ) : null}

        {/* Chips (phone only) */}
        {!isTablet && chips ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipContent}>
            {chips.map((c) => (
              <Chip key={c.value} label={c.label} active={activeChip === c.value} onPress={() => onChipPress?.(c.value)} />
            ))}
          </ScrollView>
        ) : null}

        {/* Content — tablet wraps in a table card */}
        {isTablet ? (
          <TableModeContext.Provider value={true}>
            <View style={[styles.tableCard, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              {children}
            </View>
          </TableModeContext.Provider>
        ) : children}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 10 },
  backBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, marginLeft: 12 },
  addBtn: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  content: { paddingBottom: 30 },
  statsRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 14 },
  chipScroll: { marginBottom: 14 },
  chipContent: { paddingHorizontal: 18, gap: 8, alignItems: 'center' as const },
  chipRow: { flexDirection: 'row', gap: 8 },
  tableCard: { borderWidth: 1, borderRadius: 20, marginHorizontal: 18, overflow: 'hidden' as const },
});
