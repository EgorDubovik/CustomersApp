import React from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import Svg, { Defs, Pattern, Line, Rect } from 'react-native-svg';
import { useColorScheme } from '@/components/useColorScheme';
import { ITimeOff } from '../utils/timeOffPresets';

interface TimeOffTileProps {
	timeOff: ITimeOff;
	start: Date;
	end: Date;
	onClick?: () => void;
}

const withAlpha = (hex: string, alphaHex: string) => {
	const clean = (hex || '#64748b').trim();
	if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
	return '#64748b1f';
};

export default function TimeOffTile({ timeOff, onClick }: TimeOffTileProps) {
	const colorScheme = useColorScheme();
	const isDark = colorScheme === 'dark';
	const color = timeOff.tech?.color || '#64748b';
	const patternId = `timeoff-hatch-${timeOff.id}`;

	return (
		<Pressable
			onPress={onClick}
			style={({ pressed }) => [
				styles.container,
				{
					backgroundColor: withAlpha(color, isDark ? '1a' : '12'),
					borderColor: color,
					opacity: pressed ? 0.75 : 1,
				},
			]}
		>
			<View style={StyleSheet.absoluteFill} pointerEvents="none">
				<Svg width="100%" height="100%">
					<Defs>
						<Pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
							<Line x1="0" y1="0" x2="0" y2="10" stroke={color} strokeWidth="4" strokeOpacity={isDark ? 0.28 : 0.2} />
						</Pattern>
					</Defs>
					<Rect x="0" y="0" width="100%" height="100%" fill={`url(#${patternId})`} />
				</Svg>
			</View>
			<Text style={[styles.techName, { color: isDark ? '#f8fafc' : '#0f172a' }]} numberOfLines={1}>
				{timeOff.tech?.name || 'Tech'}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		justifyContent: 'flex-start',
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: 'dashed',
		paddingVertical: 4,
		paddingHorizontal: 6,
		overflow: 'hidden',
	},
	techName: {
		fontSize: 11,
		fontWeight: '700',
		lineHeight: 14,
	},
});
