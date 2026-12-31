import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
	Modal,
	View,
	Text,
	Pressable,
	ScrollView,
	TextInput,
	ActivityIndicator,
	Alert,
	Platform,
	StyleSheet,
	KeyboardAvoidingView,
} from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';
import { API_URL } from '@/constants/Config';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useColorScheme } from '@/components/useColorScheme';
import { formatDate } from '../utils/TimeHelper';
import { parseLocalDateTime } from '../utils/weeks';
import {
	buildTimeOffPreset,
	ITimeOff,
	TIME_OFF_PRESETS,
	TimeOffPresetKey,
	toManualIsoString,
} from '../utils/timeOffPresets';

interface TimeOffModalProps {
	visible: boolean;
	onClose: () => void;
	editingTimeOff?: ITimeOff | null;
	initialRange?: { start: Date; end: Date } | null;
	defaultDate?: Date;
	onSaved: (timeOffs: ITimeOff[]) => void;
	onDeleted: (id: number) => void;
}

const getInitials = (name: string) =>
	(name || '?')
		.trim()
		.split(/\s+/)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase() || '')
		.join('');

const isFullDayBounds = (start: Date, end: Date) => start.getHours() === 0 && start.getMinutes() === 0 && end.getHours() === 23 && end.getMinutes() === 59;

