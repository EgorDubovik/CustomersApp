import React from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useColorScheme } from '@/components/useColorScheme';
import { formatDate } from '../utils/TimeHelper';
import { ITimeOff } from '../utils/timeOffPresets';

interface TimeOffListItemProps {
	timeOff: ITimeOff;
	onPress?: () => void;
}

const withAlpha = (hex: string, alphaHex: string) => {
	const clean = (hex || '#64748b').trim();
	if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
	return '#64748b1f';
};

export default function TimeOffListItem({ timeOff, onPress }: TimeOffListItemProps) {
	const colorScheme = useColorScheme();
	const isDark = colorScheme === 'dark';
	const color = timeOff.tech?.color || '#64748b';

	const rangeLabel = (() => {
		const sDay = formatDate(timeOff.start, 'MMM DD');
		const eDay = formatDate(timeOff.end, 'MMM DD');
		if (sDay !== eDay) {
			return `${formatDate(timeOff.start, 'MMM DD, hh:mm A')} – ${formatDate(timeOff.end, 'MMM DD, hh:mm A')}`;
		}
		return `${formatDate(timeOff.start, 'hh:mm A')} – ${formatDate(timeOff.end, 'hh:mm A')}`;
	})();

	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [
				styles.card,
				{
					backgroundColor: withAlpha(color, isDark ? '29' : '1a'),
					borderColor: color,
					borderLeftColor: color,
					opacity: pressed ? 0.75 : 1,
				},
			]}
		>
			<View style={styles.topRow}>
				<View style={[styles.badge, { backgroundColor: color }]}>
					<SymbolView name={{ ios: 'nosign', android: 'block', web: 'block' }} size={11} tintColor="#ffffff" />
					<Text style={styles.badgeText}>TIME OFF</Text>
				</View>
				<Text style={[styles.time, { color: isDark ? '#94a3b8' : '#475569' }]}>{rangeLabel}</Text>
			</View>

			<Text style={[styles.techName, { color: isDark ? '#f8fafc' : '#0f172a' }]} numberOfLines={1}>
				{timeOff.tech?.name || 'Technician'}
			</Text>

			{!!timeOff.reason && (
				<Text style={[styles.reason, { color: isDark ? '#cbd5e1' : '#334155' }]} numberOfLines={2}>
					{timeOff.reason}
				</Text>
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: {
		paddingVertical: 10,
		paddingHorizontal: 12,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: 'dashed',
		borderLeftWidth: 4,
		gap: 4,
	},
	topRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		flexWrap: 'wrap',
		gap: 6,
	},
	badge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 7,
		paddingVertical: 3,
		borderRadius: 5,
	},
	badgeText: {
		color: '#ffffff',
		fontSize: 10,
		fontWeight: '700',
		letterSpacing: 0.3,
	},
	time: {
		fontSize: 12,
		fontWeight: '600',
	},
	techName: {
		fontSize: 14,
		fontWeight: '700',
	},
	reason: {
		fontSize: 13,
	},
});
