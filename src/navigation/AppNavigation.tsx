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
import { FONTS } from '../constants/typography';

import { LoginScreen } from '../screens/auth/LoginScreen';
import { StaffGateScreen } from '../screens/auth/StaffGateScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { OwnerDashboard } from '../screens/owner/OwnerDashboard';
import { CashierDashboard } from '../screens/cashier/CashierDashboard';
import { EmployeeDashboard } from '../screens/employee/EmployeeDashboard';
import { ManageCategories } from '../screens/owner/ManageCategories';
import { ManageProducts } from '../screens/owner/ManageProducts';
import { ManageInternalSupplies } from '../screens/owner/ManageInternalSupplies';
import { ManageEmployees } from '../screens/owner/ManageEmployees';
import { ManageCustomers } from '../screens/owner/ManageCustomers';
import { ManageExpenseCategories } from '../screens/owner/ManageExpenseCategories';
import { ManagePayslips } from '../screens/owner/ManagePayslips';
import { ReportsScreen } from '../screens/owner/ReportsScreen';
import { CommissionReportScreen } from '../screens/owner/CommissionReportScreen';
import { AuditLogScreen } from '../screens/owner/AuditLogScreen';
import { POSScreen } from '../screens/cashier/POSScreen';
import { BookingQueueScreen } from '../screens/cashier/BookingQueueScreen';
import { ReprintReceiptScreen } from '../screens/cashier/ReprintReceiptScreen';
import { AttendanceScreen } from '../screens/employee/AttendanceScreen';
import { RecordExpenseScreen } from '../screens/cashier/RecordExpenseScreen';
import { TransactionListScreen } from '../screens/shared/TransactionListScreen';
import { ReportsListScreen } from '../screens/shared/ReportsListScreen';
import { SettingsScreen } from '../screens/shared/SettingsScreen';
import { OnboardingScreen } from '../screens/auth/OnboardingScreen';
import { CustomerBookingScreen } from '../screens/public/CustomerBookingScreen';
import { CustomerDisplayScreen } from '../screens/public/CustomerDisplayScreen';
import { QueueDisplayScreen } from '../screens/public/QueueDisplayScreen';
import { ProfileOutletScreen } from '../screens/shared/ProfileOutletScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const NAV_ITEMS: { route: string; icon: string; iconFocused: string; label: string }[] = [
  { route: 'DashboardTab', icon: 'home-outline', iconFocused: 'home', label: 'Beranda' },
  { route: 'TransaksiTab', icon: 'receipt-text-outline', iconFocused: 'receipt-text-outline', label: 'Transaksi' },
  { route: 'LaporanTab', icon: 'chart-bar', iconFocused: 'chart-bar', label: 'Laporan' },
  { route: 'PengaturanTab', icon: 'cog-outline', iconFocused: 'cog', label: 'Pengaturan' },
];

const SIDEBAR_ITEMS: { route: string; icon: string; iconFocused: string; label: string }[] = [
  { route: 'POSTab', icon: 'point-of-sale', iconFocused: 'point-of-sale', label: 'Kasir' },
  { route: 'DashboardTab', icon: 'home-outline', iconFocused: 'home', label: 'Beranda' },
  { route: 'TransaksiTab', icon: 'receipt-text-outline', iconFocused: 'receipt-text-outline', label: 'Transaksi' },
  { route: 'LaporanTab', icon: 'chart-bar', iconFocused: 'chart-bar', label: 'Laporan' },
  { route: 'PengaturanTab', icon: 'cog-outline', iconFocused: 'cog', label: 'Pengaturan' },
];