export default function TimeOffModal({
	visible,
	onClose,
	editingTimeOff,
	initialRange,
	defaultDate,
	onSaved,
	onDeleted,
}: TimeOffModalProps) {
	const { token, user, isStaff, companyEmployees } = useAuth();
	const { showToast } = useToast();
	const insets = useSafeAreaInsets();
	const colorScheme = useColorScheme();
	const isDark = colorScheme === 'dark';

	const activeEmployees = useMemo(() => (companyEmployees || []).filter((e) => e.active !== 0), [companyEmployees]);

	const [activePreset, setActivePreset] = useState<TimeOffPresetKey>('one_day');
	const [selectedTab, setSelectedTab] = useState<'from' | 'to'>('from');
	const [timeFrom, setTimeFrom] = useState<Date>(() => new Date());
	const [timeTo, setTimeTo] = useState<Date>(() => new Date());
	const [reason, setReason] = useState<string>('');
	const [selectedTechIds, setSelectedTechIds] = useState<number[]>(() => (user?.id ? [user.id] : []));
	const [saving, setSaving] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const lastTapRef = useRef<{ id: number; time: number } | null>(null);

	const isEditMode = Boolean(editingTimeOff);
	const canModify = !editingTimeOff || isStaff || Number(editingTimeOff.tech_id) === Number(user?.id);

	const halfDayHint = useMemo(() => buildTimeOffPreset('half_day').hint, [visible]);

	useEffect(() => {
		if (!visible) return;
		setSelectedTab('from');

		if (editingTimeOff) {
			setActivePreset('custom');
			setTimeFrom(parseLocalDateTime(editingTimeOff.start));
			setTimeTo(parseLocalDateTime(editingTimeOff.end));
			setReason(editingTimeOff.reason || '');
			setSelectedTechIds([Number(editingTimeOff.tech_id)]);
			return;
		}

		setReason('');
		const defaultId = user?.id || activeEmployees[0]?.id || 0;
		setSelectedTechIds(defaultId ? [defaultId] : []);

		if (initialRange) {
			setActivePreset('custom');
			setTimeFrom(new Date(initialRange.start));
			setTimeTo(new Date(initialRange.end));
			return;
		}

		const preset = buildTimeOffPreset('one_day', defaultDate || new Date());
		setActivePreset('one_day');
		setTimeFrom(preset.start);
		setTimeTo(preset.end);
	}, [visible, editingTimeOff, initialRange, defaultDate, user?.id, activeEmployees]);

	const applyPreset = (key: TimeOffPresetKey) => {
		setActivePreset(key);
		if (key === 'custom') return;
		const res = buildTimeOffPreset(key, defaultDate || new Date(), new Date());
		setTimeFrom(res.start);
		setTimeTo(res.end);
	};

	const applyDateChange = (which: 'from' | 'to', picked: Date) => {
		setActivePreset('custom');
		if (which === 'from') {
			const nextFrom = new Date(picked);
			setTimeFrom(nextFrom);
			if (nextFrom.getTime() >= timeTo.getTime()) {
				setTimeTo(new Date(nextFrom.getTime() + 2 * 3600_000));
			}
		} else {
			setTimeTo(new Date(picked));
		}
	};

	const onIosPickerChange = (_event: any, selectedDate?: Date) => {
		if (selectedDate) applyDateChange(selectedTab, selectedDate);
	};

	const openAndroidPicker = (which: 'from' | 'to', mode: 'date' | 'time') => {
		const current = which === 'from' ? timeFrom : timeTo;
		DateTimePickerAndroid.open({
			value: current,
			mode,
			onValueChange: (_, selected) => {
				const next = new Date(current);
				if (mode === 'date') {
					next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
				} else {
					next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
				}
				applyDateChange(which, next);
			},
		});
	};

	const handleToggleTech = (id: number) => {
		if (!canModify) return;
		if (isEditMode) {
			setSelectedTechIds([id]);
			return;
		}
		const now = Date.now();
		if (lastTapRef.current && lastTapRef.current.id === id && now - lastTapRef.current.time < 320) {
			lastTapRef.current = null;
			setSelectedTechIds([id]);
			return;
		}
		lastTapRef.current = { id, time: now };
		setSelectedTechIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
	};

	const handleSave = async () => {
		if (saving || deleting || !token || !canModify) return;
		if (timeTo.getTime() <= timeFrom.getTime()) {
			Alert.alert('Invalid Range', 'End time must be after start time.');
			return;
		}
		if (isStaff && selectedTechIds.length === 0) {
			Alert.alert('Select Technician', 'Please select at least one employee.');
			return;
		}
		setSaving(true);
		try {
			const basePayload = {
				start: toManualIsoString(timeFrom),
				end: toManualIsoString(timeTo),
				isAllDay: isFullDayBounds(timeFrom, timeTo),
				type: activePreset === 'half_day' ? 'half_day' : 'day_off',
				reason: reason.trim() || null,
			};

			const payload = editingTimeOff
				? { ...basePayload, ...(isStaff && selectedTechIds[0] ? { techId: selectedTechIds[0] } : {}) }
				: { ...basePayload, ...(isStaff ? { techIds: selectedTechIds } : {}) };

			const url = editingTimeOff ? `${API_URL}/time-offs/${editingTimeOff.id}` : `${API_URL}/time-offs`;
			const response = await fetch(url, {
				method: editingTimeOff ? 'PUT' : 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json',
					Accept: 'application/json',
				},
				body: JSON.stringify(payload),
			});

			const data = await response.json().catch(() => ({}));
			if (!response.ok) {
				const msg = Array.isArray(data?.message) ? data.message[0] : data?.message;
				throw new Error(msg || `Server returned ${response.status}`);
			}

			if (Array.isArray(data?.timeOffs) && data.timeOffs.length > 0) {
				onSaved(data.timeOffs);
			} else if (data?.timeOff) {
				onSaved([data.timeOff]);
			}
			showToast({
				message: editingTimeOff
					? 'Time off updated'
					: selectedTechIds.length > 1
						? `Time blocked for ${selectedTechIds.length} employees`
						: 'Time blocked',
				type: 'success',
			});
			onClose();
		} catch (err: any) {
			Alert.alert('Error', err?.message || 'Failed to save time off');
		} finally {
			setSaving(false);
		}
	};

	const handleDelete = () => {
		if (!editingTimeOff || deleting || saving || !token || !canModify) return;
		Alert.alert('Delete Time Off', 'Remove this blocked time from schedule?', [
			{ text: 'Cancel', style: 'cancel' },
			{
				text: 'Delete',
				style: 'destructive',
				onPress: async () => {
					setDeleting(true);
					try {
						const response = await fetch(`${API_URL}/time-offs/${editingTimeOff.id}`, {
							method: 'DELETE',
							headers: {
								Authorization: `Bearer ${token}`,
								Accept: 'application/json',
							},
						});
						if (!response.ok) throw new Error(`Server returned ${response.status}`);
						onDeleted(editingTimeOff.id);
						showToast({ message: 'Time off removed', type: 'success' });
						onClose();
					} catch (err: any) {
						Alert.alert('Error', err?.message || 'Failed to delete time off');
					} finally {
						setDeleting(false);
					}
				},
			},
		]);
	};

	const palette = isDark
		? {
				card: '#1e293b',
				text: '#f8fafc',
				muted: '#94a3b8',
				surface: '#27272a',
				border: '#3f3f46',
				primary: '#818cf8',
				primarySoft: 'rgba(129, 140, 248, 0.16)',
				danger: '#ef4444',
			}
		: {
				card: '#ffffff',
				text: '#0f172a',
				muted: '#64748b',
				surface: '#f1f5f9',
				border: '#e2e8f0',
				primary: '#6366f1',
				primarySoft: 'rgba(99, 102, 241, 0.1)',
				danger: '#dc2626',
			};

	const activeDate = selectedTab === 'from' ? timeFrom : timeTo;

	return (
		<Modal animationType="slide" transparent={true} visible={visible} onRequestClose={() => !saving && !deleting && onClose()}>
			<KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
				<Pressable style={styles.overlay} onPress={() => !saving && !deleting && onClose()}>
					<Pressable
						onPress={(e) => e.stopPropagation()}
						style={[styles.card, { backgroundColor: palette.card, paddingBottom: Math.max(insets.bottom, 20) }]}
					>
						<View style={styles.dragArea}>
							<View style={styles.dragHandle} />
						</View>

						<View style={styles.header}>
							<Text style={[styles.title, { color: palette.text }]}>{isEditMode ? 'Edit Time Off' : 'Block Time'}</Text>
							<Pressable
								onPress={() => !saving && !deleting && onClose()}
								hitSlop={14}
								style={({ pressed }) => [styles.closeBtn, { backgroundColor: palette.surface }, pressed && { opacity: 0.7 }]}
							>
								<SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={14} tintColor={palette.muted} />
							</Pressable>
						</View>

						<ScrollView style={{ maxHeight: 500 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
							{/* Quick presets */}
							{canModify && (
								<View style={styles.section}>
									<Text style={[styles.sectionLabel, { color: palette.muted }]}>Quick Presets</Text>
									<View style={styles.presetRow}>
										{TIME_OFF_PRESETS.map((p) => {
											const active = activePreset === p.key;
											return (
												<Pressable
													key={p.key}
													onPress={() => applyPreset(p.key)}
													style={[
														styles.presetBtn,
														{
															backgroundColor: active ? palette.primary : palette.surface,
															borderColor: active ? palette.primary : palette.border,
														},
													]}
												>
													<Text style={[styles.presetLabel, { color: active ? '#ffffff' : palette.text }]} numberOfLines={1}>
														{p.label}
													</Text>
													{p.key === 'half_day' && (
														<Text style={[styles.presetHint, { color: active ? 'rgba(255,255,255,0.85)' : palette.muted }]} numberOfLines={1}>
															{halfDayHint}
														</Text>
													)}
												</Pressable>
											);
										})}
									</View>
								</View>
							)}

							{/* Technician avatar circles — only visible for Admin / Dispatcher */}
							{isStaff && activeEmployees.length > 0 && (
								<View style={styles.section}>
									<Text style={[styles.sectionLabel, { color: palette.muted }]}>
										{isEditMode ? 'Technician' : `Technicians${selectedTechIds.length > 0 ? ` (${selectedTechIds.length})` : ''}`}
									</Text>
									<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
										{activeEmployees.map((emp) => {
											const selected = selectedTechIds.includes(Number(emp.id));
											return (
												<Pressable
													key={emp.id}
													disabled={!canModify}
													onPress={() => handleToggleTech(Number(emp.id))}
													style={[
														styles.avatarOption,
														selected && { backgroundColor: palette.primarySoft },
													]}
												>
													<View style={styles.avatarWrap}>
														<View
															style={[
																styles.avatarRing,
																selected && { borderColor: palette.primary },
															]}
														>
															<View style={[styles.avatarCircle, { backgroundColor: emp.color || '#64748b' }]}>
																<Text style={styles.avatarInitials}>{getInitials(emp.name)}</Text>
															</View>
														</View>
														{selected && (
															<View style={[styles.checkBadge, { backgroundColor: palette.primary, borderColor: palette.card }]}>
																<SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={9} tintColor="#ffffff" />
															</View>
														)}
													</View>
													<Text
														style={[styles.avatarName, { color: selected ? palette.primary : palette.text }]}
														numberOfLines={2}
													>
														{emp.name}
													</Text>
												</Pressable>
											);
										})}
									</ScrollView>
								</View>
							)}

							{/* From / To tabs */}
							<View style={[styles.tabsRow, { backgroundColor: palette.surface }]}>
								<Pressable
									onPress={() => setSelectedTab('from')}
									style={[styles.tabBtn, selectedTab === 'from' && { backgroundColor: isDark ? 'rgba(0,0,0,0.3)' : '#ffffff' }]}
								>
									<Text style={[styles.tabLabel, { color: palette.muted }]}>FROM</Text>
									<Text style={[styles.tabValue, { color: palette.text }]}>{formatDate(timeFrom, 'MMM DD · hh:mm A')}</Text>
								</Pressable>
								<Pressable
									onPress={() => setSelectedTab('to')}
									style={[styles.tabBtn, selectedTab === 'to' && { backgroundColor: isDark ? 'rgba(0,0,0,0.3)' : '#ffffff' }]}
								>
									<Text style={[styles.tabLabel, { color: palette.muted }]}>TO</Text>
									<Text style={[styles.tabValue, { color: palette.text }]}>{formatDate(timeTo, 'MMM DD · hh:mm A')}</Text>
								</Pressable>
							</View>

							{/* Always-on native Date + Time picker */}
							{canModify &&
								(Platform.OS === 'ios' ? (
									<View style={[styles.pickerBox, { backgroundColor: isDark ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.02)' }]}>
										<DateTimePicker
											value={activeDate}
											mode="datetime"
											display="spinner"
											onValueChange={onIosPickerChange}
											textColor={palette.text}
											style={{ height: 170, width: '100%' }}
										/>
									</View>
								) : (
									<View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
										<Pressable
											onPress={() => openAndroidPicker(selectedTab, 'date')}
											style={[styles.androidPickerBtn, { backgroundColor: palette.surface }]}
										>
											<SymbolView name={{ ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }} size={16} tintColor={palette.primary} />
											<Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>{formatDate(activeDate, 'MMM DD, YYYY')}</Text>
										</Pressable>
										<Pressable
											onPress={() => openAndroidPicker(selectedTab, 'time')}
											style={[styles.androidPickerBtn, { backgroundColor: palette.surface }]}
										>
											<SymbolView name={{ ios: 'clock', android: 'schedule', web: 'schedule' }} size={16} tintColor={palette.primary} />
											<Text style={{ fontSize: 14, fontWeight: '700', color: palette.text }}>{formatDate(activeDate, 'hh:mm A')}</Text>
										</Pressable>
									</View>
								))}

							{/* Optional Note */}
							<View style={[styles.section, { marginTop: 14 }]}>
								<Text style={[styles.sectionLabel, { color: palette.muted }]}>Note (optional)</Text>
								<TextInput
									value={reason}
									onChangeText={setReason}
									editable={canModify}
									maxLength={255}
									placeholder="e.g. Dentist, Family trip, Day off..."
									placeholderTextColor={palette.muted}
									style={[styles.input, { backgroundColor: palette.surface, borderColor: palette.border, color: palette.text }]}
								/>
							</View>
						</ScrollView>

						{/* Footer actions */}
						<View style={styles.actions}>
							{isEditMode && canModify && (
								<Pressable
									onPress={handleDelete}
									disabled={saving || deleting}
									style={({ pressed }) => [
										styles.deleteBtn,
										{ borderColor: palette.danger },
										pressed && { opacity: 0.75 },
									]}
								>
									{deleting ? (
										<ActivityIndicator size="small" color={palette.danger} />
									) : (
										<SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} size={18} tintColor={palette.danger} />
									)}
								</Pressable>
							)}
							<Pressable
								onPress={onClose}
								disabled={saving || deleting}
								style={({ pressed }) => [styles.actionBtn, { backgroundColor: palette.surface }, pressed && { opacity: 0.8 }]}
							>
								<Text style={{ fontSize: 14, fontWeight: '700', color: palette.muted }}>Cancel</Text>
							</Pressable>
							{canModify && (
								<Pressable
									onPress={handleSave}
									disabled={saving || deleting || (isStaff && selectedTechIds.length === 0)}
									style={({ pressed }) => [
										styles.actionBtn,
										{ backgroundColor: palette.primary, flex: 1.5, opacity: isStaff && selectedTechIds.length === 0 ? 0.5 : pressed ? 0.85 : 1 },
									]}
								>
									{saving ? (
										<ActivityIndicator size="small" color="#ffffff" />
									) : (
										<Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff' }}>
											{isEditMode ? 'Save' : selectedTechIds.length > 1 ? `Block Time (${selectedTechIds.length})` : 'Block Time'}
										</Text>
									)}
								</Pressable>
							)}
						</View>
					</Pressable>
				</Pressable>
			</KeyboardAvoidingView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	overlay: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'flex-end',
	},
	card: {
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 20,
		paddingTop: 10,
		maxHeight: '92%',
	},
	dragArea: {
		alignItems: 'center',
		paddingBottom: 10,
	},
	dragHandle: {
		width: 36,
		height: 4,
		borderRadius: 2,
		backgroundColor: 'rgba(128,128,128,0.35)',
	},
	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 12,
	},
	title: {
		fontSize: 18,
		fontWeight: '800',
	},
	closeBtn: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: 'center',
		justifyContent: 'center',
	},
	section: {
		marginBottom: 14,
	},
	sectionLabel: {
		fontSize: 11,
		fontWeight: '700',
		textTransform: 'uppercase',
		letterSpacing: 0.5,
		marginBottom: 6,
	},
	presetRow: {
		flexDirection: 'row',
		gap: 6,
	},
	presetBtn: {
		flex: 1,
		paddingVertical: 8,
		paddingHorizontal: 4,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	presetLabel: {
		fontSize: 12,
		fontWeight: '700',
	},
	presetHint: {
		fontSize: 9,
		marginTop: 2,
	},
	avatarOption: {
		width: 74,
		alignItems: 'center',
		paddingVertical: 7,
		paddingHorizontal: 4,
		borderRadius: 12,
		gap: 5,
	},
	avatarWrap: {
		position: 'relative',
	},
	avatarRing: {
		padding: 2,
		borderRadius: 26,
		borderWidth: 2,
		borderColor: 'transparent',
	},
	avatarCircle: {
		width: 42,
		height: 42,
		borderRadius: 21,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarInitials: {
		color: '#ffffff',
		fontSize: 14,
		fontWeight: '700',
	},
	checkBadge: {
		position: 'absolute',
		right: 0,
		bottom: 0,
		width: 17,
		height: 17,
		borderRadius: 9,
		borderWidth: 2,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatarName: {
		fontSize: 11,
		fontWeight: '600',
		textAlign: 'center',
		lineHeight: 13,
	},
	tabsRow: {
		flexDirection: 'row',
		borderRadius: 12,
		padding: 4,
		gap: 4,
	},
	tabBtn: {
		flex: 1,
		paddingVertical: 8,
		paddingHorizontal: 10,
		borderRadius: 9,
		alignItems: 'center',
	},
	tabLabel: {
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 0.4,
	},
	tabValue: {
		fontSize: 13,
		fontWeight: '700',
		marginTop: 2,
	},
	pickerBox: {
		borderRadius: 12,
		padding: 4,
		marginTop: 8,
	},
	androidPickerBtn: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
		paddingVertical: 12,
		borderRadius: 12,
	},
	input: {
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 14,
	},
	actions: {
		flexDirection: 'row',
		gap: 10,
		marginTop: 10,
	},
	deleteBtn: {
		width: 48,
		height: 48,
		borderRadius: 14,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	actionBtn: {
		flex: 1,
		height: 48,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
