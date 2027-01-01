import { formatDate } from '@/components/scheduler/utils/TimeHelper';
import { parseLocalDateTime } from '@/components/scheduler/utils/weeks';
import { useColorScheme } from '@/components/useColorScheme';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useSocket, useSocketEvent } from '@/context/SocketContext';
import { useToast } from '@/context/ToastContext';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Image,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeInDown, runOnJS, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

// Subcomponents and Assets
import { PulsingDot, SwipeableNote } from '@/components/appointment/AppointmentUI';
import AppointmentActionBar from '@/components/appointment/AppointmentActionBar';
import OnMyWayPopover from '@/components/appointment/OnMyWayPopover';
import AppointmentTabBar, { TabDef } from '@/components/appointment/tabs/AppointmentTabBar';
import ChatEntityButton from '@/components/chat/ChatEntityButton';
import TagsModal from '@/components/appointment/TagsModal';
import InfoTab from '@/components/appointment/tabs/InfoTab';
import NotesTab from '@/components/appointment/tabs/NotesTab';
import PhotosTab from '@/components/appointment/tabs/PhotosTab';
import WorkTab from '@/components/appointment/tabs/WorkTab';
import CopyModal from '@/components/appointment/CopyModal';
import EditTimeModal from '@/components/appointment/EditTimeModal';
import JobHistoryModal from '@/components/appointment/JobHistoryModal';
import NotesChatModal from '@/components/appointment/NotesChatModal';
import PaymentModal from '@/components/appointment/PaymentModal';
import FinishAppointmentModal from '@/components/appointment/FinishAppointmentModal';
import ServiceModal from '@/components/appointment/ServiceModal';
import TimerHistoryModal from '@/components/appointment/TimerHistoryModal';

import { palette, styles } from '@/components/appointment/styles';
import { AppointmentTabKey, IAppointmentDetails, IService, ITag } from '@/components/appointment/types';
import { buildStaticMapUrl } from '@/components/appointment/staticMap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Back / chat buttons row in the hero (36px button + 8px gap under it). */
const HERO_TOP_BUTTONS = 44;
/** Empty space between those buttons and the customer name: more map is visible, and it is the pull handle. */
const HERO_HANDLE_SPACE = 56;

/** "Today", "Tue, Dec 9" or, outside this year, "Tue, Dec 9, 2027". */
function visitDateLabel(date: string | Date | undefined) {
  if (!date) return '';
  const d = parseLocalDateTime(date);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  return formatDate(d, d.getFullYear() === now.getFullYear() ? 'DDD, MMM D' : 'DDD, MMM D, YYYY');
}

