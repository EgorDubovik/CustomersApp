import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { useColorScheme } from '@/components/useColorScheme';
import { VoipCallsProvider } from '@/components/VoipCallsProvider';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { SocketProvider } from '@/context/SocketContext';
import { ChatProvider } from '@/context/ChatContext';
import { ToastProvider } from '@/context/ToastContext';
import { useAppStateActive } from '@/hooks/useAppStateActive';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useOpenCallScreen } from '@/hooks/useActiveCall';
import { useLocationTracking } from '@/hooks/useLocationTracking';
import '@/utils/locationTracking';
import { ActiveCallBanner } from '@/components/ActiveCallBanner';
import { SettingsProvider, useSettings } from '@/context/SettingsContext';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SettingsProvider>
        <AuthProvider>
          <SocketProvider>
            <ChatProvider>
              <VoipCallsProvider>
                <RootLayoutNav />
              </VoipCallsProvider>
            </ChatProvider>
          </SocketProvider>
        </AuthProvider>
      </SettingsProvider>
    </GestureHandlerRootView>
  );
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();
  const { token, isLoading } = useAuth();
  const { isSettingsLoading } = useSettings();
  const segments = useSegments();
  const router = useRouter();

  // Enable silent background configuration refreshing when transitioning back to active state
  useAppStateActive();

  // Register this device for push and open the screen of a tapped notification
  usePushNotifications();

  // Answered call or back to the app mid-call — show the in-call screen
  useOpenCallScreen();

  // Keep technician live location sharing synced with schedule and battery
  useLocationTracking();

  useEffect(() => {
    if (isLoading || isSettingsLoading) return;

    const inAuthGroup = segments[0] === 'login' || segments[0] === 'forgot-password';

    if (!token && !inAuthGroup) {
      // If user is not authenticated and not on a signed-out screen, redirect to login
      router.replace('/login');
    } else if (token && inAuthGroup) {
      // If user is authenticated and on login page, redirect to main tabs
      router.replace('/(tabs)');
    }
  }, [token, isLoading, isSettingsLoading, segments]);

  if (isLoading || isSettingsLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#4361ee" />
      </View>
    );
  }

  const CustomDarkTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: '#000000',
      card: '#000000',
      border: 'rgba(255, 255, 255, 0.1)',
    },
  };

  return (
    <ThemeProvider value={colorScheme === 'dark' ? CustomDarkTheme : DefaultTheme}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <ToastProvider>
        <Stack>
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="customers" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
        </Stack>
        {/* Поверх всех экранов, пока идёт разговор: вернуться к звонку одним нажатием */}
        <ActiveCallBanner />
      </ToastProvider>
    </ThemeProvider>
  );
}

