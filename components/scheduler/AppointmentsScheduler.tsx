import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { StyleSheet, View, useWindowDimensions, ScrollView, RefreshControl, Animated, PanResponder } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AppointmentsSchedulerProps, CalendarEvent, ITile, ViewType } from './types';
import { calculateViewDateTimes, getDaysArray, getTimesArray, getEventTiles } from './utils/helper';
import ListView from './components/ListView';
import Grids from './components/Grids';
import DaysRow from './components/DaysRow';
import TimesCol from './components/TimesCol';
import SchedulerHeader from './components/SchedulerHeader';
import { useColorScheme } from '@/components/useColorScheme';
import { useRefreshControlKey } from '@/hooks/useRefreshControlKey';

const VIEW_TYPE_STORAGE_KEY = 'scheduler_view_type';
const VALID_VIEW_TYPES: ViewType[] = ['week', 'day', 'list'];

export default function AppointmentsScheduler<T extends any>(props: AppointmentsSchedulerProps<T>) {
	const {
		startTime = '08:00',
		endTime = '20:00',
		blockHeight = 55,
		isDaysNames = true,
		isNavigation = true,
		viewType: controlledViewType,
		defaultViewType = 'week',
		onViewTypeChange,
		isHeader = true,
		events = [],
		refreshing,
		onRefresh,
		defaultAppointmentOpacity = 1,
		defaultAppointmentBgColor = '#3b82f6',
		currentDate = new Date(),
		onClickHandler,
		onSlotClick,
		onCurrentDateChange,
		onRangeChange,
		renderTile,
		renderListItem,
		showCurrentTimeLine = true,
		currentTimeLineColor = '#e4ad15',
		listLoading,
		listLoadError,
		listReached,
		onListLoadMore,
		onListRetry,
	} = props;

	const { width: screenWidth } = useWindowDimensions();
	const colorScheme = useColorScheme();
	const refreshKey = useRefreshControlKey();
	const isDark = colorScheme === 'dark';
	const themeStyles = isDark ? darkStyles : lightStyles;

	const [currentViewDate, setCurrentViewDate] = useState<Date>(new Date(currentDate));
	const [startHour, setStartHour] = useState<Date>(() => {
		const d = new Date();
		const [sh, sm] = startTime.split(':').map(Number);
		d.setHours(sh, sm, 0, 0);
		return d;
	});
	const [endHour, setEndHour] = useState<Date>(() => {
		const d = new Date();
		const [eh, em] = endTime.split(':').map(Number);
		d.setHours(eh, em, 0, 0);
		return d;
	});
	// Меняется на Today и стрелках — List заново прокручивается к currentViewDate
	const [listFocusKey, setListFocusKey] = useState(0);

	const [internalViewType, setInternalViewType] = useState<ViewType>(defaultViewType);
	const [viewTypeLoaded, setViewTypeLoaded] = useState(false);
	const isControlled = controlledViewType !== undefined;
	const currentView = isControlled ? controlledViewType : internalViewType;

	// Load saved view type from SecureStore on mount
	useEffect(() => {
		if (isControlled) {
			setViewTypeLoaded(true);
			return;
		}
		(async () => {
			try {
				const saved = await SecureStore.getItemAsync(VIEW_TYPE_STORAGE_KEY);
				if (saved && VALID_VIEW_TYPES.includes(saved as ViewType)) {
					setInternalViewType(saved as ViewType);
				}
			} catch (e) {
				// ignore read errors – fall back to defaultViewType
			} finally {
				setViewTypeLoaded(true);
			}
		})();
	}, []);

	const handleViewClick = (newView: ViewType) => {
		if (!isControlled) {
			setInternalViewType(newView);
			// Persist the choice so it survives app restarts
			SecureStore.setItemAsync(VIEW_TYPE_STORAGE_KEY, newView).catch(() => {});
		}
		if (onViewTypeChange) {
			onViewTypeChange(newView);
		}
	};

	useEffect(() => {
		if (currentDate) {
			setCurrentViewDate(new Date(currentDate));
		}
	}, [currentDate]);

	useLayoutEffect(() => {
		const start = new Date();
		const [sh, sm] = startTime.split(':').map(Number);
		start.setHours(sh, sm, 0, 0);
		setStartHour(start);

		const end = new Date();
		const [eh, em] = endTime.split(':').map(Number);
		end.setHours(eh, em, 0, 0);
		setEndHour(end);
	}, [startTime, endTime]);

	// Compute view range, days, times, and tiles synchronously so day swipes never flash stale tiles
	const { start: viewStartDateTime, end: viewEndDateTime } = useMemo(
		() => calculateViewDateTimes(currentViewDate, startHour, endHour, currentView),
		[currentViewDate, startHour, endHour, currentView],
	);

	useEffect(() => {
		onRangeChange?.(currentViewDate, viewStartDateTime, viewEndDateTime, currentView);
	}, [currentViewDate, viewStartDateTime, viewEndDateTime, currentView]);

	const daysArray = useMemo(
		() => getDaysArray(currentViewDate, currentView),
		[currentViewDate, currentView],
	);

	const timesArray = useMemo(
		() => getTimesArray(startHour, endHour, 'hh A', 1),
		[startHour, endHour],
	);

	const filteredEvents = useMemo(
		() => (currentView === 'list' ? (props.filterEvent ? events.filter(props.filterEvent) : events) : []),
		[events, currentView, props.filterEvent],
	);

	const eventTiles = useMemo(
		() => (currentView === 'list' ? [] : getEventTiles(events, viewStartDateTime, viewEndDateTime)),
		[events, viewStartDateTime, viewEndDateTime, currentView],
	);

	// ─── Handlers ────────────────────────────────────────────────────────────

	const navigate = (delta: number) => {
		const newDate = new Date(currentViewDate);
		// В List стрелки листают по неделе: список и так непрерывный, день — слишком мелкий шаг
		newDate.setDate(newDate.getDate() + (currentView === 'day' ? delta : delta * 7));
		setCurrentViewDate(newDate);
		onCurrentDateChange?.(newDate);
		setListFocusKey((key) => key + 1);
	};

	const handleTodayClick = () => {
		const today = new Date();
		setCurrentViewDate(today);
		onCurrentDateChange?.(today);
		setListFocusKey((key) => key + 1);
	};

	// Column width depends on viewType:
	// Day view fits the screen minus time column (50) and a bit of margin (16)
	// Week view gives columns a comfortable scrollable width (95)
	const columnWidth = useMemo(() => {
		return currentView === 'day' ? (screenWidth - 66) : 95;
	}, [currentView, screenWidth]);

	const panX = useRef(new Animated.Value(0)).current;
	const isAnimating = useRef(false);
	const pendingSlideFromRef = useRef<number | null>(null);
	const daysHeaderScrollRef = useRef<ScrollView>(null);

	// Slide the new day in only AFTER React has rendered the new day's tiles
	useLayoutEffect(() => {
		if (pendingSlideFromRef.current === null) return;
		const startX = pendingSlideFromRef.current;
		pendingSlideFromRef.current = null;
		panX.setValue(startX);
		Animated.timing(panX, {
			toValue: 0,
			duration: 200,
			useNativeDriver: true,
		}).start(() => {
			isAnimating.current = false;
		});
	}, [currentViewDate, panX]);

	// Keep refs to latest values so PanResponder callbacks never read stale closures
	const currentViewRef = useRef(currentView);
	currentViewRef.current = currentView;
	const screenWidthRef = useRef(screenWidth);
	screenWidthRef.current = screenWidth;
	const navigateRef = useRef(navigate);
	navigateRef.current = navigate;

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onMoveShouldSetPanResponder: (_evt, gestureState) => {
					if (currentViewRef.current !== 'day' || isAnimating.current) return false;
					const { dx, dy } = gestureState;
					return Math.abs(dx) > 15 && Math.abs(dx) > Math.abs(dy) * 1.5;
				},
				onPanResponderMove: (_evt, gestureState) => {
					panX.setValue(gestureState.dx);
				},
				onPanResponderRelease: (_evt, gestureState) => {
					const { dx, vx } = gestureState;
					const sw = screenWidthRef.current;
					const swipeThreshold = sw * 0.3;

					if (dx < -swipeThreshold || vx < -0.5) {
						isAnimating.current = true;
						Animated.timing(panX, {
							toValue: -sw,
							duration: 180,
							useNativeDriver: true,
						}).start(() => {
							pendingSlideFromRef.current = sw;
							panX.setValue(sw);
							navigateRef.current(1);
						});
					} else if (dx > swipeThreshold || vx > 0.5) {
						isAnimating.current = true;
						Animated.timing(panX, {
							toValue: sw,
							duration: 180,
							useNativeDriver: true,
						}).start(() => {
							pendingSlideFromRef.current = -sw;
							panX.setValue(-sw);
							navigateRef.current(-1);
						});
					} else {
						Animated.spring(panX, {
							toValue: 0,
							useNativeDriver: true,
						}).start();
					}
				},
				onPanResponderTerminate: () => {
					Animated.spring(panX, {
						toValue: 0,
						useNativeDriver: true,
					}).start();
				},
			}),
		[panX]
	);

	return (
		<View 
			style={[styles.container, themeStyles.container]}
			{...(currentView === 'day' ? panResponder.panHandlers : {})}
		>
			{isHeader && (
				<SchedulerHeader
					view={currentView}
					currentViewDate={currentViewDate}
					onViewChange={handleViewClick}
					onPrev={() => navigate(-1)}
					onNext={() => navigate(1)}
					onToday={handleTodayClick}
					isNavigation={isNavigation}
				/>
			)}

			{currentView === 'list' ? (
				<View style={styles.listViewWrapper}>
					<ListView
						events={filteredEvents}
						startViewDateTime={viewStartDateTime}
						endViewDateTime={viewEndDateTime}
						defaultAppointmentBgColor={defaultAppointmentBgColor}
						defaultAppointmentOpacity={defaultAppointmentOpacity}
						renderListItem={renderListItem}
						onAppointmentClick={onClickHandler}
						refreshing={refreshing}
						onRefresh={onRefresh}
						focusDate={currentViewDate}
						focusKey={listFocusKey}
						loading={listLoading}
						loadError={listLoadError}
						reached={listReached}
						onLoadMore={onListLoadMore}
						onRetry={onListRetry}
					/>
				</View>
			) : (
				<View style={styles.gridWrapper}>
					{/* Pinned Days Row (stays fixed on vertical scroll, stays synced on horizontal scroll & day swipe) */}
					{isDaysNames && (
						<View style={[styles.pinnedDaysRow, themeStyles.container]}>
							<View style={styles.timesColSpacer} />
							<Animated.View style={[styles.horizontalScroll, { transform: [{ translateX: panX }] }]}>
								<ScrollView
									ref={daysHeaderScrollRef}
									horizontal
									scrollEnabled={false}
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.horizontalScrollContent}
								>
									<DaysRow daysArray={daysArray} columnWidth={columnWidth} />
								</ScrollView>
							</Animated.View>
						</View>
					)}

					<ScrollView
						style={styles.gridScrollView}
						contentContainerStyle={styles.gridScrollContent}
						showsVerticalScrollIndicator={false}
						refreshControl={
							onRefresh ? (
								<RefreshControl
									key={refreshKey}
									refreshing={refreshing ?? false}
									onRefresh={onRefresh}
									tintColor={isDark ? '#818CF8' : '#6366F1'}
									colors={[isDark ? '#818CF8' : '#6366F1']}
								/>
							) : undefined
						}
					>
						<View style={styles.schedulerRow}>
							{/* Pinned Times Column on Left */}
							<TimesCol timesArray={timesArray} blockHeight={blockHeight} hasSpacer={false} />

							{/* Scrollable Day Columns on Right */}
							<Animated.View style={[styles.horizontalScroll, { transform: [{ translateX: panX }] }]}>
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									style={{ flex: 1 }}
									contentContainerStyle={styles.horizontalScrollContent}
									scrollEnabled={currentView !== 'day'}
									scrollEventThrottle={16}
									onScroll={(e) => {
										daysHeaderScrollRef.current?.scrollTo({
											x: e.nativeEvent.contentOffset.x,
											animated: false,
										});
									}}
								>
									<View style={styles.columnsWrapper}>
										<Grids
											eventTiles={eventTiles}
											daysArray={daysArray}
											startTime={startHour}
											endTime={endHour}
											timesArray={timesArray}
											blockHeight={blockHeight}
											onAppointmentClick={onClickHandler}
											onSlotClick={onSlotClick}
											defaultAppointmentOpacity={defaultAppointmentOpacity}
											defaultAppointmentBgColor={defaultAppointmentBgColor}
											renderTile={renderTile}
											showCurrentTimeLine={showCurrentTimeLine}
											currentTimeLineColor={currentTimeLineColor}
											columnWidth={columnWidth}
										/>
									</View>
								</ScrollView>
							</Animated.View>
						</View>
					</ScrollView>
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listViewWrapper: {
		flex: 1,
	},
	gridWrapper: {
		flex: 1,
	},
	pinnedDaysRow: {
		flexDirection: 'row',
		paddingHorizontal: 8,
		zIndex: 2,
	},
	timesColSpacer: {
		width: 50,
	},
	gridScrollView: {
		flex: 1,
	},
	gridScrollContent: {
		paddingBottom: 24,
	},
	schedulerRow: {
		flexDirection: 'row',
		paddingHorizontal: 8,
	},
	horizontalScroll: {
		flex: 1,
	},
	horizontalScrollContent: {
		flexGrow: 1,
	},
	columnsWrapper: {
		flexDirection: 'column',
	},
});

const lightStyles = StyleSheet.create({
	container: {
		backgroundColor: '#F0F2F5',
	},
});

const darkStyles = StyleSheet.create({
	container: {
		backgroundColor: '#0F172A',
	},
});
