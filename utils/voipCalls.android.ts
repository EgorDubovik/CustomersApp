import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createCredentialConfig,
  createTelnyxVoipClient,
  TelnyxConnectionState,
  TelnyxVoipClient,
  VoicePnBridge,
} from '@telnyx/react-voice-commons-sdk';
import * as Notifications from 'expo-notifications';
import { Alert, AppState, NativeModules, PermissionsAndroid } from 'react-native';
import { API_URL } from '../constants/Config';

/**
 * Android VoIP telephony via @telnyx/react-voice-commons-sdk + FCM push notifications.
 * Uses its own Android SIP credentials (`?device=android`) so Web, iOS, and Android can stay logged in simultaneously.
 */
export const voipClient = createTelnyxVoipClient({ enableAppStateManagement: true, debug: __DEV__ });

const TELNYX_STORED_KEYS = ['@telnyx_username', '@telnyx_password', '@credential_token', '@push_token'];
const TELNYX_STORED_USERNAME = '@telnyx_username';
const FSI_PROMPTED_KEY = '@apexflow_fsi_prompted';

export async function canUseFullScreenCallAlerts(): Promise<boolean> {
  try {
    const res = await NativeModules.VoicePnBridge?.canUseFullScreenIntent?.();
    return res !== false;
  } catch {
    return true;
  }
}

export async function openFullScreenCallAlertsSettings(): Promise<void> {
  try {
    await NativeModules.VoicePnBridge?.openFullScreenIntentSettings?.();
  } catch (e) {
    console.warn('[voip-android] Could not open full-screen intent settings', e);
  }
}

async function maybePromptFullScreenCallAlerts(): Promise<void> {
  try {
    if (await canUseFullScreenCallAlerts()) return;
    const prompted = await AsyncStorage.getItem(FSI_PROMPTED_KEY);
    if (prompted) return;
    await AsyncStorage.setItem(FSI_PROMPTED_KEY, '1');
    Alert.alert(
      'Show Calls on Lock Screen',
      'To wake your screen and show incoming calls while locked, enable "Full-screen notifications" for ApexFlow.',
      [
        { text: 'Not Now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void openFullScreenCallAlertsSettings() },
      ],
    );
  } catch {}
}

function log(message: string): void {
  if (__DEV__) console.log(`[voip-android] ${message}`);
}

export async function ensureMicrophonePermission(): Promise<boolean> {
  try {
    const already = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    if (already) return true;
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone Permission',
      message: 'Allow ApexFlow to use the microphone to talk to customers on calls.',
      buttonPositive: 'Allow',
      buttonNegative: 'Cancel',
    });
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

function waitForConnected(timeoutMs = 5000): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      subscription?.unsubscribe();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const subscription = voipClient.connectionState$.subscribe((state) => {
      if (state === TelnyxConnectionState.CONNECTED) finish(true);
    });
  });
}

async function getFcmToken(): Promise<string | null> {
  try {
    const tokenObj = await Notifications.getDevicePushTokenAsync();
    return typeof tokenObj?.data === 'string' && tokenObj.data.length > 0 ? tokenObj.data : null;
  } catch (e) {
    console.warn('[voip-android] Could not get native FCM token', e);
    return null;
  }
}

async function fetchSipCredentials(authToken: string): Promise<{ sip_username: string; password: string } | null> {
  const response = await fetch(`${API_URL}/telephony/webrtc-credentials?device=android`, {
    headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
  });
  if (!response.ok) {
    console.warn(`[voip-android] SIP credentials request failed: HTTP ${response.status}`);
    return null;
  }
  return response.json();
}

export async function startVoipCalls(authToken: string): Promise<void> {
  log('Enabling incoming and outgoing calls on Android');
  // Do NOT request RECORD_AUDIO here: on a fresh install, usePushNotifications() opens
  // the Android POST_NOTIFICATIONS dialog at the exact same moment, causing a second
  // concurrent PermissionsAndroid.request() to hang and block Telnyx login.
  // Microphone permission is requested on-demand when placing or answering a call.
  const fcmToken = await getFcmToken();
  if (!fcmToken) console.warn('[voip-android] No FCM token yet: calls will ring only while the app is open');

  let selfLogin = true;
  if (await TelnyxVoipClient.isLaunchedFromPushNotification()) {
    log('Launched from a call push, waiting for the SDK to log in');
    selfLogin = !(await waitForConnected(8000));
    if (selfLogin) {
      log('SDK did not connect after the push, logging in ourselves');
      await VoicePnBridge.clearPendingPushAction().catch(() => undefined);
    }
  }

  if (selfLogin && voipClient.currentConnectionState !== TelnyxConnectionState.CONNECTED) {
    const credentials = await fetchSipCredentials(authToken);
    if (!credentials) return;
    log(`Logging in to Telnyx as ${credentials.sip_username}`);

    const previous = await AsyncStorage.getItem(TELNYX_STORED_USERNAME).catch(() => null);
    if (previous && previous !== credentials.sip_username) await disconnectFromTelnyx();

    await voipClient.login(
      createCredentialConfig(credentials.sip_username, credentials.password, {
        debug: __DEV__,
        pushNotificationDeviceToken: fcmToken ?? undefined,
        pushWhenActive: true,
      }),
    );
  }

  void maybePromptFullScreenCallAlerts();
}

async function disconnectFromTelnyx(): Promise<void> {
  try {
    const connected =
      voipClient.currentConnectionState === TelnyxConnectionState.CONNECTED ||
      ((await voipClient.loginFromStoredConfig().catch(() => false)) && (await waitForConnected()));
    if (connected) voipClient.disablePushNotifications();
    else console.warn('[voip-android] Not connected to Telnyx: pushes stay enabled for the previous login');
  } catch (e) {
    console.warn('[voip-android] Could not disable Telnyx pushes', e);
  }
  await voipClient.logout().catch((e) => console.warn('[voip-android] Telnyx logout failed', e));
  await AsyncStorage.multiRemove(TELNYX_STORED_KEYS).catch(() => undefined);
}

export async function stopVoipCalls(_authToken: string): Promise<void> {
  await disconnectFromTelnyx();
}

export async function forgetVoipCalls(): Promise<void> {
  await disconnectFromTelnyx();
}

export function keepConnectedWhileActive(): () => void {
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = () => {
    if (timer) return;
    const delay = Math.min(30000, 3000 * 2 ** attempt);
    timer = setTimeout(async () => {
      timer = null;
      if (AppState.currentState !== 'active' || voipClient.currentConnectionState !== TelnyxConnectionState.DISCONNECTED) return;
      if (voipClient.currentActiveCall) return;
      attempt += 1;
      log(`Telnyx is disconnected while the app is open, reconnecting (attempt ${attempt})`);
      const ok = await voipClient.loginFromStoredConfig().catch(() => false);
      if (!ok || voipClient.currentConnectionState === TelnyxConnectionState.DISCONNECTED) schedule();
    }, delay);
  };

  const stateSub = voipClient.connectionState$.subscribe((state) => {
    if (state === TelnyxConnectionState.CONNECTED) {
      attempt = 0;
      if (timer) clearTimeout(timer);
      timer = null;
    } else if (state === TelnyxConnectionState.DISCONNECTED || state === TelnyxConnectionState.ERROR) {
      schedule();
    }
  });
  const appSub = AppState.addEventListener('change', (next) => {
    if (next === 'active' && voipClient.currentConnectionState === TelnyxConnectionState.DISCONNECTED) schedule();
  });

  return () => {
    stateSub.unsubscribe();
    appSub.remove();
    if (timer) clearTimeout(timer);
  };
}
