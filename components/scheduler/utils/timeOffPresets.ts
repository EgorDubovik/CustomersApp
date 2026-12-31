export type TimeOffType = 'day_off' | 'half_day' | 'vacation' | 'sick' | 'personal';

export interface ITimeOff {
	id: number;
	company_id: number;
	tech_id: number;
	created_by: number | null;
	start: string;
	end: string;
	is_all_day: boolean;
	type: TimeOffType;
	reason: string | null;
	tech?: {
		id: number;
		name: string;
		color: string;
	} | null;
}

/**
 * Конфигурация пресетов блокировки времени (зеркало веба).
 * Вынесена в один объект, чтобы границы половин дня можно было легко поменять позже.
 */
export const TIME_OFF_PRESET_CONFIG = {
	halfDaySplitHour: 13,
	firstHalfStartHour: 6,
	firstHalfEndHour: 13,
	secondHalfStartHour: 13,
	secondHalfEndHour: 20,
} as const;

export type TimeOffPresetKey = 'half_day' | 'one_day' | 'two_days' | 'custom';

export interface TimeOffPresetResult {
	start: Date;
	end: Date;
	isAllDay: boolean;
	type: TimeOffType;
	hint: string;
}

export const TIME_OFF_TYPE_OPTIONS: { value: TimeOffType; label: string }[] = [
	{ value: 'day_off', label: 'Day Off' },
	{ value: 'half_day', label: 'Half Day' },
	{ value: 'personal', label: 'Personal' },
	{ value: 'sick', label: 'Sick' },
	{ value: 'vacation', label: 'Vacation' },
];

export const TIME_OFF_TYPE_LABELS: Record<TimeOffType, string> = {
	day_off: 'Day Off',
	half_day: 'Half Day',
	personal: 'Personal',
	sick: 'Sick',
	vacation: 'Vacation',
};

export const TIME_OFF_PRESETS: { key: TimeOffPresetKey; label: string }[] = [
	{ key: 'half_day', label: 'Half Day' },
	{ key: 'one_day', label: '1 Day' },
	{ key: 'two_days', label: '2 Days' },
	{ key: 'custom', label: 'Custom' },
];

const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
const endOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 0);
const withHour = (date: Date, hour: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0, 0);

const addDays = (date: Date, days: number): Date => {
	const d = new Date(date);
	d.setDate(d.getDate() + days);
	return d;
};

export function toManualIsoString(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}Z`;
}

export function buildTimeOffPreset(preset: Exclude<TimeOffPresetKey, 'custom'>, baseDate: Date = new Date(), now: Date = new Date()): TimeOffPresetResult {
	const { halfDaySplitHour, firstHalfStartHour, firstHalfEndHour, secondHalfStartHour, secondHalfEndHour } = TIME_OFF_PRESET_CONFIG;

	if (preset === 'half_day') {
		const isFirstHalfNow = now.getHours() < halfDaySplitHour;
		if (isFirstHalfNow) {
			return {
				start: withHour(now, secondHalfStartHour),
				end: withHour(now, secondHalfEndHour),
				isAllDay: false,
				type: 'half_day',
				hint: 'Today · 2nd half',
			};
		}
		const tomorrow = addDays(now, 1);
		return {
			start: withHour(tomorrow, firstHalfStartHour),
			end: withHour(tomorrow, firstHalfEndHour),
			isAllDay: false,
			type: 'half_day',
			hint: 'Tomorrow · 1st half',
		};
	}

	if (preset === 'two_days') {
		return {
			start: startOfDay(baseDate),
			end: endOfDay(addDays(baseDate, 1)),
			isAllDay: true,
			type: 'day_off',
			hint: '2 full days',
		};
	}

	return {
		start: startOfDay(baseDate),
		end: endOfDay(baseDate),
		isAllDay: true,
		type: 'day_off',
		hint: 'Full day',
	};
}
