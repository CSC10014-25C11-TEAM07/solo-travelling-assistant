import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { GlassPanel, glassInset } from '@/components/glass/panel';
import { Header } from '@/components/glass/travel-ui';
import { Action, Page, palette, styles } from '@/features/plan/ui';
import { usePlan, tripDays } from '@/features/plan/state';
import { configured, confirmDraft, sourcedDemo, type Activity } from '@/features/plan/api';
import { arrivalEstimates } from '@/features/plan/arrival-review';
import {
  CompactButton,
  DayPicker,
  ScheduleActivity,
  Timeline,
  displayDate,
} from '@/features/plan/itinerary-ui';

type TimeField = 'start_time' | 'end_time';

export default function Draft() {
  const { trip, setTrip, draftId, setDraftId } = usePlan();
  const [day, setDay] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [showRoute, setShowRoute] = useState(false);

  if (!trip) {
    return (
      <Page>
        <Header weather={false} />
        <GlassPanel>
          <Text style={styles.title}>Chưa có lịch nháp</Text>
          <Action title="Nhập nhu cầu" onPress={() => router.replace('/plan')} />
        </GlassPanel>
      </Page>
    );
  }

  const days = tripDays(trip);
  const arrivals = arrivalEstimates(days);
  const selectedDay = days.find(d => d.day_number === day) ?? days[0];
  const activities = [...(selectedDay?.activities ?? [])].sort((a, b) =>
    a.start_time.localeCompare(b.start_time),
  );

  function changeTime(activityId: string, field: TimeField, value: string) {
    if (configured || !trip) return;
    setTrip({
      ...trip,
      itinerary_days: days.map(d => ({
        ...d,
        activities: d.activities.map(a =>
          a.activity_id === activityId ? { ...a, [field]: value } : a,
        ),
      })),
    });
  }

  function adjustTime(activity: Activity, field: TimeField, delta: number) {
    if (configured) return;
    const value = activity[field];
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return;
    const [h, m] = value.split(':').map(Number);
    const total = Math.max(0, Math.min(1439, h * 60 + m + delta));
    const newTime =
      String(Math.floor(total / 60)).padStart(2, '0') +
      ':' +
      String(total % 60).padStart(2, '0');
    changeTime(activity.activity_id, field, newTime);
  }

  async function confirm() {
    if (!trip || busy || !arrivals) return;
    if (!draftId) {
      setErr('Không tìm thấy mã lịch nháp. Vui lòng tạo lại lịch.');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const next = await confirmDraft(draftId, true);
      setTrip(next);
      setDraftId(null);
      router.replace('/current');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không xác nhận được lịch.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      footer={
        <>
          <Text style={local.footerPrompt}>
            Bạn có đồng ý với các mốc giờ đến dự kiến này không?
          </Text>
          <View style={local.footerActions}>
            <View style={{ flex: 1 }}>
              <Action
                title="Sửa yêu cầu"
                secondary
                disabled={busy}
                onPress={() => router.back()}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Action
                title={busy ? 'Đang lưu…' : 'Đồng ý và lưu lịch'}
                disabled={busy || !arrivals}
                onPress={() => void confirm()}
              />
            </View>
          </View>
        </>
      }
    >
      <Header weather={false} />

      <GlassPanel style={{ gap: 12, paddingVertical: 22 }}>
        <Text style={local.state}>Lịch nháp · {days.length} ngày</Text>
        <Text accessibilityRole="header" style={local.routeTitle}>
          Xem lại hành trình
        </Text>
        <Text style={styles.text}>
          {displayDate(trip.departure_date)} – {displayDate(trip.return_date)}
        </Text>
        <Text style={styles.muted}>
          Xem lại giờ đến dự kiến và lịch từng ngày. Lịch chỉ được lưu khi bạn đồng ý bên dưới.
        </Text>
        {sourcedDemo && (
          <View style={{ gap: 8 }}>
            <CompactButton
              title={showRoute ? 'Ẩn ghi chú tuyến đường' : 'Ghi chú tuyến đường'}
              selected={showRoute}
              onPress={() => setShowRoute(open => !open)}
            />
            {showRoute && (
              <Text style={styles.muted}>
                Khứ hồi từ Công trường Công xã Paris, nghỉ ở La Ngà, Bảo Lộc và Đức Trọng. Mốc qua
                đêm ở đường Huỳnh Thúc Kháng gần Crazy House. Thời gian xe máy là ước tính từ
                OpenStreetMap và Valhalla. Chặng TP.HCM ↔ La Ngà có hạn chế theo giờ trên bản đồ.
                Kiểm tra tình trạng đường và chỗ nghỉ trước chuyến đi.
              </Text>
            )}
          </View>
        )}
      </GlassPanel>

      <GlassPanel>
        <Text accessibilityRole="header" style={styles.heading}>
          Giờ đến dự kiến
        </Text>
        <Text style={styles.muted}>Xem giờ đến từng ngày trước khi lưu lịch.</Text>
        {arrivals ? (
          arrivals.map(arrival => (
            <View key={arrival.dayNumber} style={local.arrival}>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Text style={local.label}>
                  Ngày {arrival.dayNumber} · {displayDate(arrival.date)}
                </Text>
                <Text style={styles.muted}>Dự kiến đến nơi</Text>
              </View>
              <Text style={local.arrivalTime}>{arrival.time}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.error}>Không đọc được giờ đến. Vui lòng tạo lại lịch.</Text>
        )}
        <Text style={styles.muted}>
          Giờ đến được tính theo thời gian di chuyển và nghỉ trong lịch; thực tế có thể thay đổi.
        </Text>
      </GlassPanel>

      {!!err && (
        <Text accessibilityRole="alert" style={styles.error}>
          {err}
        </Text>
      )}

      <DayPicker days={days} selected={selectedDay?.day_number ?? day} onSelect={setDay} />

      {selectedDay && (
        <View style={{ gap: 10 }}>
          <GlassPanel style={{ gap: 4, paddingVertical: 14 }}>
            <Text accessibilityRole="header" style={styles.heading}>
              Ngày {selectedDay.day_number} · {displayDate(selectedDay.date)}
            </Text>
            <Text style={styles.muted}>
              {activities.length} hoạt động được sắp xếp theo dòng thời gian.
            </Text>
          </GlassPanel>

          {activities.length ? (
            <Timeline>
              {activities.map(a => (
                <ScheduleActivity key={a.activity_id} activity={a}>
                  {!configured && (
                    <View style={styles.row}>
                      {(['start_time', 'end_time'] as const).map(field => (
                        <View key={field} style={{ flex: 1, minWidth: 150, gap: 5 }}>
                          <Text style={styles.muted}>
                            {field === 'start_time' ? 'Bắt đầu' : 'Kết thúc'}
                          </Text>
                          <View style={local.timeControls}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Giảm 15 phút ${field === 'start_time' ? 'bắt đầu' : 'kết thúc'} ${a.name}`}
                              onPress={() => adjustTime(a, field, -15)}
                              style={local.step}
                            >
                              <Text style={local.stepText}>−</Text>
                            </Pressable>
                            <TextInput
                              accessibilityLabel={`${field === 'start_time' ? 'Bắt đầu' : 'Kết thúc'} ${a.name}`}
                              value={a[field]}
                              onChangeText={v => changeTime(a.activity_id, field, v)}
                              style={local.timeInput}
                            />
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Tăng 15 phút ${field === 'start_time' ? 'bắt đầu' : 'kết thúc'} ${a.name}`}
                              onPress={() => adjustTime(a, field, 15)}
                              style={local.step}
                            >
                              <Text style={local.stepText}>+</Text>
                            </Pressable>
                          </View>
                        </View>
                      ))}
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
        </View>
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
  label: { color: palette.ink, fontSize: 15, fontWeight: '700' },
  arrival: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(8,68,63,0.2)',
  },
  arrivalTime: {
    color: palette.pine,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  footerPrompt: { color: palette.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  footerActions: { flexDirection: 'row', gap: 10 },
  timeControls: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  step: {
    ...glassInset,
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  stepText: { color: palette.pine, fontSize: 23, fontWeight: '600' },
  timeInput: {
    ...glassInset,
    flex: 1,
    minWidth: 65,
    minHeight: 44,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    fontSize: 16,
    color: palette.ink,
    borderRadius: 11,
    padding: 7,
  },
});
