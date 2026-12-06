import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { GlassPanel } from '@/components/glass/panel';
import { Header } from '@/components/glass/travel-ui';
import { Action, Page, palette, styles } from '@/features/plan/ui';
import { usePlan, tripDays } from '@/features/plan/state';
import { latestTrip, markDone, selectDemoTrip, sourcedDemo } from '@/features/plan/api';
import {
  CompactButton,
  DayPicker,
  ScheduleActivity,
  Timeline,
  displayDate,
} from '@/features/plan/itinerary-ui';

export default function Current() {
  const { trip, setTrip, ready } = usePlan();
  const [day, setDay] = useState(1);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [showSample, setShowSample] = useState(false);

  const reload = useCallback(async (): Promise<boolean> => {
    setBusy('reload');
    setLoading(true);
    setError('');
    try {
      const latest = await latestTrip();
      setTrip(latest);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được lịch đã lưu.');
      return false;
    } finally {
      setBusy('');
      setLoading(false);
    }
  }, [setTrip]);

  useFocusEffect(
    useCallback(() => {
      if (ready) void reload();
    }, [ready, reload]),
  );

  async function done(activityId: string) {
    if (!trip || busy) return;
    setBusy(activityId);
    setError('');
    try {
      const updated = await markDone(trip.itinerary_id, activityId, trip.version);
      setTrip(updated);
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        const success = await reload();
        if (success) setError('Lịch đã thay đổi. Vui lòng kiểm tra phiên bản mới.');
      } else {
        setError(e instanceof Error ? e.message : 'Không thể cập nhật hoạt động.');
      }
    } finally {
      setBusy('');
    }
  }

  async function switchSample(close: boolean) {
    if (busy || loading) return;
    setBusy('sample');
    setError('');
    try {
      const selected = await selectDemoTrip(trip, close);
      setTrip(selected);
      setDay(close ? 1 : 2);
      if (close) setShowSample(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa đổi được lịch. Hãy tải lại.');
    } finally {
      setBusy('');
    }
  }

  const days = trip ? tripDays(trip) : [];
  const selectedDay = days.find(d => d.day_number === day) ?? days[0];
  const activities = (selectedDay?.activities ?? [])
    .filter(a => a.status === 'PENDING' || a.status === 'DONE')
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const completed = activities.filter(a => a.status === 'DONE').length;
  const estimatedEnd = activities.reduce(
    (latest, activity) => (activity.end_time > latest ? activity.end_time : latest),
    '',
  );

  return (
    <Page
      footer={
        trip && selectedDay ? (
          <Action
            title="Điều chỉnh lịch trình"
            disabled={!!busy}
            onPress={() =>
              router.push({
                pathname: '/adapt',
                params: { day: String(selectedDay.day_number) },
              })
            }
          />
        ) : undefined
      }
    >
      <Header
        weather={false}
        action={
          <CompactButton
            title={loading ? 'Đang tải…' : 'Tải lại'}
            disabled={!ready || !!busy}
            onPress={() => void reload()}
          />
        }
      />

      <GlassPanel style={{ paddingVertical: 22, gap: 10 }}>
        <Text style={local.state}>
          {trip
            ? `${trip.is_demo_sample ? 'Lịch mẫu' : 'Lịch hiện hành'} · Phiên bản ${trip.version}`
            : 'TP.HCM ⇄ Đà Lạt'}
        </Text>
        <Text accessibilityRole="header" style={local.routeTitle}>
          {trip?.is_demo_sample ? 'Lịch mẫu' : 'Lịch chuyến đi'}
        </Text>
        {trip && (
          <>
            <Text style={styles.text}>
              {displayDate(trip.departure_date)} – {displayDate(trip.return_date)} · {days.length}{' '}
              ngày
            </Text>
            <Text selectable style={local.tripId}>
              Mã lịch: {trip.itinerary_id}
            </Text>
          </>
        )}
      </GlassPanel>

      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}

      {!ready || (loading && !trip) ? (
        <GlassPanel>
          <Text style={styles.muted}>Đang tải lịch…</Text>
        </GlassPanel>
      ) : !trip ? (
        <GlassPanel>
          <Text style={styles.heading}>
            {error ? 'Chưa thể tải lịch' : 'Bạn chưa có lịch đã lưu'}
          </Text>
          <Action title="Lên kế hoạch chuyến đi" onPress={() => router.push('/plan')} />
        </GlassPanel>
      ) : selectedDay ? (
        <>
          <DayPicker days={days} selected={selectedDay.day_number} onSelect={setDay} />
          <View style={{ gap: 10 }}>
            <GlassPanel style={{ gap: 4, paddingVertical: 14 }}>
              <Text accessibilityRole="header" style={styles.heading}>
                Ngày {selectedDay.day_number} · {displayDate(selectedDay.date)}
              </Text>
              <Text style={styles.muted}>
                {completed}/{activities.length} hoạt động đã xong
                {selectedDay.enforce_end_deadline === false
                  ? estimatedEnd
                    ? ` · Dự kiến đến nơi lúc ${estimatedEnd}`
                    : ''
                  : selectedDay.end_deadline
                    ? ` · Hạn kết thúc ${selectedDay.end_deadline}`
                    : ''}
              </Text>
            </GlassPanel>

            {activities.length ? (
              <Timeline>
                {activities.map(a => (
                  <ScheduleActivity
                    key={a.activity_id}
                    activity={a}
                    completion={
                      a.status === 'PENDING'
                        ? {
                            onPress: () => void done(a.activity_id),
                            disabled: !!busy,
                            saving: busy === a.activity_id,
                          }
                        : undefined
                    }
                  />
                ))}
              </Timeline>
            ) : (
              <GlassPanel>
                <Text style={styles.muted}>Ngày này chưa có hoạt động.</Text>
              </GlassPanel>
            )}
          </View>
        </>
      ) : (
        <GlassPanel>
          <Text style={styles.muted}>Lịch chưa có ngày nào.</Text>
        </GlassPanel>
      )}

      {sourcedDemo && ready && !loading && (
        <GlassPanel>
          {!trip?.is_demo_sample && (
            <CompactButton
              title={showSample ? 'Ẩn mục lịch mẫu' : 'Lịch mẫu để thử điều chỉnh'}
              selected={showSample}
              onPress={() => setShowSample(open => !open)}
            />
          )}
          {(showSample || trip?.is_demo_sample) && (
            <>
              <Text style={styles.heading}>Thử điều chỉnh lịch</Text>
              <Text style={styles.muted}>
                Mẫu 3 ngày dùng địa điểm thật. Ngày 2 đã đi ga, đang nghỉ ở Still Cafe. Bạn có thể
                thử nghỉ đến 15:00 hoặc đổi Hồ Xuân Hương khi trời mưa.
              </Text>
              <Action
                title={trip?.is_demo_sample ? 'Nạp lại lịch mẫu từ đầu' : 'Mở lịch mẫu riêng'}
                secondary
                disabled={!!busy}
                onPress={() => void switchSample(false)}
              />
              {trip?.is_demo_sample && (
                <Action
                  title="Đóng mẫu, trở về lịch cá nhân"
                  secondary
                  disabled={!!busy}
                  onPress={() => void switchSample(true)}
                />
              )}
            </>
          )}
        </GlassPanel>
      )}
    </Page>
  );
}

const local = StyleSheet.create({
  state: { color: palette.pine, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  routeTitle: {
    color: palette.ink,
    fontSize: 33,
    lineHeight: 40,
    letterSpacing: -0.9,
    fontWeight: '800',
  },
  tripId: { color: palette.slate, fontSize: 12, lineHeight: 18 },
});
