import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE, FONTS } from '../constants/typography';

interface StatCardProps {
  label: string;
  value: string;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value }) => {
  const { colors } = useAppTheme();

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      <Text style={[TYPE.label, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.numberInk, fontFamily: FONTS.monoSemiBold }]}>{value}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { flex: 1, borderWidth: 1, borderRadius: 14, padding: 12 },
  value: { fontSize: 15, fontWeight: '600', marginTop: 4 },
});
