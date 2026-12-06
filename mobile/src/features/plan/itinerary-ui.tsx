import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GlassPanel, glassInset } from '@/components/glass/panel';
import { palette } from '@/components/glass/colors';
import type { Activity } from './api';

export function displayDate(value: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return parts ? [parts[3], parts[2], parts[1]].join('/') : value;
}

export function CompactButton({ title, onPress, disabled, label, selected }: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  label?: string;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.compactButton, (pressed || disabled) && s.dimmed]}
    >
      <Text style={s.compactTitle}>{title}</Text>
    </Pressable>
  );
}

export function DayPicker({ days, selected, onSelect, disabled }: {
  days: { day_number: number; date?: string }[];
  selected: number;
  onSelect: (day: number) => void;
  disabled?: boolean;
}) {
  return (
    <View style={s.days}>
      {days.map(day => {
        const active = day.day_number === selected;
        return (
          <Pressable
            key={day.day_number}
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: !!disabled }}
            accessibilityLabel={['Ngày ' + day.day_number, day.date && displayDate(day.date)].filter(Boolean).join(', ')}
            disabled={disabled}
            onPress={() => onSelect(day.day_number)}
            style={({ pressed }) => [s.day, active && s.activeDay, (pressed || disabled) && s.dimmed]}
          >
            <Text style={[s.dayTitle, active && s.activeDayTitle]}>Ngày {day.day_number}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type TimelineActivity = Pick<Activity, 'name' | 'start_time' | 'end_time' | 'type'> & { status?: Activity['status'] };
const activityLabels = {
  VISIT: { label: 'Tham quan', sign: '●', color: '#08443F', background: '#D9EEE8' },
  TRAVEL: { label: 'Di chuyển', sign: '→', color: '#1A4966', background: '#E2F0FA' },
  REST: { label: 'Nghỉ ngơi', sign: 'Ⅱ', color: '#784A16', background: '#FBEEDB' },
};
const statusLabels = {
  PENDING: 'Chưa thực hiện',
  DONE: 'Đã xong',
  DROPPED: 'Đã bỏ',
  REPLACED: 'Đã thay thế',
};

export function Timeline({ children }: { children: ReactNode }) {
  return <GlassPanel style={s.timeline}>{children}</GlassPanel>;
}

export function ScheduleActivity({ activity, children, completion }: {
  activity: TimelineActivity;
  children?: ReactNode;
  completion?: { saving: boolean; disabled: boolean; onPress: () => void };
}) {
  const kind = activityLabels[activity.type];
  return (
    <View style={s.event}>
      <View style={s.eventRail}>
        <View style={[s.eventIcon, { backgroundColor: kind.background }]}>
          <Text accessible={false} style={[s.iconText, { color: kind.color }]}>{kind.sign}</Text>
        </View>
        <View style={s.railLine} />
      </View>
      <View style={s.eventBody}>
        <View style={s.eventMeta}>
          <Text style={s.eventTime}>{activity.start_time}–{activity.end_time}</Text>
          <View style={[s.kindBadge, { backgroundColor: kind.background }]}>
            <Text style={[s.kind, { color: kind.color }]}>{kind.label}</Text>
          </View>
        </View>
        <Text style={s.eventTitle}>
          {activity.type === 'TRAVEL' ? activity.name.replace(/^Di chuyển (?=\S)/, '') : activity.name}
        </Text>
        {(activity.status || completion) && (
          <View style={s.eventMeta}>
            {activity.status && (
              <Text style={activity.status === 'DONE' ? s.done : s.note}>
                {statusLabels[activity.status]}
              </Text>
            )}
            {completion && (
              <CompactButton
                title={completion.saving ? 'Đang lưu…' : 'Đánh dấu đã xong'}
                label={'Đánh dấu đã xong: ' + activity.name}
                disabled={completion.disabled}
                onPress={completion.onPress}
              />
            )}
          </View>
        )}
        {children}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  compactButton: {
    ...glassInset,
    backgroundColor: palette.pane,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  compactTitle: { color: palette.pine, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  day: {
    ...glassInset,
    backgroundColor: palette.pane,
    flex: 1,
    minWidth: 62,
    minHeight: 46,
    borderRadius: 13,
    paddingHorizontal: 9,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDay: { backgroundColor: palette.pine, borderColor: palette.pine },
  dayTitle: { color: palette.ink, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  activeDayTitle: { color: palette.foam },
  timeline: { gap: 4, paddingVertical: 12 },
  event: { flexDirection: 'row', alignItems: 'stretch', gap: 11 },
  eventRail: { alignItems: 'center', width: 30, paddingTop: 6 },
  eventIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 14, fontWeight: '800' },
  railLine: { width: 1, flex: 1, marginTop: 4, backgroundColor: 'rgba(8,68,63,0.22)' },
  eventBody: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 9,
    gap: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(8,68,63,0.18)',
  },
  eventMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  eventTime: { color: palette.pine, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  kindBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  kind: { fontSize: 12, fontWeight: '700' },
  eventTitle: { color: palette.ink, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  note: { color: palette.slate, fontSize: 13, lineHeight: 18 },
  done: { color: palette.pine, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  dimmed: { opacity: 0.58 },
});
