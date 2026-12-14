import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';

interface BarberPoleStripeProps {
  height?: number;
  style?: ViewStyle;
}

export const BarberPoleStripe: React.FC<BarberPoleStripeProps> = ({ height = 4, style }) => {
  return (
    <View style={[styles.container, { height, borderRadius: height / 2 }, style]}>
      <View style={[styles.segment, { backgroundColor: '#E11D48' }]} />
      <View style={[styles.segment, { backgroundColor: '#FFFFFF' }]} />
      <View style={[styles.segment, { backgroundColor: '#2563EB' }]} />
      <View style={[styles.segment, { backgroundColor: '#FFFFFF' }]} />
      <View style={[styles.segment, { backgroundColor: '#E11D48' }]} />
      <View style={[styles.segment, { backgroundColor: '#FFFFFF' }]} />
      <View style={[styles.segment, { backgroundColor: '#2563EB' }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    width: '100%',
    overflow: 'hidden',
  },
  segment: {
    flex: 1,
  },
});
