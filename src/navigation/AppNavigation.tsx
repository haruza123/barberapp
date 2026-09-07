import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { useResponsive } from '../hooks/useResponsive';

import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { OwnerDashboard } from '../screens/owner/OwnerDashboard';
import { CashierDashboard } from '../screens/cashier/CashierDashboard';
import { EmployeeDashboard } from '../screens/employee/EmployeeDashboard';
import { ManageCategories } from '../screens/owner/ManageCategories';
import { ManageProducts } from '../screens/owner/ManageProducts';
import { ManageEmployees } from '../screens/owner/ManageEmployees';
import { ManageCustomers } from '../screens/owner/ManageCustomers';
import { ManageExpenseCategories } from '../screens/owner/ManageExpenseCategories';
import { ManagePayslips } from '../screens/owner/ManagePayslips';
import { ReportsScreen } from '../screens/owner/ReportsScreen';
import { POSScreen } from '../screens/cashier/POSScreen';
import { BookingQueueScreen } from '../screens/cashier/BookingQueueScreen';
import { ReprintReceiptScreen } from '../screens/cashier/ReprintReceiptScreen';
import { AttendanceScreen } from '../screens/employee/AttendanceScreen';
import { RecordExpenseScreen } from '../screens/cashier/RecordExpenseScreen';
import { TransactionListScreen } from '../screens/shared/TransactionListScreen';
import { ReportsListScreen } from '../screens/shared/ReportsListScreen';
import { SettingsScreen } from '../screens/shared/SettingsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const NAV_ITEMS: { route: string; icon: string; iconFocused: string; label: string }[] = [
  { route: 'DashboardTab', icon: 'view-dashboard-outline', iconFocused: 'view-dashboard', label: 'Beranda' },
  { route: 'TransaksiTab', icon: 'receipt', iconFocused: 'receipt', label: 'Transaksi' },
  { route: 'LaporanTab', icon: 'chart-bar', iconFocused: 'chart-bar', label: 'Laporan' },
  { route: 'PengaturanTab', icon: 'cog-outline', iconFocused: 'cog', label: 'Pengaturan' },
];