function TabletSidebar({ state, navigation }: any) {
  const { colors } = useAppTheme();
  const { user, can } = useAuth();
  const insets = useSafeAreaInsets();
  const currentRoute = state.routes[state.index]?.name;
  const visibleSidebarItems = SIDEBAR_ITEMS.filter(i =>
    (i.route !== 'POSTab' || can('operatePos')) && (i.route !== 'TransaksiTab' || can('viewTransactions')));

  const navigateTo = (routeName: string) => {
    navigation.navigate(routeName);
  };

  return (
    <View style={[
      sidebarStyles.container,
      { backgroundColor: colors.surface, borderRightColor: colors.borderSubtle, paddingTop: Math.max(insets.top, 16) },
    ]}>
      <View style={[sidebarStyles.logoWrap, { backgroundColor: colors.text }]}>
        <MaterialCommunityIcons name="content-cut" size={24} color={colors.accent} />
      </View>

      <View style={{ height: 16 }} />

      {visibleSidebarItems.map(item => {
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
              size={24}
              color={isActive ? colors.accent : colors.textSecondary}
            />
            <Text style={[
              sidebarStyles.navLabel,
              { color: isActive ? colors.accent : colors.textSecondary, fontFamily: FONTS.sansSemiBold },
              isActive && { fontWeight: '600' },
            ]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}

      <View style={{ flex: 1 }} />

      <TouchableOpacity
        style={sidebarStyles.avatarWrap}
        activeOpacity={0.7}
        onPress={() => navigateTo('PengaturanTab')}
      >
        <View style={[sidebarStyles.avatar, { backgroundColor: colors.text }]}>
          <MaterialCommunityIcons name="account" size={20} color={colors.surface} />
        </View>
      </TouchableOpacity>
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
        borderTopColor: colors.borderSubtle,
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
              <View style={[phoneStyles.fabButton, { backgroundColor: colors.accent, shadowColor: colors.accent }]}>
                <MaterialCommunityIcons name="content-cut" size={26} color="#FFFFFF" />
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
              color={isFocused ? colors.accent : colors.textSecondary}
            />
            <Text
              style={[
                phoneStyles.tabLabel,
                { color: isFocused ? colors.accent : colors.textSecondary, fontFamily: FONTS.sansSemiBold },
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
  const { can } = useAuth();
  const canAccessPOS = can('operatePos');
  const canSeeTransactions = can('viewTransactions');

  return (
    <TabLayout>
      <Tab.Navigator
        tabBar={(props) => <CustomTabBar {...props} />}
        detachInactiveScreens={false}
        screenOptions={{
          headerShown: false,
          freezeOnBlur: true,
          ...(isTablet ? { tabBarPosition: 'left' as any } : {}),
        }}
      >
        <Tab.Screen name="DashboardTab" component={DashboardByRole} options={{ tabBarLabel: 'Beranda' }} />
        {canSeeTransactions && (
          <Tab.Screen name="TransaksiTab" component={TransactionListScreen} options={{ tabBarLabel: 'Transaksi' }} />
        )}
        {canAccessPOS && (
          <Tab.Screen name="POSTab" component={POSScreen} options={{ tabBarLabel: '' }} />
        )}
        <Tab.Screen name="LaporanTab" component={ReportsListScreen} options={{ tabBarLabel: 'Laporan' }} />
        <Tab.Screen name="PengaturanTab" component={SettingsScreen} options={{ tabBarLabel: 'Pengaturan' }} />
      </Tab.Navigator>
    </TabLayout>
  );
}

const linking = {
  prefixes: ['barberease://', 'http://localhost:3000'],
  config: {
    screens: {
      CustomerBooking: 'booking/:outletId?',
      CustomerDisplay: 'cfd',
      QueueDisplay: 'antrean/:outletId?',
      Login: 'login',
      Register: 'register',
      ManageCategories: 'categories',
      ManageProducts: 'products',
      ManageEmployees: 'employees',
      ManageCustomers: 'customers',
      POS: 'pos',
      BookingQueue: 'queue',
    },
  },
};

export const AppNavigation: React.FC = () => {
  const { user, loading, needsOnboarding, onboardingDismissed, staffGateRequired } = useAuth();
  const { colors } = useAppTheme();

  if (loading) {
    return (
      <View style={[loadingStyles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  return (
    <NavigationContainer linking={linking}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {user === null ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
          </>
        ) : staffGateRequired ? (
          <Stack.Screen name="StaffGate" component={StaffGateScreen} />
        ) : (
          <>
            {needsOnboarding && !onboardingDismissed && (
              <Stack.Screen name="Onboarding" component={OnboardingScreen} />
            )}
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen name="ManageCategories" component={ManageCategories} />
            <Stack.Screen name="ManageProducts" component={ManageProducts} />
            <Stack.Screen name="ManageEmployees" component={ManageEmployees} />
            <Stack.Screen name="ManageCustomers" component={ManageCustomers} />
            <Stack.Screen name="ManageExpenseCategories" component={ManageExpenseCategories} />
            <Stack.Screen name="ManagePayslips" component={ManagePayslips} />
            <Stack.Screen name="Reports" component={ReportsScreen} />
            <Stack.Screen name="CommissionReport" component={CommissionReportScreen} />
            <Stack.Screen name="AuditLog" component={AuditLogScreen} />
            <Stack.Screen name="POS" component={POSScreen} />
            <Stack.Screen name="BookingQueue" component={BookingQueueScreen} />
            <Stack.Screen name="ReprintReceipt" component={ReprintReceiptScreen} />
            <Stack.Screen name="Attendance" component={AttendanceScreen} />
            <Stack.Screen name="RecordExpense" component={RecordExpenseScreen} />
            <Stack.Screen name="ManageInternalSupplies" component={ManageInternalSupplies} />
            <Stack.Screen name="ProfileOutlet" component={ProfileOutletScreen} />
          </>
        )}

        {/* Layar publik — bisa diakses tanpa login maupun sudah login */}
        <Stack.Screen name="CustomerBooking" component={CustomerBookingScreen} />
        <Stack.Screen name="CustomerDisplay" component={CustomerDisplayScreen} />
        <Stack.Screen name="QueueDisplay" component={QueueDisplayScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const loadingStyles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});

const sidebarStyles = StyleSheet.create({
  container: {
    width: 96,
    borderRightWidth: 1,
    alignItems: 'center',
    paddingBottom: 16,
  },
  logoWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navItem: {
    width: 72,
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  navLabel: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '600',
  },
  avatarWrap: {
    marginBottom: 8,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const phoneStyles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 4,
  },
  tabLabel: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '600',
  },
  tabLabelActive: {
    fontWeight: '600',
  },
  fabWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: -22,
  },
  fabButton: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
  },
});
