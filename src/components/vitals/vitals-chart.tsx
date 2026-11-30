import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Polyline, Text as SvgText } from 'react-native-svg';

import { Colors, Type } from '@/constants/theme';
import { chartLayout, formatChartDay, type VitalKind, type VitalReading } from '@/lib/vitals';

/**
 * Trend of one kind of reading: BP (upper and lower numbers, one mmHg axis) or blood sugar (mg/dL).
 * Drawn with react-native-svg (already in the build), so no chart package and no new native build.
 * Only the numbers: no "normal" bands or colours that judge a value (no medical advice). Same palette
 * as the web chart (checked with the dataviz validator on a light surface).
 */
const BLUE = '#2a78d6';
const ORANGE = '#eb6834';
const GRID = '#e7e5e4';
const AXIS_TEXT = '#78716c';
const LEFT = 36; // room for the value labels
const PAD_Y = 8;
/** Past this many readings the dots crowd each other; the lines alone show the trend. */
const MAX_DOTS = 60;

function Key({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.key}>
      <View style={[styles.keySwatch, { backgroundColor: color }]} />
      <Text style={styles.small}>{label}</Text>
    </View>
  );
}

export function VitalsChart({ readings, kind, height = 180 }: { readings: VitalReading[]; kind: VitalKind; height?: number }) {
  const [width, setWidth] = useState(0);
  const plotW = Math.max(0, width - LEFT - 8);
  const plotH = height - PAD_Y * 2;
  const layout = chartLayout(readings, kind, plotW, plotH);
  const count = readings.length;
  if (!count) return null;

  // From the readings, not the drawing: the label is right before the first layout pass too.
  const times = readings.map((r) => Date.parse(r.measuredAt));
  const first = formatChartDay(Math.min(...times));
  const last = formatChartDay(Math.max(...times));
  const what = kind === 'BP' ? 'Blood pressure' : 'Blood sugar';
  const label = `${what} trend, ${count} ${count === 1 ? 'reading' : 'readings'} from ${first} to ${last}. Every reading is listed below.`;
  const colour = (key: string) => (key === 'diastolic' ? ORANGE : BLUE);

  return (
    <View style={styles.wrap}>
      {kind === 'BP' ? (
        <View style={styles.keys} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Key color={BLUE} label="Upper (systolic)" />
          <Key color={ORANGE} label="Lower (diastolic)" />
        </View>
      ) : null}
      <View
        style={{ height }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        testID={`vitals-chart-${kind}`}>
        {layout ? (
          <Svg width={width} height={height}>
            <G x={LEFT} y={PAD_Y}>
              {layout.yTicks.map((t) => (
                <G key={t.value}>
                  <Line x1={0} x2={plotW} y1={t.y} y2={t.y} stroke={GRID} strokeWidth={1} />
                  <SvgText x={-6} y={t.y + 4} fontSize={11} fill={AXIS_TEXT} textAnchor="end">{String(t.value)}</SvgText>
                </G>
              ))}
              {layout.series.map((s) => (
                <G key={s.key}>
                  {s.points.length > 1 ? (
                    <Polyline points={s.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={colour(s.key)} strokeWidth={2} strokeLinejoin="round" />
                  ) : null}
                  {s.points.length <= MAX_DOTS
                    ? s.points.map((p, i) => <Circle key={i} cx={p.x} cy={p.y} r={3.5} fill={colour(s.key)} stroke={Colors.surface} strokeWidth={1.5} />)
                    : null}
                </G>
              ))}
            </G>
          </Svg>
        ) : null}
      </View>
      {layout ? (
        <View style={[styles.ends, { marginLeft: LEFT }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.small}>{first}</Text>
          {last !== first ? <Text style={styles.small}>{last}</Text> : null}
        </View>
      ) : null}
      <Text style={styles.small}>
        {kind === 'BP' ? 'mmHg' : 'mg/dL'} · {count === 1 ? '1 reading' : `${count} readings`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keySwatch: { width: 16, height: 3, borderRadius: 2 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  small: { ...Type.caption, color: Colors.inkMuted },
});
