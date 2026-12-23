import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import { AppTheme, NavigationMap, useSettings } from '@/context/SettingsContext';
import { useToast } from '@/context/ToastContext';
import {
  dateToTimeString,
  formatScheduleStatus,
  formatTime12h,
  getDeviceTimezone,
  isWithinLocationSchedule,
  LocationSharingConfig,
  parseLocationSharingConfig,
  timeStringToDate,
  WEEKDAY_CHIPS,
} from '@/utils/locationSharing';
import { isLocationTrackingSupported, requestLocationPermissions } from '@/utils/locationTracking';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { SymbolView } from 'expo-symbols';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Linking, NativeModules, Platform, Pressable, ScrollView, StyleSheet, Switch } from 'react-native';

interface SegmentedControlProps<T> {
  options: { label: string; value: T }[];
  selectedValue: T;
  onSelect: (value: T) => void;
}

function SegmentedControl<T>({ options, selectedValue, onSelect }: SegmentedControlProps<T>) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const containerBg = isDark ? '#27272a' : '#f1f5f9';
  const activeBg = isDark ? '#3f3f46' : '#ffffff';
  const activeText = isDark ? '#f4f4f5' : '#0f172a';
  const inactiveText = isDark ? '#71717a' : '#64748b';

  return (
    <View style={[styles.segmentContainer, { backgroundColor: containerBg }]} lightColor="transparent" darkColor="transparent">
      {options.map((option) => {
        const isActive = option.value === selectedValue;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => onSelect(option.value)}
            style={[
              styles.segmentButton,
              isActive && [styles.segmentButtonActive, { backgroundColor: activeBg }],
            ]}
          >
            <Text
              style={[
                styles.segmentText,
                { color: isActive ? activeText : inactiveText, fontWeight: isActive ? '600' : '400' },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SettingRow({
  iconName,
  title,
  subtitle,
  rightElement,
}: {
  iconName: any;
  title: string;
  subtitle?: string;
  rightElement: React.ReactNode;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  return (
    <View style={styles.row} lightColor="#ffffff" darkColor="#18181b">
      <View style={styles.rowLeft} lightColor="transparent" darkColor="transparent">
        <View
          style={styles.iconContainer}
          lightColor={isDark ? '#27272a' : '#f1f5f9'}
          darkColor={isDark ? '#27272a' : '#f1f5f9'}
        >
          <SymbolView
            name={iconName}
            size={18}
            tintColor={Colors[colorScheme].tint}
          />
        </View>
        <View style={{ flex: 1 }} lightColor="transparent" darkColor="transparent">
          <Text style={[styles.rowTitle, { color: Colors[colorScheme].text }]}>{title}</Text>
          {subtitle ? (
            <Text style={[styles.rowSubtitle, { color: isDark ? '#a1a1aa' : '#64748b' }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.rowRight} lightColor="transparent" darkColor="transparent">
        {rightElement}
      </View>
    </View>
  );
}

function SettingSection({ title, children }: { title: string; children: React.ReactNode }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  return (
    <View style={styles.section} lightColor="transparent" darkColor="transparent">
      <Text style={[styles.sectionHeader, { color: isDark ? '#71717a' : '#64748b' }]}>{title}</Text>
      <View
        style={[styles.sectionCard, { borderColor: isDark ? '#27272a' : '#e2e8f0', borderWidth: 1 }]}
        lightColor="#ffffff"
        darkColor="#18181b"
      >
        {(() => {
          const validChildren = React.Children.toArray(children);
          return validChildren.map((child, index) => {
            const isLast = index === validChildren.length - 1;
            return (
              <View key={index} lightColor="transparent" darkColor="transparent">
                {child}
                {!isLast && (
                  <View
                    style={styles.rowSeparator}
                    lightColor="#e2e8f0"
                    darkColor="#27272a"
                  />
                )}
              </View>
            );
          });
        })()}
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const { theme, setTheme, navigationMap, setNavigationMap } = useSettings();
  const { logout, user, updateUserSetting, updateLocationSharingSettings } = useAuth();
  const { showToast } = useToast();
  const colorScheme = useColorScheme();
  const bg = Colors[colorScheme].background;
  const isDark = colorScheme === 'dark';

  const [savingLocation, setSavingLocation] = useState(false);
  const [activeTimePicker, setActiveTimePicker] = useState<'start' | 'end' | null>(null);
  const [draftTime, setDraftTime] = useState<Date | null>(null);
  const [fullScreenCallsAllowed, setFullScreenCallsAllowed] = useState<boolean>(true);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const check = () => {
      NativeModules.VoicePnBridge?.canUseFullScreenIntent?.()
        .then((allowed: boolean) => setFullScreenCallsAllowed(allowed !== false))
        .catch(() => setFullScreenCallsAllowed(true));
    };
    check();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => sub.remove();
  }, []);

  const locationConfig = useMemo(
    () => parseLocationSharingConfig(user?.settings?.locationSharing),
    [user?.settings?.locationSharing],
  );
  const locationActiveNow = isWithinLocationSchedule(locationConfig);
  const locationStatusText = formatScheduleStatus(locationConfig);

  const saveLocationPatch = async (patch: Partial<LocationSharingConfig>) => {
    setSavingLocation(true);
    try {
      const saved = await updateLocationSharingSettings({
        ...locationConfig,
        timezone: locationConfig.timezone || getDeviceTimezone(),
        ...patch,
      });
      if (!saved) {
        showToast({ message: 'Could not save location setting', type: 'error' });
      }
    } finally {
      setSavingLocation(false);
    }
  };

  const handleToggleLocationEnabled = async (nextEnabled: boolean) => {
    if (!nextEnabled) {
      await saveLocationPatch({ enabled: false });
      return;
    }

    if (isLocationTrackingSupported) {
      const perms = await requestLocationPermissions();
      if (!perms.foreground) {
        Alert.alert(
          'Location Permission Required',
          'Please enable Location Access in your device settings to share your live location with the team.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) },
          ],
        );
        return;
      }
      if (!perms.background) {
        Alert.alert(
          'Background Location Optional',
          'You granted "While Using App". Your location will update while ApexFlow is open. To keep updating when minimized, choose "Always" in device settings.',
          [
            { text: 'OK' },
            { text: 'Device Settings', onPress: () => Linking.openSettings().catch(() => {}) },
          ],
        );
      }
    }

    await saveLocationPatch({ enabled: true, timezone: getDeviceTimezone() });
  };

  const handleToggleDay = (day: number) => {
    const exists = locationConfig.days.includes(day);
    const nextDays = exists
      ? locationConfig.days.filter((d) => d !== day)
      : [...locationConfig.days, day].sort((a, b) => a - b);
    saveLocationPatch({ days: nextDays });
  };

  const openTimePicker = (field: 'start' | 'end') => {
    if (activeTimePicker === field) {
      setActiveTimePicker(null);
      setDraftTime(null);
      return;
    }
    setDraftTime(timeStringToDate(field === 'start' ? locationConfig.startTime : locationConfig.endTime));
    setActiveTimePicker(field);
  };

  const handleTimeChange = (field: 'start' | 'end', event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') {
      setActiveTimePicker(null);
      setDraftTime(null);
      if (event.type === 'dismissed' || !selected) return;
      const hhmm = dateToTimeString(selected);
      saveLocationPatch(field === 'start' ? { startTime: hhmm } : { endTime: hhmm });
      return;
    }
    if (selected) {
      setDraftTime(selected);
    }
  };

  const confirmIosTimePicker = () => {
    if (activeTimePicker && draftTime) {
      const hhmm = dateToTimeString(draftTime);
      saveLocationPatch(activeTimePicker === 'start' ? { startTime: hhmm } : { endTime: hhmm });
    }
    setActiveTimePicker(null);
    setDraftTime(null);
  };

  // Server-side user settings; missing means on — the backend defaults both to 'true'
  const isOn = (key: string) => user?.settings?.[key] !== 'false';
  const toggleSetting = async (key: string, enabled: boolean) => {
    const saved = await updateUserSetting(key, enabled ? 'true' : 'false');
    if (!saved) showToast({ message: 'Could not save the setting', type: 'error' });
  };
  const notificationSwitch = (key: string) => (
    <Switch
      value={isOn(key)}
      onValueChange={(enabled) => toggleSetting(key, enabled)}
      trackColor={{ true: Colors[colorScheme].tint }}
    />
  );

  const themeOptions: { label: string; value: AppTheme }[] = [
    { label: 'System', value: 'system' },
    { label: 'Light', value: 'light' },
    { label: 'Dark', value: 'dark' },
  ];

  const mapOptions: { label: string; value: NavigationMap }[] = [
    { label: 'Apple', value: 'apple' },
    { label: 'Google', value: 'google' },
  ];

  const handleLogout = () => {
    Alert.alert(
      'Log Out',
      'Are you sure you want to log out of your account?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log Out', onPress: logout, style: 'destructive' },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: bg }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <SettingSection title="Appearance">
        <SettingRow
          iconName={{
            ios: 'paintbrush',
            android: 'palette',
            web: 'palette',
          }}
          title="App Theme"
          rightElement={
            <SegmentedControl
              options={themeOptions}
              selectedValue={theme}
              onSelect={setTheme}
            />
          }
        />
      </SettingSection>

      <SettingSection title="Navigation">
        <SettingRow
          iconName={{
            ios: 'map',
            android: 'map',
            web: 'map',
          }}
          title="Preferred Maps"
          rightElement={
            <SegmentedControl
              options={mapOptions}
              selectedValue={navigationMap}
              onSelect={setNavigationMap}
            />
          }
        />
      </SettingSection>

      <SettingSection title="Notifications">
        <SettingRow
          iconName={{
            ios: 'bell',
            android: 'notifications',
            web: 'notifications',
          }}
          title="Push Notifications"
          rightElement={notificationSwitch('pushNotifications')}
        />
        <SettingRow
          iconName={{
            ios: 'envelope',
            android: 'mail',
            web: 'mail',
          }}
          title="Email Notifications"
          rightElement={notificationSwitch('emailNotifications')}
        />
        {Platform.OS === 'android' && (
          <SettingRow
            iconName={{
              ios: 'phone.badge.waveform',
              android: 'ring_volume',
              web: 'ring_volume',
            }}
            title="Lock Screen Call Alerts"
            subtitle={
              fullScreenCallsAllowed
                ? 'Incoming calls wake your screen while locked'
                : 'Enable Full-screen notifications so calls wake your locked screen'
            }
            rightElement={
              <Pressable
                onPress={() => NativeModules.VoicePnBridge?.openFullScreenIntentSettings?.().catch(() => {})}
                style={({ pressed }) => ({
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 8,
                  backgroundColor: fullScreenCallsAllowed
                    ? isDark ? '#27272a' : '#f1f5f9'
                    : Colors[colorScheme].tint,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: fullScreenCallsAllowed ? (isDark ? '#a1a1aa' : '#475569') : '#ffffff',
                  }}
                >
                  {fullScreenCallsAllowed ? 'Enabled' : 'Enable'}
                </Text>
              </Pressable>
            }
          />
        )}
      </SettingSection>

      <SettingSection title="Appointments">
        <SettingRow
          iconName={{
            ios: 'checkmark.circle',
            android: 'check_circle',
            web: 'check_circle',
          }}
          title="Ask to close appointment after full payment"
          subtitle="Shows a prompt to finish the appointment once the balance is fully paid"
          rightElement={notificationSwitch('finishAppointmentPrompt')}
        />
      </SettingSection>

      <SettingSection title="Location Sharing">
        <SettingRow
          iconName={{
            ios: 'location.fill',
            android: 'my_location',
            web: 'my_location',
          }}
          title="Share My Location"
          subtitle={locationStatusText}
          rightElement={
            <Switch
              value={locationConfig.enabled}
              disabled={savingLocation}
              onValueChange={handleToggleLocationEnabled}
              trackColor={{ true: locationActiveNow ? '#10b981' : Colors[colorScheme].tint }}
            />
          }
        />

        {locationConfig.enabled && (
          <SettingRow
            iconName={{
              ios: 'person.2.fill',
              android: 'group',
              web: 'group',
            }}
            title="Visible to Technicians"
            subtitle="Dispatchers and admins can always see you during active hours"
            rightElement={
              <Switch
                value={locationConfig.shareWithTechnicians}
                disabled={savingLocation}
                onValueChange={(val) => saveLocationPatch({ shareWithTechnicians: val })}
                trackColor={{ true: Colors[colorScheme].tint }}
              />
            }
          />
        )}

        {locationConfig.enabled && (
          <SettingRow
            iconName={{
              ios: 'clock',
              android: 'schedule',
              web: 'schedule',
            }}
            title="Working Hours Schedule"
            subtitle="Automatically stop sharing outside your work hours"
            rightElement={
              <Switch
                value={locationConfig.scheduleEnabled}
                disabled={savingLocation}
                onValueChange={(val) => saveLocationPatch({ scheduleEnabled: val })}
                trackColor={{ true: Colors[colorScheme].tint }}
              />
            }
          />
        )}

        {locationConfig.enabled && locationConfig.scheduleEnabled && (
          <View style={styles.scheduleBlock} lightColor="#ffffff" darkColor="#18181b">
            <Text style={[styles.scheduleLabel, { color: isDark ? '#a1a1aa' : '#64748b' }]}>
              Active Days
            </Text>
            <View style={styles.daysRow} lightColor="transparent" darkColor="transparent">
              {WEEKDAY_CHIPS.map(({ day, short }) => {
                const selected = locationConfig.days.includes(day);
                return (
                  <Pressable
                    key={day}
                    disabled={savingLocation}
                    onPress={() => handleToggleDay(day)}
                    style={({ pressed }) => [
                      styles.dayChip,
                      {
                        backgroundColor: selected
                          ? Colors[colorScheme].tint
                          : isDark
                            ? '#27272a'
                            : '#f1f5f9',
                        opacity: pressed ? 0.75 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayChipText,
                        { color: selected ? '#ffffff' : isDark ? '#d4d4d8' : '#334155' },
                      ]}
                    >
                      {short}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.timeRangeRow} lightColor="transparent" darkColor="transparent">
              <Pressable
                onPress={() => openTimePicker('start')}
                style={({ pressed }) => [
                  styles.timeBtn,
                  {
                    backgroundColor: isDark ? '#27272a' : '#f1f5f9',
                    borderColor: activeTimePicker === 'start' ? Colors[colorScheme].tint : 'transparent',
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.timeBtnLabel, { color: isDark ? '#a1a1aa' : '#64748b' }]}>From</Text>
                <Text style={[styles.timeBtnValue, { color: Colors[colorScheme].text }]}>
                  {formatTime12h(locationConfig.startTime)}
                </Text>
              </Pressable>

              <Text style={[styles.timeDash, { color: isDark ? '#71717a' : '#94a3b8' }]}>–</Text>

              <Pressable
                onPress={() => openTimePicker('end')}
                style={({ pressed }) => [
                  styles.timeBtn,
                  {
                    backgroundColor: isDark ? '#27272a' : '#f1f5f9',
                    borderColor: activeTimePicker === 'end' ? Colors[colorScheme].tint : 'transparent',
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.timeBtnLabel, { color: isDark ? '#a1a1aa' : '#64748b' }]}>To</Text>
                <Text style={[styles.timeBtnValue, { color: Colors[colorScheme].text }]}>
                  {formatTime12h(locationConfig.endTime)}
                </Text>
              </Pressable>
            </View>

            {activeTimePicker && Platform.OS !== 'web' && (
              <View style={styles.pickerWrap} lightColor="transparent" darkColor="transparent">
                <DateTimePicker
                  value={
                    draftTime ??
                    timeStringToDate(
                      activeTimePicker === 'start' ? locationConfig.startTime : locationConfig.endTime,
                    )
                  }
                  mode="time"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(e, date) => handleTimeChange(activeTimePicker, e, date)}
                />
                {Platform.OS === 'ios' && (
                  <Pressable
                    onPress={confirmIosTimePicker}
                    style={[styles.pickerDoneBtn, { backgroundColor: Colors[colorScheme].tint }]}
                  >
                    <Text style={styles.pickerDoneText}>Done</Text>
                  </Pressable>
                )}
              </View>
            )}

            <Text style={[styles.tzCaption, { color: isDark ? '#71717a' : '#94a3b8' }]}>
              Timezone: {locationConfig.timezone}
            </Text>
          </View>
        )}
      </SettingSection>

      <SettingSection title="Account">
        {user && (
          <View style={styles.row} lightColor="#ffffff" darkColor="#18181b">
            <View style={styles.rowLeft} lightColor="transparent" darkColor="transparent">
              <View
                style={[styles.userAvatar, { backgroundColor: user.color || Colors[colorScheme].tint }]}
                lightColor={user.color || Colors[colorScheme].tint}
                darkColor={user.color || Colors[colorScheme].tint}
              >
                <Text style={styles.userAvatarText}>
                  {(user.name || '')
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase())
                    .join('') || '?'}
                </Text>
              </View>
              <View style={{ flex: 1 }} lightColor="transparent" darkColor="transparent">
                <Text style={[styles.rowTitle, { color: Colors[colorScheme].text }]} numberOfLines={1}>
                  {user.name}
                </Text>
                <Text style={[styles.rowSubtitle, { color: isDark ? '#a1a1aa' : '#64748b' }]} numberOfLines={1}>
                  {user.email}
                </Text>
              </View>
            </View>
          </View>
        )}
        <Pressable
          onPress={handleLogout}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: isDark ? '#18181b' : '#ffffff' },
            pressed && { opacity: 0.7 }
          ]}
        >
          <View style={styles.rowLeft} lightColor="transparent" darkColor="transparent">
            <View
              style={styles.iconContainer}
              lightColor={isDark ? '#27272a' : '#f1f5f9'}
              darkColor={isDark ? '#27272a' : '#f1f5f9'}
            >
              <SymbolView
                name={{
                  ios: 'rectangle.portrait.and.arrow.right',
                  android: 'logout',
                  web: 'logout',
                }}
                size={18}
                tintColor="#ef4444"
              />
            </View>
            <Text style={[styles.rowTitle, { color: '#ef4444', fontWeight: '600' }]}>
              Log out from account
            </Text>
          </View>
        </Pressable>
      </SettingSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingTop: 16,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8e8e93',
    textTransform: 'uppercase',
    marginBottom: 8,
    marginLeft: 8,
    letterSpacing: 0.5,
  },
  sectionCard: {
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: Platform.OS === 'web' ? 1 : 0,
    borderColor: '#e5e5ea',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 16,
    minHeight: 56,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 12,
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  userAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  userAvatarText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '500',
  },
  rowSubtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 60,
  },
  segmentContainer: {
    flexDirection: 'row',
    borderRadius: 8,
    padding: 2,
    alignItems: 'center',
  },
  segmentButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  segmentButtonActive: {
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.12,
        shadowRadius: 1.0,
      },
      android: {
        elevation: 1,
      },
      web: {
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
      },
    }),
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '500',
  },
  scheduleBlock: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  scheduleLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  dayChip: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  timeRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timeBtn: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeBtnLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  timeBtnValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  timeDash: {
    fontSize: 16,
    fontWeight: '600',
  },
  pickerWrap: {
    alignItems: 'center',
    gap: 8,
  },
  pickerDoneBtn: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 8,
  },
  pickerDoneText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  tzCaption: {
    fontSize: 11,
  },
});
