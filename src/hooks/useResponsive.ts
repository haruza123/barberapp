import { useWindowDimensions } from 'react-native';

export const useResponsive = () => {
  const { width, height } = useWindowDimensions();
  // Standar Android sw600dp: lebar layar >= 600dp dikategorikan tablet
  const isTablet = width >= 600;
  const isLandscape = width > height;

  return { width, height, isTablet, isLandscape };
};
