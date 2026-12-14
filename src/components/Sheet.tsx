import React, { createContext } from 'react';
import { View, StyleSheet, Modal, TouchableOpacity, ScrollView, useWindowDimensions, KeyboardAvoidingView, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { TYPE } from '../constants/typography';

export const SheetGridContext = createContext(false);

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const Sheet: React.FC<SheetProps> = ({ visible, onClose, title, children, footer }) => {
  const { colors } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const isTablet = width >= 600;

  return (
    <Modal visible={visible} transparent animationType={isTablet ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <TouchableOpacity style={[styles.backdrop, { backgroundColor: colors.backdrop }]} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            isTablet ? styles.modalCard : styles.sheetCard,
            { backgroundColor: colors.surface, maxHeight: isTablet ? '85%' : height * 0.88 },
          ]}
        >
          {!isTablet && <View style={[styles.handle, { backgroundColor: colors.border }]} />}
          <View style={styles.header}>
            <Text style={[isTablet ? TYPE.h2 : TYPE.h3, { color: colors.text, flex: 1 }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <MaterialCommunityIcons name="close" size={isTablet ? 24 : 22} color={colors.textLight} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            {isTablet ? (
              <SheetGridContext.Provider value={true}>
                <View style={styles.fieldGrid}>{children}</View>
              </SheetGridContext.Provider>
            ) : children}
          </ScrollView>
          {footer ? <View style={[styles.footer, { borderTopColor: colors.divider }]}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...(StyleSheet.absoluteFill as any) },
  sheetCard: { borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: 20 },
  modalCard: { alignSelf: 'center', width: 620, borderRadius: 24, maxHeight: '85%', marginBottom: 'auto', marginTop: 'auto' },
  handle: { width: 42, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  body: { paddingHorizontal: 20 },
  scrollContent: { paddingBottom: 36, flexGrow: 1 },
  fieldGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, columnGap: 16 },
  footer: { borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
});