/** "2 h", "1 h 30 min", "45 min" — empty when the range is missing or invalid. */
function visitDurationLabel(start: string | Date | undefined, end: string | Date | undefined) {
  if (!start || !end) return '';
  const minutes = Math.round((parseLocalDateTime(end).getTime() - parseLocalDateTime(start).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** "1 visit · ", "4 visits · " — empty when the job's visits weren't loaded. */
function visitsCountLabel(count: number | undefined) {
  if (!count) return '';
  return `${count} ${count === 1 ? 'visit' : 'visits'} · `;
}

export default function AppointmentDetailsScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const navigation = useNavigation();
  const { token, user, isStaff, companySettings, companyServices } = useAuth();
  const { showToast } = useToast();
  const colorScheme = useColorScheme();
  const { navigationMap } = useSettings();
  const { reconnectCount } = useSocket();
  const isDark = colorScheme === 'dark';
  const c = isDark ? palette.dark : palette.light;
  // Top buttons over the hero: in light theme a white circle disappears on the light background,
  // so there they get a dark translucent circle (white icon stays readable over the map too).
  const heroBtnBg = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.35)';

  // Base Data States
  const [appointment, setAppointment] = useState<IAppointmentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Local Loading States
  const [statusLoading, setStatusLoading] = useState(false);
  const [timerLoading, setTimerLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Our own delete echoes back over the socket — the "was deleted" alert is for everyone else
  const deletingRef = useRef(false);

  // Modals Visibility
  const [copyModalVisible, setCopyModalVisible] = useState(false);
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const [jobHistoryModalVisible, setJobHistoryModalVisible] = useState(false);
  const [editTimeModalVisible, setEditTimeModalVisible] = useState(false);
  const [serviceModalVisible, setServiceModalVisible] = useState(false);
  const [notesModalVisible, setNotesModalVisible] = useState(false);
  const [tagsModalVisible, setTagsModalVisible] = useState(false);
  const [onMyWayMenuVisible, setOnMyWayMenuVisible] = useState(false);
  const [finishPromptVisible, setFinishPromptVisible] = useState(false);
  const [finishPromptTotalPaid, setFinishPromptTotalPaid] = useState(0);

  // Active Timer State
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const timerIntervalRef = useRef<any>(null);

  // Service Modal Edit State
  const [editingService, setEditingService] = useState<IService | null>(null);

  // Notes States
  const [loadingRemoveNote, setLoadingRemoveNote] = useState<number>(0);
  const [focusNotesInput, setFocusNotesInput] = useState(false);
  const [scrollEnabled, setScrollEnabled] = useState(true);

  // Tabs — rendered as a horizontal pager so the user can swipe between them.
  // All pages stay mounted; the pager's height follows the active page.
  const TAB_ORDER: AppointmentTabKey[] = ['work', 'photos', 'notes', 'info'];
  const { width: pageWidth, height: screenHeight } = useWindowDimensions();
  const pagerRef = useRef<ScrollView>(null);
  const [activeTab, setActiveTab] = useState<AppointmentTabKey>('work');
  // Height follows `settledTab`, which only changes once a swipe has finished, so the
  // outgoing page isn't clipped mid-gesture; the tab highlight (`activeTab`) updates live.
  const [settledTab, setSettledTab] = useState<AppointmentTabKey>('work');
  const [pageHeights, setPageHeights] = useState<Partial<Record<AppointmentTabKey, number>>>({});
  const [openStickyCount, setOpenStickyCount] = useState<number | null>(null);

  // Hero map: a fixed layer behind the ScrollView, taller than the hero by half a screen.
  // A pan gesture (same on iOS and Android) lets the user pull
  // the whole content down by up to half a screen; the map layer follows at half speed so
  // the visible window grows symmetrically around the address pin.
  const [heroHeight, setHeroHeight] = useState(0);
  const [actionBarHeight, setActionBarHeight] = useState(0);
  const insets = useSafeAreaInsets();
  const [heroMapLoaded, setHeroMapLoaded] = useState(false);
  const maxPull = screenHeight / 2;
  const mapHeight = heroHeight + maxPull;
  const scrollY = useSharedValue(0);
  const pullY = useSharedValue(0); // 0 = closed, maxPull = map fully open
  const pullStart = useSharedValue(0); // pullY at the moment the gesture started
  const touchStart = useSharedValue({ x: 0, y: 0 });
  // While the map is open the ScrollView must not scroll: a drag up has to close the map
  // only. Both used to react to the same drag, so the content travelled twice as far as
  // the map and ended up scrolled under the hero once the map had closed.
  const [heroOpen, setHeroOpen] = useState(false);

  // iOS bounce at both ends, except for a drag that starts at the very top: that one opens
  // the map, and a bounce there would move the content a second time. Android needs no such
  // care: its stretch doesn't change the offset and is dropped once the pull takes over.
  const [bounces, setBounces] = useState(false);
  const bouncesNow = useSharedValue(false);
  const updateBounces = (value: boolean) => {
    'worklet';
    if (bouncesNow.value === value) return;
    bouncesNow.value = value;
    runOnJS(setBounces)(value);
  };

  const onVerticalScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
      if (e.contentOffset.y > 1) updateBounces(true);
    },
    // Exactly at the top; a negative offset is still bouncing back and ends with momentum
    onEndDrag: (e) => {
      if (Math.abs(e.contentOffset.y) < 1) updateBounces(false);
    },
    onMomentumEnd: (e) => {
      if (e.contentOffset.y < 1) updateBounces(false);
    },
  });

  // Shared by both pull gestures (the whole screen and the handle under the top buttons)
  const pullOnStart = () => {
    'worklet';
    pullStart.value = pullY.value;
  };
  const pullOnUpdate = (e: { translationY: number }) => {
    'worklet';
    const raw = pullStart.value + e.translationY;
    if (raw <= 0) pullY.value = 0;
    else if (raw <= maxPull) pullY.value = raw;
    else pullY.value = maxPull + (raw - maxPull) * 0.25; // rubber-band past the open position
  };
  const pullOnEnd = (e: { velocityY: number }) => {
    'worklet';
    // Fling decides first; otherwise snap to whichever position is closer (opening is
    // made a little easier than closing so a modest pull is enough to reveal the map)
    let open: boolean;
    if (e.velocityY > 600) open = true;
    else if (e.velocityY < -600) open = false;
    else open = pullY.value > maxPull * (pullStart.value > 1 ? 0.5 : 0.35);
    pullY.value = withSpring(open ? maxPull : 0, { damping: 20, stiffness: 180, mass: 0.7, overshootClamping: true });
    runOnJS(setHeroOpen)(open);
  };
  const pullOnFinalize = (_: unknown, success: boolean) => {
    'worklet';
    if (!success) {
      const open = pullY.value > maxPull / 2;
      pullY.value = withSpring(open ? maxPull : 0, { damping: 20, stiffness: 180, mass: 0.7, overshootClamping: true });
      runOnJS(setHeroOpen)(open);
    }
  };

  const pullGesture = useMemo(
    () =>
      Gesture.Pan()
        .manualActivation(true)
        .onTouchesDown((e) => {
          const t = e.allTouches[0];
          if (t) touchStart.value = { x: t.x, y: t.y };
        })
        .onTouchesMove((e, state) => {
          const t = e.allTouches[0];
          if (!t) return;
          const dx = t.x - touchStart.value.x;
          const dy = t.y - touchStart.value.y;
          // Horizontal → the tab pager / swipe-to-delete rows own it
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
            state.fail();
            return;
          }
          const isOpen = pullY.value > 1;
          if (isOpen) {
            // While the map is open every vertical drag belongs to us (drag up closes it)
            if (Math.abs(dy) > 8) state.activate();
            return;
          }
          // Closed: upward, or not at the top → the ScrollView owns it
          if (dy < -4 || (dy > 8 && scrollY.value > 0)) {
            state.fail();
            return;
          }
          if (dy > 8 && scrollY.value <= 0) state.activate();
        })
        .onStart(pullOnStart)
        .onUpdate(pullOnUpdate)
        .onEnd(pullOnEnd)
        .onFinalize(pullOnFinalize),
    [maxPull],
  );

  // The empty space under the back / chat buttons: a dedicated handle. Its own detector sits
  // deeper than the screen-wide one, so it wins there and starts on a plain vertical move —
  // no need to hit a spot free of buttons, and no fight with the ScrollView.
  const handlePullGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .failOffsetX([-15, 15])
        .onStart(pullOnStart)
        .onUpdate((e) => {
          // Closed and scrolled down: the hero is partly off screen, a pull here would look odd
          if (pullStart.value <= 1 && scrollY.value > 0) return;
          pullOnUpdate(e);
        })
        .onEnd(pullOnEnd)
        .onFinalize(pullOnFinalize),
    [maxPull],
  );

  // Tags: on the whole job + on this appointment only (same split as the web); a tag on both shows once
  const jobTags = useMemo(() => appointment?.job?.tags ?? [], [appointment?.job?.tags]);
  const appointmentTags = useMemo(() => appointment?.tags ?? [], [appointment?.tags]);
  const effectiveTags = useMemo(() => {
    const map = new Map<number, ITag & { apptOnly: boolean }>();
    jobTags.forEach((t) => map.set(t.id, { ...t, apptOnly: false }));
    appointmentTags.forEach((t) => map.has(t.id) || map.set(t.id, { ...t, apptOnly: true }));
    return Array.from(map.values());
  }, [jobTags, appointmentTags]);

  // Back / chat float above the hero: they scroll away with it but ignore the pull
  const heroTopButtonsStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -scrollY.value }],
  }));

  const pulledContentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: pullY.value }],
  }));
  // The whole fixed background scrolls away with the content, otherwise its gradient would
  // show through the transparent bottom padding once the user scrolls to the end.
  // Past the top (iOS bounce) it stays put, so no gap opens above the map.
  const fixedBgStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, scrollY.value) }],
  }));
  const mapLayerStyle = useAnimatedStyle(() => {
    const base = -(mapHeight - heroHeight) / 2; // centre the tall image on the hero
    // Open up at half speed while pulling or bouncing (scrolling is handled by fixedBgStyle)
    return { transform: [{ translateY: base + (pullY.value + Math.max(0, -scrollY.value)) / 2 }] };
  });
  // The scrim thins out as the map opens so the revealed area reads as a map, not a dimmed banner
  const heroScrimStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, pullY.value / maxPull) * 0.5,
  }));

  // Tab tapped → the pager animates there and reports every intermediate offset on the way.
  // Those offsets must not move the highlight (it used to jump target → old → target).
  // Holds the tapped tab until the pager arrives or the user grabs it.
  const tapTargetRef = useRef<AppointmentTabKey | null>(null);

  const switchTab = (key: AppointmentTabKey) => {
    tapTargetRef.current = key === activeTab ? null : key;
    setActiveTab(key);
    setSettledTab(key);
    pagerRef.current?.scrollTo({ x: TAB_ORDER.indexOf(key) * pageWidth, animated: true });
  };

  const tabAtOffset = (x: number) => TAB_ORDER[Math.max(0, Math.min(TAB_ORDER.length - 1, Math.round(x / pageWidth)))];

  const onPagerScroll = (x: number) => {
    const target = tapTargetRef.current;
    if (target) {
      // Programmatic scroll: ignore until it reaches the tapped page
      if (Math.abs(x - TAB_ORDER.indexOf(target) * pageWidth) < 1) tapTargetRef.current = null;
      return;
    }
    const key = tabAtOffset(x);
    if (key !== activeTab) setActiveTab(key);
  };

  const onPagerSettled = (x: number) => {
    const key = tabAtOffset(x);
    setActiveTab(key);
    setSettledTab(key);
  };

  const onPageLayout = (key: AppointmentTabKey, height: number) => {
    setPageHeights((prev) => (prev[key] === height ? prev : { ...prev, [key]: height }));
  };

  // Fetch Appointment Details
  const fetchDetails = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await fetch(`${API_URL}/appointments/${id}`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Server returned status code ${response.status}`);
      }

      const data = await response.json();
      setAppointment(data);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load appointment details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id && token) {
      fetchDetails();
    }
  }, [id, token]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (id && token) {
        fetchDetails(true);
      }
    });
    return unsubscribe;
  }, [navigation, id, token]);

  // Opened from a push there may be nothing to go back to
  const leaveScreen = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as any));

  const deleteAppointment = async () => {
    if (deletingRef.current || !appointment || !token) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      const response = await fetch(`${API_URL}/appointments/${appointment.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/json' },
      });
      if (response.status === 403) throw new Error('You are not allowed to delete appointments.');
      if (!response.ok) throw new Error('Failed to delete the appointment. Please try again.');
      showToast({ message: 'Appointment deleted', type: 'success' });
      leaveScreen();
    } catch (err: any) {
      console.error(err);
      deletingRef.current = false;
      setDeleting(false);
      Alert.alert('Error', err.message || 'Failed to delete the appointment.');
    }
  };

  const handleDeletePress = () => {
    if (!appointment) return;
    const who = appointment.job.customer?.name || 'Unknown Client';
    const when = `${visitDateLabel(appointment.start)}, ${formatDate(appointment.start, 'h:mm A')}`;
    Alert.alert(
      'Delete appointment?',
      `${who} · ${when}\n\nIt will be removed from the schedule and assigned technicians will be notified. This can't be undone.`,
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: deleteAppointment },
      ],
    );
  };

  // ─── Real-time updates ─────────────────────────────────────────────────────
  // The socket payload is the schedule-shaped appointment, not the details shape this
  // screen renders, so on a match we just silently refetch. Our own edits echo back too
  // (the server no longer excludes the sender) — harmless, the refetch is idempotent.
  useSocketEvent<{ id: number }>('appointment.updated', (data) => {
    if (data?.id === Number(id) && token) fetchDetails(true);
  });

  useSocketEvent<{ appointmentId: number }>('appointment.deleted', (data) => {
    if (data?.appointmentId !== Number(id) || deletingRef.current) return;
    Alert.alert('Appointment removed', 'This appointment was deleted.', [{ text: 'OK', onPress: leaveScreen }]);
  });

  // Anything that happened while the socket was down is lost — reload after a reconnect
  useEffect(() => {
    if (reconnectCount > 0 && id && token) fetchDetails(true);
  }, [reconnectCount]);

  // Timer accumulation & ticking effect
  useEffect(() => {
    if (!appointment) return;

    const timers = appointment.timers || [];
    const activeTimer = timers.find((t) => !t.stopped_at);

    let baseSeconds = 0;
    timers.forEach((t) => {
      if (t.stopped_at) {
        const startMs = Date.parse(t.started_at);
        const stopMs = Date.parse(t.stopped_at);
        if (!isNaN(startMs) && !isNaN(stopMs)) {
          baseSeconds += Math.max(0, Math.floor((stopMs - startMs) / 1000));
        }
      }
    });

    if (activeTimer) {
      const startMs = Date.parse(activeTimer.started_at);
      const updateTicking = () => {
        const diffMs = Date.now() - startMs;
        setElapsedSeconds(baseSeconds + Math.max(0, Math.floor(diffMs / 1000)));
      };
      updateTicking();
      timerIntervalRef.current = setInterval(updateTicking, 1000);
    } else {
      setElapsedSeconds(baseSeconds);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    }

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [appointment]);

  // Status Update Flow (targetStatus sets a specific status directly, e.g. 2 = Finished)
  const updateAppointmentStatus = async (withSms: boolean, targetStatus?: number): Promise<boolean> => {
    if (statusLoading || !appointment) return false;
    setStatusLoading(true);
    try {
      const payload: { send_text: number; status?: number } = { send_text: withSms ? 1 : 0 };
      if (targetStatus !== undefined) payload.status = targetStatus;

      const response = await fetch(`${API_URL}/appointments/status/${appointment.id}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error('Status update failed');
      }

      await fetchDetails(true);
      return true;
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Failed to update status.');
      return false;
    } finally {
      setStatusLoading(false);
    }
  };

  const handleStatusPress = () => {
    if (!appointment) return;
    if (appointment.status === 0) {
      setOnMyWayMenuVisible(true);
    } else {
      updateAppointmentStatus(false);
    }
  };

  // Timer Toggle Flow
  const handleToggleTimer = async () => {
    if (timerLoading || !appointment) return;
    const timers = appointment.timers || [];
    const isRunning = timers.some((t) => !t.stopped_at);

    setTimerLoading(true);
    try {
      const response = await fetch(`${API_URL}/appointments/${appointment.id}/timer`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: isRunning ? 'stop' : 'start' }),
      });

      if (!response.ok) {
        throw new Error('Failed to toggle timer');
      }

      await fetchDetails(true);
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', err.message || 'Action failed.');
    } finally {
      setTimerLoading(false);
    }
  };

  const handleOpenEditTimeModal = () => {
    setEditTimeModalVisible(true);
  };

  // Service CRUD handlers
  const handleOpenAddService = () => {
    setEditingService(null);
    setServiceModalVisible(true);
  };

  const handleOpenEditService = (svc: IService) => {
    setEditingService(svc);
    setServiceModalVisible(true);
  };

  // Note Handlers
  const handleRemoveNote = (noteId: number) => {
    if (!token) return;

    Alert.alert(
      'Delete Note',
      'Are you sure you want to delete this note?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setLoadingRemoveNote(noteId);
            try {
              const response = await fetch(`${API_URL}/jobs/notes/${noteId}`, {
                method: 'DELETE',
                headers: {
                  'Authorization': `Bearer ${token}`,
                  'Accept': 'application/json',
                },
              });

              if (!response.ok) {
                if (response.status === 403) {
                  throw new Error('You are not allowed to delete this note');
                }
                throw new Error(`Failed to delete note: status ${response.status}`);
              }

              await fetchDetails(true);
              showToast({ message: 'Note deleted successfully', type: 'success' });
            } catch (err: any) {
              console.error(err);
              Alert.alert('Error', err.message || 'Something went wrong while deleting note.');
            } finally {
              setLoadingRemoveNote(0);
            }
          },
        },
      ]
    );
  };

  // ─── Loading State ──────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={{ alignItems: 'center', gap: 16 }}>
          <View style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: c.primaryMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <ActivityIndicator size="large" color={c.primary} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: '600', color: c.textMuted }}>
            Loading details...
          </Text>
        </View>
      </View>
    );
  }

  // ─── Error State ────────────────────────────────────────────────────────────
  if (error || !appointment) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg, paddingHorizontal: 32 }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={{
          alignItems: 'center',
          gap: 16,
          padding: 32,
          backgroundColor: c.card,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: c.cardBorder,
        }}>
          <View style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: c.dangerMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <SymbolView
              name={{ ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }}
              size={28}
              tintColor={c.danger}
            />
          </View>
          <Text style={{ fontSize: 16, fontWeight: '700', color: c.text, textAlign: 'center' }}>
            Something went wrong
          </Text>
          <Text style={{ fontSize: 13, color: c.textMuted, textAlign: 'center' }}>
            {error || 'Appointment data is empty.'}
          </Text>
          <Pressable
            onPress={() => fetchDetails()}
            style={({ pressed }) => ({
              backgroundColor: c.primary,
              paddingVertical: 12,
              paddingHorizontal: 32,
              borderRadius: 12,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>Try Again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ─── Computed Values ────────────────────────────────────────────────────────
  const isTimerRunning = appointment.timers?.some((t) => !t.stopped_at);
  const statusConfig = [
    { label: 'Scheduled', color: c.primary, gradient: c.heroGradient, icon: { ios: 'car.fill', android: 'local_shipping', web: 'local_shipping' } as const, action: 'On My Way' },
    { label: 'Active', color: c.success, gradient: c.heroGradientSuccess, icon: { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' } as const, action: 'Finish' },
    { label: 'Finished', color: c.warning, gradient: c.heroGradientWarning, icon: { ios: 'arrow.counterclockwise.circle.fill', android: 'replay', web: 'replay' } as const, action: 'Reactivate' },
  ];
  const currentStatus = statusConfig[appointment.status] || statusConfig[0];
  const customer = appointment.job.customer;
  const customerName = customer?.name || 'Unknown Client';
  const notes = appointment.job.notes || [];
  const lastNote = notes.length > 0 ? notes[notes.length - 1] : null;

  const heroMapUrl = heroHeight
    ? buildStaticMapUrl({
        lat: appointment.job.address?.lat,
        lon: appointment.job.address?.lon,
        width: pageWidth,
        height: mapHeight,
        isDark,
        markerColor: currentStatus.color,
      })
    : null;

  const tabs: TabDef[] = [
    { key: 'work', label: 'Work', icon: { ios: 'wrench.and.screwdriver.fill', android: 'build', web: 'build' } },
    { key: 'photos', label: 'Photos', icon: { ios: 'photo.fill', android: 'photo', web: 'photo' }, badge: appointment.job.images?.length },
    {
      key: 'notes',
      label: 'Notes',
      icon: { ios: 'note.text', android: 'note', web: 'note' },
      badge: (appointment.job.notes?.length || 0) + (openStickyCount || 0),
    },
    { key: 'info', label: 'Info', icon: { ios: 'info.circle.fill', android: 'info', web: 'info' } },
  ];

  const formatTime = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h > 0 ? h.toString().padStart(2, '0') + ':' : ''}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // ─── RENDER ─────────────────────────────────────────────────────────────────
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />

      {/* ═══ FIXED MAP LAYER (behind the ScrollView) ═══════════════════════════ */}
      {/* Gradient fills the whole area as the fallback; the map image is centred on the hero */}
      <Animated.View pointerEvents="none" style={[styles.heroFixedBg, { height: mapHeight + screenHeight / 2 }, fixedBgStyle]}>
        <LinearGradient colors={currentStatus.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroLayer} />
        {heroMapUrl && (
          <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: mapHeight }, mapLayerStyle]}>
            <Image
              source={{ uri: heroMapUrl }}
              style={[styles.heroLayer, { opacity: heroMapLoaded ? 1 : 0 }]}
              resizeMode="cover"
              onLoad={() => setHeroMapLoaded(true)}
              onError={() => setHeroMapLoaded(false)}
            />
          </Animated.View>
        )}
      </Animated.View>

      <GestureDetector gesture={pullGesture}>
        <Animated.View style={[{ flex: 1 }, pulledContentStyle]}>
          <Animated.ScrollView
            scrollEnabled={scrollEnabled && !heroOpen}
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1 }}
            showsVerticalScrollIndicator={false}
            stickyHeaderIndices={[1]}
            onScroll={onVerticalScroll}
            scrollEventThrottle={16}
            bounces={bounces}
            overScrollMode="auto"
          >
            {/* Child 0: hero + actions + timer. Child 1: sticky tab bar. Child 2: tab content. */}
            <View>
              {/* ═══ HERO SECTION (transparent — the fixed map layer shows through) ═════ */}
              <Animated.View entering={FadeInDown.duration(500)}>
                <View style={styles.heroSection} onLayout={(e) => setHeroHeight(Math.round(e.nativeEvent.layout.height))}>
                  {/* Scrim so white text stays readable over the map; scrolls with the hero text */}
                  {heroMapUrl && heroMapLoaded && (
                    <Animated.View style={[styles.heroLayer, heroScrimStyle]}>
                      <LinearGradient
                        colors={['rgba(2,6,23,0)', 'rgba(2,6,23,0.35)', 'rgba(2,6,23,0.85)']}
                        locations={[0, 0.5, 1]}
                        style={styles.heroLayer}
                      />
                    </Animated.View>
                  )}

                  {/* Drag handle: the space under the back / chat buttons (they float above it, fixed).
                      Nothing interactive here, so a pull down always opens the map. */}
                  <GestureDetector gesture={handlePullGesture}>
                    <View style={{ height: HERO_TOP_BUTTONS + HERO_HANDLE_SPACE }} />
                  </GestureDetector>

                  {/* Customer: name + jobs count open the profile, the pencil edits the customer (as in the Info tab) */}
                  <View style={styles.heroCustomerRow}>
                    <Pressable
                      onPress={() => customer && router.push(`/customer/${customer.id}` as any)}
                      disabled={!customer}
                      style={({ pressed }) => [{ flex: 1, gap: 6 }, pressed && { opacity: 0.7 }]}
                    >
                      <Text style={styles.heroCustomerName} numberOfLines={2}>
                        {customerName}
                      </Text>
                      {customer && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <View style={styles.heroJobsChip}>
                            <Text style={styles.heroJobsChipText}>
                              {customer.jobsCount ?? 0} {customer.jobsCount === 1 ? 'job' : 'jobs'}
                            </Text>
                          </View>
                          <Text style={styles.heroProfileLink}>View profile ›</Text>
                        </View>
                      )}
                    </Pressable>
                    {customer && (
                      <Pressable
                        onPress={() =>
                          router.push({
                            pathname: '/customer/edit',
                            params: { id: customer.id, name: customer.name, phone: customer.phone || '', email: customer.email || '' },
                          })
                        }
                        style={({ pressed }) => [styles.heroBackBtn, { marginBottom: 0 }, pressed && { opacity: 0.7 }]}
                        hitSlop={8}
                      >
                        <SymbolView name={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }} size={16} tintColor="#ffffff" />
                      </Pressable>
                    )}
                  </View>
                </View>
              </Animated.View>

              <View style={{ backgroundColor: c.bg, paddingBottom: lastNote ? 4 : 12 }}>
                {/* ═══ VISIT CARD: where → when → reschedule / new visit ══════════════════ */}
                <View style={[styles.visitCard, { backgroundColor: c.card, borderColor: c.cardBorder }]}>
                  {appointment.job.address?.full && (
                    <>
                      {/* Address — tap opens maps, copy button copies to clipboard */}
                      <Pressable
                        onPress={() => {
                          const address = encodeURIComponent(appointment.job.address!.full);
                          let url = '';
                          if (navigationMap === 'google') {
                            url = `https://www.google.com/maps/dir/?api=1&destination=${address}`;
                          } else {
                            url = Platform.select({
                              ios: `maps://app?daddr=${address}`,
                              android: `google.navigation:q=${address}`,
                              default: `https://www.google.com/maps/dir/?api=1&destination=${address}`,
                            }) || '';
                          }
                          Linking.openURL(url);
                        }}
                        style={({ pressed }) => [styles.visitRow, pressed && { opacity: 0.6 }]}
                      >
                        <Text style={[styles.addressText, { color: c.text }]} numberOfLines={2}>
                          {appointment.job.address.full}
                        </Text>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            Clipboard.setStringAsync(appointment.job.address!.full);
                            showToast({ message: 'Address copied to clipboard', type: 'success' });
                          }}
                          style={({ pressed }) => [styles.addressCopyBtn, { backgroundColor: c.primaryMuted }, pressed && { opacity: 0.6 }]}
                          hitSlop={6}
                        >
                          <SymbolView name={{ ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }} size={14} tintColor={c.primary} />
                        </Pressable>
                      </Pressable>
                      <View style={[styles.visitDivider, { backgroundColor: c.divider }]} />
                    </>
                  )}

                  {/* Date & time — tap opens the job history */}
                  <Pressable
                    onPress={() => setJobHistoryModalVisible(true)}
                    style={({ pressed }) => [styles.visitRow, pressed && { opacity: 0.6 }]}
                  >
                    <SymbolView name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }} size={18} tintColor={c.primary} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                        <Text style={[styles.visitTimeText, { color: c.text, flex: 1 }]} numberOfLines={1}>
                          {visitDateLabel(appointment.start)} · {formatDate(appointment.start, 'h:mm A')} – {formatDate(appointment.end, 'h:mm A')}
                        </Text>
                        {/* Duration sits opposite the time, on the same line */}
                        <Text style={{ fontSize: 13, fontWeight: '700', color: c.textMuted }}>
                          {visitDurationLabel(appointment.start, appointment.end)}
                        </Text>
                      </View>
                      {/* Visits of this job + History right after it: the history lists exactly those visits */}
                      <Text style={{ fontSize: 12, fontWeight: '600', color: c.textMuted }}>
                        {visitsCountLabel(appointment.job.appointments?.length)}History ›
                      </Text>
                    </View>
                  </Pressable>

                  {/* Actions about the time: book a new visit from this one / move it */}
                  <View style={styles.visitActions}>
                    <Pressable
                      onPress={() => setCopyModalVisible(true)}
                      style={({ pressed }) => [styles.visitActionBtn, { backgroundColor: c.primaryMuted }, pressed && { opacity: 0.7 }]}
                    >
                      <SymbolView name={{ ios: 'calendar.badge.plus', android: 'calendar_add_on', web: 'calendar_add_on' }} size={15} tintColor={c.primary} />
                      <Text style={[styles.visitActionText, { color: c.primary }]}>New visit</Text>
                    </Pressable>
                    <Pressable
                      onPress={handleOpenEditTimeModal}
                      style={({ pressed }) => [styles.visitActionBtn, { backgroundColor: c.primaryMuted }, pressed && { opacity: 0.7 }]}
                    >
                      <SymbolView name={{ ios: 'calendar.badge.clock', android: 'edit_calendar', web: 'edit_calendar' }} size={15} tintColor={c.primary} />
                      <Text style={[styles.visitActionText, { color: c.primary }]}>Reschedule</Text>
                    </Pressable>
                  </View>
                </View>

                {/* ═══ TIMER BANNER ══════════════════════════════════════════════════════ */}
                {companySettings?.timerEnabled === 'true' && (
                  <Animated.View entering={FadeInDown.duration(500).delay(200)} style={{ paddingHorizontal: 16, marginTop: 12 }}>
                    <Pressable
                      onPress={() => setHistoryModalVisible(true)}
                      style={({ pressed }) => [
                        styles.timerBanner,
                        {
                          backgroundColor: c.card,
                          borderColor: isTimerRunning ? c.success : c.cardBorder,
                          borderWidth: isTimerRunning ? 1.5 : 1,
                        },
                        pressed && { opacity: 0.9 },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                        {isTimerRunning ? (
                          <PulsingDot color={c.success} />
                        ) : (
                          <SymbolView
                            name={{ ios: 'clock.fill', android: 'schedule', web: 'schedule' }}
                            size={18}
                            tintColor={c.textMuted}
                          />
                        )}
                        <Text style={[
                          styles.timerText,
                          { color: isTimerRunning ? c.success : c.textMuted, fontVariant: ['tabular-nums'] },
                        ]}>
                          {formatTime(elapsedSeconds)}
                        </Text>
                      </View>
                      <View style={[styles.timerHistoryBtn, { backgroundColor: c.primaryMuted }]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: c.primary }}>History</Text>
                        <SymbolView
                          name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                          size={10}
                          tintColor={c.primary}
                        />
                      </View>
                    </Pressable>
                  </Animated.View>
                )}

                {/* ═══ LATEST NOTE ═══════════════════════════════════════════════════════ */}
                {lastNote && (
                  <Animated.View entering={FadeInDown.duration(350).delay(150)} style={{ paddingHorizontal: 18, marginTop: 14 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <SymbolView name={{ ios: 'note.text', android: 'note', web: 'note' }} size={12} tintColor={c.textMuted} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                          Latest Note
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          setFocusNotesInput(false);
                          setNotesModalVisible(true);
                        }}
                        hitSlop={8}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 3, opacity: pressed ? 0.6 : 1 })}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '600', color: c.primary }}>
                          {notes.length > 1 ? `All notes (${notes.length})` : 'Open'}
                        </Text>
                        <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={10} tintColor={c.primary} />
                      </Pressable>
                    </View>
                    <SwipeableNote
                      note={lastNote}
                      isSelf={user?.id !== undefined && lastNote.creator?.id === user.id}
                      canDelete={false}
                      onDelete={() => {}}
                      loadingRemove={false}
                      c={c}
                      isDark={isDark}
                      formatDate={formatDate}
                      setScrollEnabled={setScrollEnabled}
                    />
                  </Animated.View>
                )}

              </View>
            </View>

            {/* ═══ TAB BAR (sticky) ═════════════════════════════════════════════════ */}
            <AppointmentTabBar tabs={tabs} active={activeTab} onChange={switchTab} isDark={isDark} />

            {/* ═══ TAB CONTENT (horizontal pager) ══════════════════════════════════ */}
            <ScrollView
              ref={pagerRef}
              horizontal
              pagingEnabled
              scrollEnabled={scrollEnabled}
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={(e) => onPagerScroll(e.nativeEvent.contentOffset.x)}
              onScrollBeginDrag={() => (tapTargetRef.current = null)}
              onMomentumScrollEnd={(e) => onPagerSettled(e.nativeEvent.contentOffset.x)}
              contentContainerStyle={{ alignItems: 'flex-start' }}
              style={{ height: pageHeights[settledTab], overflow: 'hidden', backgroundColor: c.bg }}
            >
              <View style={{ width: pageWidth }} onLayout={(e) => onPageLayout('work', e.nativeEvent.layout.height)}>
                <View style={styles.tabPage}>
                  <WorkTab
                    appointment={appointment}
                    token={token}
                    isDark={isDark}
                    formatDate={formatDate}
                    onAddService={handleOpenAddService}
                    onEditService={handleOpenEditService}
                    onRefresh={() => fetchDetails(true)}
                    setScrollEnabled={setScrollEnabled}
                  />
                </View>
              </View>
              <View style={{ width: pageWidth }} onLayout={(e) => onPageLayout('photos', e.nativeEvent.layout.height)}>
                <View style={styles.tabPage}>
                  <PhotosTab appointment={appointment} token={token} isDark={isDark} onRefresh={() => fetchDetails(true)} />
                </View>
              </View>
              <View style={{ width: pageWidth }} onLayout={(e) => onPageLayout('notes', e.nativeEvent.layout.height)}>
                <View style={styles.tabPage}>
                  <NotesTab
                    appointment={appointment}
                    token={token}
                    isDark={isDark}
                    formatDate={formatDate}
                    onOpenNotesChat={(focusInput) => {
                      setFocusNotesInput(focusInput);
                      setNotesModalVisible(true);
                    }}
                    onRemoveNote={handleRemoveNote}
                    loadingRemoveNote={loadingRemoveNote}
                    setScrollEnabled={setScrollEnabled}
                    onStickyCountChange={setOpenStickyCount}
                  />
                </View>
              </View>
              <View style={{ width: pageWidth }} onLayout={(e) => onPageLayout('info', e.nativeEvent.layout.height)}>
                <View style={styles.tabPage}>
                  <InfoTab
                    appointment={appointment}
                    token={token}
                    isDark={isDark}
                    onRefresh={() => fetchDetails(true)}
                    onDelete={isStaff ? handleDeletePress : undefined}
                    deleting={deleting}
                  />
                </View>
              </View>
            </ScrollView>

            {/* Opaque filler: covers the fixed gradient layer below short pages and at the very end of long ones */}
            <View style={{ flexGrow: 1, minHeight: 40 + actionBarHeight, backgroundColor: c.bg }} />
          </Animated.ScrollView>
        </Animated.View>
      </GestureDetector>

      {/* Back button; on the right — this appointment in the staff chat. Outside the pull: stays put while the map opens */}
      <Animated.View pointerEvents="box-none" style={[styles.heroTopButtons, heroTopButtonsStyle]}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.heroBackBtn, { backgroundColor: heroBtnBg }, pressed && { opacity: 0.7 }]}
          hitSlop={12}
        >
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            size={18}
            tintColor="#ffffff"
          />
        </Pressable>
        {/* Tags of the job + this appointment; a tap opens the tag picker */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1, marginHorizontal: 10 }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 36 }}
        >
          {effectiveTags.length === 0 ? (
            <Pressable
              onPress={() => setTagsModalVisible(true)}
              hitSlop={6}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 12, borderRadius: 14, backgroundColor: heroBtnBg, opacity: pressed ? 0.7 : 1 })}
            >
              <SymbolView name={{ ios: 'tag', android: 'sell', web: 'sell' }} size={12} tintColor="#ffffff" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>Add tag</Text>
            </Pressable>
          ) : (
            effectiveTags.map((tag) => (
              <Pressable
                key={tag.id}
                onPress={() => setTagsModalVisible(true)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: tag.color || c.primary, opacity: pressed ? 0.7 : 1 })}
              >
                {tag.apptOnly && <SymbolView name={{ ios: 'calendar', android: 'event', web: 'event' }} size={11} tintColor="#ffffff" />}
                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: '#ffffff' }}>{tag.title}</Text>
              </Pressable>
            ))
          )}
        </ScrollView>
        <ChatEntityButton
          entity={{ type: 'appointment', id: appointment.id }}
          suggestedUserIds={appointment.techs?.map((t) => t.id) ?? []}
          tint="#ffffff"
          background={heroBtnBg}
        />
      </Animated.View>

      <AppointmentActionBar
        status={appointment.status}
        statusActionLabel={currentStatus.action}
        statusIcon={currentStatus.icon}
        statusLoading={statusLoading}
        onStatusPress={handleStatusPress}
        showTimer={appointment.status === 1 && companySettings?.timerEnabled === 'true'}
        isTimerRunning={!!isTimerRunning}
        timerLoading={timerLoading}
        onToggleTimer={handleToggleTimer}
        onPayPress={() => setPayModalVisible(true)}
        isDark={isDark}
        bottomInset={insets.bottom}
        onHeightChange={setActionBarHeight}
      />

      <OnMyWayPopover
        visible={onMyWayMenuVisible}
        onClose={() => setOnMyWayMenuVisible(false)}
        onSelect={(withSms) => {
          setOnMyWayMenuVisible(false);
          updateAppointmentStatus(withSms);
        }}
        customerName={customer?.name}
        customerPhone={customer?.phone}
        bottomOffset={actionBarHeight + 4}
        maxWidth={pageWidth - 32}
        isDark={isDark}
      />

      {/* ═══ MODAL COMPONENTS ══════════════════════════════════════════════════ */}

      {/* MODAL 1: Create Copy */}
      <CopyModal
        visible={copyModalVisible}
        onClose={() => setCopyModalVisible(false)}
        appointment={appointment}
        token={token}
        isDark={isDark}
      />

      {/* MODAL 2: Payment */}
      <PaymentModal
        visible={payModalVisible}
        onClose={() => setPayModalVisible(false)}
        appointment={appointment}
        token={token}
        isDark={isDark}
        companySettings={companySettings}
        shouldPromptFinish={(newRemaining) =>
          newRemaining <= 0 &&
          appointment.status !== 2 &&
          user?.settings?.finishAppointmentPrompt !== 'false'
        }
        onSuccess={(result) => {
          fetchDetails(true);
          if (
            result &&
            result.newRemaining <= 0 &&
            appointment.status !== 2 &&
            user?.settings?.finishAppointmentPrompt !== 'false'
          ) {
            setFinishPromptTotalPaid(result.totalPaid);
            // Let the payment modal finish dismissing before presenting the next Modal on iOS
            setTimeout(() => setFinishPromptVisible(true), 320);
          }
        }}
      />

      {/* MODAL 2B: Prompt to finish appointment after full payment */}
      <FinishAppointmentModal
        visible={finishPromptVisible}
        onClose={() => {
          if (!statusLoading) setFinishPromptVisible(false);
        }}
        onConfirm={async () => {
          const ok = await updateAppointmentStatus(false, 2);
          if (ok) setFinishPromptVisible(false);
        }}
        isLoading={statusLoading}
        totalPaid={finishPromptTotalPaid}
        isDark={isDark}
        bottomInset={insets.bottom}
      />

      {/* MODAL 3: Timer History */}
      <TimerHistoryModal
        visible={historyModalVisible}
        onClose={() => setHistoryModalVisible(false)}
        appointment={appointment}
        isDark={isDark}
        formatDate={formatDate}
        elapsedSeconds={elapsedSeconds}
      />

      {/* MODAL 4: Job Appointments History */}
      <JobHistoryModal
        visible={jobHistoryModalVisible}
        onClose={() => setJobHistoryModalVisible(false)}
        appointment={appointment}
        isDark={isDark}
        formatDate={formatDate}
      />

      {/* MODAL 5: Add/Edit Service */}
      <ServiceModal
        visible={serviceModalVisible}
        onClose={() => setServiceModalVisible(false)}
        editingService={editingService}
        appointment={appointment}
        token={token}
        companyServices={companyServices || []}
        isDark={isDark}
        onSuccess={() => fetchDetails(true)}
      />

      <TagsModal
        visible={tagsModalVisible}
        onClose={() => setTagsModalVisible(false)}
        appointmentId={appointment.id}
        jobTags={jobTags}
        appointmentTags={appointmentTags}
        token={token}
        isDark={isDark}
        onSuccess={() => fetchDetails(true)}
      />

      {/* MODAL 6: Notes Chat */}
      <NotesChatModal
        visible={notesModalVisible}
        onClose={() => setNotesModalVisible(false)}
        appointment={appointment}
        token={token}
        user={user}
        isDark={isDark}
        formatDate={formatDate}
        onSuccess={() => fetchDetails(true)}
        autoFocusInput={focusNotesInput}
      />

      {/* MODAL: Edit Time */}
      <EditTimeModal
        visible={editTimeModalVisible}
        onClose={() => setEditTimeModalVisible(false)}
        appointment={appointment}
        token={token}
        isDark={isDark}
        formatDate={formatDate}
        onSuccess={() => fetchDetails(true)}
      />
    </View>
  );
}
