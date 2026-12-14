import React, { useContext } from 'react';
import { View, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE, FONTS } from '../constants/typography';
import { IconTile } from './IconTile';
import { TableModeContext } from './ListScreenShell';

interface ListRowProps {
  icon?: string;
  initials?: string;
  imageUrl?: string | null;
  title: string;
  meta?: string;
  rightValue?: string;
  rightMeta?: string;
  badge?: { label: string; color: string; bg: string };
  onPress?: () => void;
  actionButton?: { label: string; onPress: () => void; color?: string };
}

export const ListRow: React.FC<ListRowProps> = ({
  icon,
  initials,
  imageUrl,
  title,
  meta,
  rightValue,
  rightMeta,
  badge,
  onPress,
  actionButton,
}) => {
  const { colors } = useAppTheme();
  const isTableMode = useContext(TableModeContext);

  if (isTableMode) {
    const tableContent = (
      <View style={[styles.tableRow, { borderBottomColor: colors.divider }]}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.thumb} />
        ) : initials ? (
          <View style={[styles.avatar, { backgroundColor: colors.text }]}>
            <Text style={[styles.avatarText, { color: colors.surface, fontFamily: FONTS.sansBold }]}>{initials}</Text>
          </View>
        ) : icon ? (
          <IconTile icon={icon} />
        ) : null}
        <View style={styles.info}>
          <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>{title}</Text>
          {meta ? <Text style={[TYPE.monoXs, { color: colors.textLight }]} numberOfLines={1}>{meta}</Text> : null}
        </View>
        <View style={styles.right}>
          {rightValue ? <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{rightValue}</Text> : null}
          {rightMeta ? <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{rightMeta}</Text> : null}
          {badge ? (
            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
              <Text style={[styles.badgeText, { color: badge.color, fontFamily: FONTS.sansSemiBold }]}>{badge.label}</Text>
            </View>
          ) : null}
        </View>
      </View>
    );

    if (onPress) {
      return <TouchableOpacity activeOpacity={0.7} onPress={onPress}>{tableContent}</TouchableOpacity>;
    }
    return tableContent;
  }

  const content = (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      <View style={styles.row}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.thumb} />
        ) : initials ? (
          <View style={[styles.avatar, { backgroundColor: colors.text }]}>
            <Text style={[styles.avatarText, { color: colors.surface, fontFamily: FONTS.sansBold }]}>{initials}</Text>
          </View>
        ) : icon ? (
          <IconTile icon={icon} />
        ) : null}
        <View style={styles.info}>
          <Text style={[TYPE.body, { color: colors.text }]} numberOfLines={1}>{title}</Text>
          {meta ? <Text style={[TYPE.monoXs, { color: colors.textLight }]} numberOfLines={1}>{meta}</Text> : null}
        </View>
        <View style={styles.right}>
          {rightValue ? <Text style={[TYPE.monoBody, { color: colors.numberInk }]}>{rightValue}</Text> : null}
          {rightMeta ? <Text style={[TYPE.monoXs, { color: colors.textLight }]}>{rightMeta}</Text> : null}
          {badge ? (
            <View style={[styles.badge, { backgroundColor: badge.bg }]}>
              <Text style={[styles.badgeText, { color: badge.color, fontFamily: FONTS.sansSemiBold }]}>{badge.label}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {actionButton ? (
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.accent }]}
          onPress={actionButton.onPress}
          activeOpacity={0.7}
        >
          <Text style={[styles.actionLabel, { color: actionButton.color || '#FFFFFF', fontFamily: FONTS.sansBold }]}>{actionButton.label}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  if (onPress) {
    return <TouchableOpacity activeOpacity={0.7} onPress={onPress}>{content}</TouchableOpacity>;
  }

  return content;
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginHorizontal: 18, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  thumb: { width: 42, height: 42, borderRadius: 13, marginRight: 12 },
  avatar: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { fontSize: 14, fontWeight: '700' },
  info: { flex: 1, marginRight: 12 },
  right: { alignItems: 'flex-end' },
  badge: { paddingVertical: 2, paddingHorizontal: 7, borderRadius: 6, marginTop: 4 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  actionBtn: { borderRadius: 12, padding: 11, alignItems: 'center', marginTop: 10 },
  actionLabel: { fontSize: 13, fontWeight: '700' },
  tableRow: { flexDirection: 'row' as const, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 18, borderBottomWidth: 1 },
});
