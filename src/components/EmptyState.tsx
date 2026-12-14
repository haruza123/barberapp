import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { FONTS, TYPE } from '../constants/typography';

interface EmptyStateProps {
  icon?: string;
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon = 'inbox-outline',
  title,
  message,
  actionLabel,
  onAction,
}) => {
  const { colors } = useAppTheme();

  return (
    <View style={styles.container}>
      {/* Visual Circle with soft glow border */}
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: colors.fill,
            borderColor: colors.borderSubtle,
          },
        ]}
      >
        <View
          style={[
            styles.innerRing,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <MaterialCommunityIcons name={icon as any} size={34} color={colors.accent} />
        </View>
      </View>

      {/* Title */}
      {title ? (
        <Text style={[TYPE.cardTitle, { color: colors.text, marginTop: 14, textAlign: 'center' }]}>
          {title}
        </Text>
      ) : null}

      {/* Message / Subtitle */}
      {message ? (
        <Text
          style={[
            TYPE.bodyMuted,
            {
              color: colors.textSecondary,
              textAlign: 'center',
              maxWidth: 240,
              marginTop: title ? 4 : 12,
              lineHeight: 18,
            },
          ]}
        >
          {message}
        </Text>
      ) : null}

      {/* Optional Call to Action */}
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.text, borderColor: colors.text }]}
          onPress={onAction}
          activeOpacity={0.8}
        >
          <Text style={[TYPE.labelSemiBold, { color: colors.surface }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRing: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
  },
  actionBtn: {
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
