import React from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { FONTS } from '../constants/typography';

interface ChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
}

export const Chip: React.FC<ChipProps> = ({ label, active, onPress }) => {
  const { colors } = useAppTheme();

  return (
    <TouchableOpacity
      style={[
        styles.chip,
        active
          ? { backgroundColor: colors.text }
          : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderSubtle },
      ]}
      activeOpacity={0.7}
      onPress={onPress}
    >
      <Text
        style={[
          styles.label,
          { color: active ? '#FFFFFF' : colors.text, fontFamily: FONTS.sansSemiBold },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  chip: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: 11, alignSelf: 'center' as const },
  label: { fontSize: 13, fontWeight: '600' },
});
