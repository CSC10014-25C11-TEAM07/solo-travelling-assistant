import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { GlassPanel } from '@/components/glass/panel';
import { useAdapt } from '@/features/adapt/context';
import {
  activeTravelLegs,
  arrivalTimingLabel,
  isActive,
  restPlaceName,
  travelRouteName,
} from '@/features/adapt/model';
import { isLiveTrip, liveActivities } from '@/features/adapt/adapter';
import { Action, Header, Page, PlacePhoto, palette, styles } from '@/features/adapt/ui';
import type { Activity } from '@/features/plan/api';
import {
  CompactButton,
  DayPicker,
  ScheduleActivity,
  Timeline,
  displayDate,
} from '@/features/plan/itinerary-ui';

export default function CurrentScreen() {
  const { trip, setKind, reset, isMock, ready, available, busy, error, load } = useAdapt();
  const live = isLiveTrip(trip);
  const selectedDay = live ? trip.rawDays.find(d => d.day_number === trip.day) : undefined;

  const mockVisits: Activity[] = trip.activities
    .filter(a => isActive(a.status))
    .map(a => {
      const [start_time, end_time] = a.time.split('–');
      return {
        activity_id: a.id,
        name: a.title,
        type: 'VISIT',
        start_time,
        end_time,
        status: a.status === 'DONE' ? 'DONE' : 'PENDING',
      };
    });
  const mockTravel = activeTravelLegs(trip).map(a => ({
    ...a,
    name: travelRouteName(trip, a.from_place_id, a.to_place_id),
  }));
  const mockRest: Activity = {
    activity_id: 'mock-rest',
    name: restPlaceName(trip),
    type: 'REST',
    start_time: trip.restStart,
    end_time: trip.restEnd,
    status: 'PENDING',
  };
  const activities = (live ? liveActivities(trip) : [...mockVisits, ...mockTravel, mockRest])
    .filter(a => a.status === 'PENDING' || a.status === 'DONE')
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const outdoorIds = new Set(
    trip.activities.filter(a => a.outdoor).map(a => a.id),
  );

  return (
    <Page
      footer={
        ready && available ? (
          <View style={local.footerActions}>
            <View style={{ flex: 1 }}>
              <Action
                title="Nghỉ thêm"
                disabled={busy}
                onPress={() => {
                  setKind('rest');
                  router.push('/adapt/request');
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Action
                title="Đổi vì mưa"
                secondary
                disabled={busy}
                onPress={() => {
                  setKind('rain');
                  router.push('/adapt/request');
                }}
              />
            </View>
          </View>
        ) : undefined
      }
    >
      <Header
        weather={false}
        action={
          !isMock && ready ? (
            <CompactButton
              title={busy ? 'Đang tải…' : 'Tải lại'}
              disabled={busy}
              onPress={() => void load(trip.day)}
            />
          ) : undefined
        }
      />

      {!ready || (!available && busy) ? (
        <GlassPanel>
          <Text style={styles.title}>Đang tải lịch hiện hành…</Text>
        </GlassPanel>
      ) : !available ? (
        <GlassPanel>
          <Text style={styles.title}>
            {error ? 'Chưa thể tải lịch' : 'Chưa có lịch hiện hành'}
          </Text>
          <Text style={styles.text}>
            {error || 'Vui lòng tạo và xác nhận lịch trước khi điều chỉnh.'}
          </Text>
          <Action title="Thử tải lại" onPress={() => void load(trip.day)} />
          <Action
            title="Xem lịch đã lưu"
            secondary
            onPress={() => router.replace('/current')}
          />
        </GlassPanel>
      ) : (
        <>
          <GlassPanel style={local.intro}>
            <Text style={local.dayLabel}>
              Lịch hiện hành · Ngày {trip.day}
              {selectedDay ? ` · ${displayDate(selectedDay.date)}` : ''}
            </Text>
            <Text accessibilityRole="header" style={local.title}>
              Điều chỉnh hành trình
            </Text>
            <Text style={styles.text}>{arrivalTimingLabel(trip)}</Text>
            <Text style={styles.muted}>
              Nghỉ tại {restPlaceName(trip)}: {trip.restStart}–{trip.restEnd}
            </Text>
          </GlassPanel>

          {live && (
            <DayPicker
              days={trip.rawDays}
              selected={trip.day}
              disabled={busy}
              onSelect={day => void load(day)}
            />
          )}

          <GlassPanel style={{ gap: 4, paddingVertical: 14 }}>
            <Text accessibilityRole="header" style={styles.heading}>
              Hoạt động trong ngày
            </Text>
            <Text style={styles.muted}>
              Xem phương án trước khi quyết định. Lịch chỉ thay đổi khi bạn chọn áp dụng.
            </Text>
          </GlassPanel>

          {activities.length ? (
            <Timeline>
              {activities.map(a => (
                <ScheduleActivity key={a.activity_id} activity={a}>
                  {outdoorIds.has(a.activity_id) && (
                    <View style={{ marginTop: 6 }}>
                      <PlacePhoto place={a.name} height={150} />
                    </View>
                  )}
                </ScheduleActivity>
              ))}
            </Timeline>
          ) : (
            <GlassPanel>
              <Text style={styles.muted}>Ngày này chưa có hoạt động.</Text>
            </GlassPanel>
          )}

          {isMock && (
            <Action title="Khôi phục lịch ban đầu" secondary onPress={reset} />
          )}
        </>
      )}
    </Page>
  );
}

const local = StyleSheet.create({
  intro: { gap: 10, paddingVertical: 22 },
  dayLabel: { color: palette.pine, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  title: {
    color: palette.ink,
    fontSize: 33,
    lineHeight: 40,
    letterSpacing: -0.9,
    fontWeight: '800',
  },
  footerActions: { flexDirection: 'row', gap: 10 },
});