function TabletSidebar({ state, navigation }: any) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const currentRoute = state.routes[state.index]?.name;

  const navigateTo = (routeName: string) => {
    navigation.navigate(routeName);
  };

  return (
    <View style={[
      sidebarStyles.container,
      { backgroundColor: colors.surface, borderRightColor: colors.border, paddingTop: Math.max(insets.top, 12) },
    ]}>
      <TouchableOpacity
        style={sidebarStyles.fabButton}
        activeOpacity={0.8}
        onPress={() => navigateTo('POSTab')}
      >
        <View style={[sidebarStyles.fab, { backgroundColor: colors.accent }]}>
          <MaterialCommunityIcons name="plus" size={26} color="#FFFFFF" />
        </View>
      </TouchableOpacity>

      <View style={[sidebarStyles.divider, { backgroundColor: colors.border }]} />

      {NAV_ITEMS.map(item => {
        const isActive = currentRoute === item.route;
        return (
          <TouchableOpacity
            key={item.route}
            style={[
              sidebarStyles.navItem,
              isActive && { backgroundColor: colors.accentLight },
            ]}
            activeOpacity={0.7}
            onPress={() => navigateTo(item.route)}
          >
            <MaterialCommunityIcons
              name={(isActive ? item.iconFocused : item.icon) as any}
              size={22}
              color={isActive ? colors.accent : colors.textLight}
            />
            <Text style={[
              sidebarStyles.navLabel,
              { color: isActive ? colors.accent : colors.textLight },
              isActive && { fontWeight: '600' },
            ]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PhoneTabBar({ state, descriptors, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();

  return (
    <View style={[
      phoneStyles.tabBar,
      {
        paddingBottom: Math.max(insets.bottom, 8),
        backgroundColor: colors.surface,
        borderTopColor: colors.border,
      },
    ]}>
      {state.routes.map((route: any, index: number) => {
        const { options } = descriptors[route.key];
        const label = options.tabBarLabel || route.name;
        const isFocused = state.index === index;
        const isFab = route.name === 'POSTab';

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        if (isFab) {
          return (
            <TouchableOpacity key={route.key} onPress={onPress} style={phoneStyles.fabWrapper} activeOpacity={0.8}>
              <View style={[phoneStyles.fabButton, { backgroundColor: colors.accent }]}>
                <MaterialCommunityIcons name="plus" size={28} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
          );
        }

        const navItem = NAV_ITEMS.find(n => n.route === route.name);
        if (!navItem) return null;

        return (
          <TouchableOpacity
            key={route.key}
            onPress={onPress}
            style={phoneStyles.tabItem}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons
              name={(isFocused ? navItem.iconFocused : navItem.icon) as any}
              size={24}
              color={isFocused ? colors.accent : colors.textLight}
            />
            <Text
              style={[
                phoneStyles.tabLabel,
                { color: isFocused ? colors.accent : colors.textLight },
                isFocused && phoneStyles.tabLabelActive,
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function CustomTabBar(props: any) {
  const { isTablet } = useResponsive();
  if (isTablet) return <TabletSidebar {...props} />;
  return <PhoneTabBar {...props} />;
}

function DashboardByRole() {
  const { user } = useAuth();
  if (user?.role === 'cashier') return <CashierDashboard />;
  if (user?.role === 'employee') return <EmployeeDashboard />;
  return <OwnerDashboard />;
}

function TabLayout({ children }: { children: React.ReactNode }) {
  const { isTablet } = useResponsive();
  if (!isTablet) return <>{children}</>;
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      {children}
    </View>
  );
}

function MainTabs() {
  const { isTablet } = useResponsive();

  return (
    <TabLayout>
      <Tab.Navigator
        tabBar={(props) => <CustomTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          ...(isTablet ? { tabBarPosition: 'left' as any } : {}),
        }}
      >
        <Tab.Screen name="DashboardTab" component={DashboardByRole} options={{ tabBarLabel: 'Beranda' }} />
        <Tab.Screen name="TransaksiTab" component={TransactionListScreen} options={{ tabBarLabel: 'Transaksi' }} />
        <Tab.Screen name="POSTab" component={POSScreen} options={{ tabBarLabel: '' }} />
        <Tab.Screen name="LaporanTab" component={ReportsListScreen} options={{ tabBarLabel: 'Laporan' }} />
        <Tab.Screen name="PengaturanTab" component={SettingsScreen} options={{ tabBarLabel: 'Pengaturan' }} />
      </Tab.Navigator>
    </TabLayout>
  );
}

export const AppNavigation: React.FC = () => {
  const { user, loading } = useAuth();
  const { colors } = useAppTheme();

  if (loading) {
    return (
      <View style={[loadingStyles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {user === null ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen name="ManageCategories" component={ManageCategories} />
            <Stack.Screen name="ManageProducts" component={ManageProducts} />
            <Stack.Screen name="ManageEmployees" component={ManageEmployees} />
            <Stack.Screen name="ManageCustomers" component={ManageCustomers} />
            <Stack.Screen name="ManageExpenseCategories" component={ManageExpenseCategories} />
            <Stack.Screen name="ManagePayslips" component={ManagePayslips} />
            <Stack.Screen name="Reports" component={ReportsScreen} />
            <Stack.Screen name="POS" component={POSScreen} />
            <Stack.Screen name="BookingQueue" component={BookingQueueScreen} />
            <Stack.Screen name="ReprintReceipt" component={ReprintReceiptScreen} />
            <Stack.Screen name="Attendance" component={AttendanceScreen} />
            <Stack.Screen name="RecordExpense" component={RecordExpenseScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const loadingStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});

const sidebarStyles = StyleSheet.create({
  container: {
    width: 76,
    borderRightWidth: 1,
    alignItems: 'center',
    paddingBottom: 12,
  },
  fabButton: {
    marginBottom: 8,
  },
  fab: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  divider: {
    width: 40,
    height: 1,
    marginBottom: 8,
  },
  navItem: {
    width: 60,
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  navLabel: {
    fontSize: 10,
    marginTop: 2,
  },
});

const phoneStyles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 6,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 11,
    marginTop: 2,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
  fabWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: -20,
  },
  fabButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
});
