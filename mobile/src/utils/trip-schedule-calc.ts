export type ScheduleTransportMode =
  | 'FLIGHT'
  | 'CAR'
  | 'BUS'
  | 'TRAIN'
  | 'MOTORBIKE'
  | 'LOCAL_ONLY';

export type SchedulePoint = {
  name?: string | null;
  lat: number;
  lng: number;
};

export type EstimatedTripSchedule = {
  transport_mode: ScheduleTransportMode;
  origin_name: string;
  destination_name: string;
  road_distance_km: number | null;
  direct_distance_km: number | null;
  origin_departure_time: string;
  return_departure_time: string;
  estimated_arrival_time: string;
  estimated_arrival_day_offset: number;
  planner_departure_time: string;
  estimated_return_home_time: string;
  estimated_return_day_offset: number;
  outbound_travel_minutes: number;
  return_travel_minutes: number;
  outbound_stops_count: number;
  return_stops_count: number;
  effective_check_in: string | null;
  effective_check_out: string | null;
  outbound_breakdown: string;
  return_breakdown: string;
  stay_hint: string;
  warnings: string[];
};

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isValidClockTime(value?: string | null): boolean {
  return Boolean(value && TIME_RE.test(value.trim()));
}

export function clockToMinutes(hhmm: string): number {
  const clean = (hhmm || '').trim();
  const [hRaw, mRaw] = clean.split(':');
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(23 * 60 + 59, Math.trunc(h) * 60 + Math.trunc(m)));
}

export function minutesToClock(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function roundUp5Minutes(minutes: number): number {
  return Math.ceil(minutes / 5) * 5;
}

export function formatScheduleDurationVi(minutes: number): string {
  const mins = Math.max(0, Math.round(minutes));
  if (mins < 60) return `${mins}p`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}g` : `${h}g${String(m).padStart(2, '0')}p`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function estimateRoadTravelMinutes(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  mode: ScheduleTransportMode
): { roadKm: number; minutes: number } {
  const straight = haversineKm(lat1, lng1, lat2, lng2);
  if (straight < 0.15) {
    return { roadKm: Math.round(straight * 100) / 100, minutes: 3 };
  }
  const winding = straight < 15 ? 1.28 : 1.32;
  const roadKm = Math.round(straight * winding * 10) / 10;
  let speed: number;
  if (roadKm <= 0.8 && (mode === 'LOCAL_ONLY' || mode === 'FLIGHT' || mode === 'BUS' || mode === 'TRAIN')) {
    speed = 5.0;
  } else if (mode === 'MOTORBIKE') {
    speed = roadKm > 25 ? 42.0 : 26.0;
  } else if (mode === 'CAR') {
    speed = roadKm > 25 ? 52.0 : 28.0;
  } else {
    speed = roadKm > 25 ? 46.0 : 26.0;
  }
  return {
    roadKm,
    minutes: Math.max(4, Math.round((roadKm / speed) * 60)),
  };
}

export function getDefaultDepartureInputs(
  transportMode: ScheduleTransportMode,
  dailyRhythm?: string | null
): {
  originDepartureTime: string;
  returnDepartureTime: string;
  outboundLabel: string;
  returnLabel: string;
} {
  if (transportMode === 'FLIGHT') {
    return {
      originDepartureTime: '08:00',
      returnDepartureTime: '15:00',
      outboundLabel: 'Giờ bay đi (cất cánh)',
      returnLabel: 'Giờ bay về (cất cánh)',
    };
  }
  if (transportMode === 'BUS') {
    return {
      originDepartureTime: '06:00',
      returnDepartureTime: '13:30',
      outboundLabel: 'Giờ xe khởi hành đi',
      returnLabel: 'Giờ xe khởi hành về',
    };
  }
  if (transportMode === 'TRAIN') {
    return {
      originDepartureTime: '06:00',
      returnDepartureTime: '13:30',
      outboundLabel: 'Giờ tàu xuất phát đi',
      returnLabel: 'Giờ tàu xuất phát về',
    };
  }
  if (transportMode === 'CAR' || transportMode === 'MOTORBIKE') {
    return {
      originDepartureTime: '06:00',
      returnDepartureTime: '13:30',
      outboundLabel: 'Giờ xuất phát đi',
      returnLabel: 'Giờ rời điểm đến (ngày về)',
    };
  }
  const rhythm = (dailyRhythm || '').toUpperCase();
  const localStart = rhythm === 'EARLY_BIRD' ? '07:30' : rhythm === 'LATE_RISER' ? '09:30' : '08:30';
  return {
    originDepartureTime: localStart,
    returnDepartureTime: '18:00',
    outboundLabel: 'Giờ bắt đầu Ngày 1',
    returnLabel: 'Giờ kết thúc Ngày cuối',
  };
}

/**
 * Deterministic client-side mirror of backend `estimate_trip_schedule_window`
 * so the Trip Wizard shows instant, consistent Input -> Output schedule math.
 */
export function computeEstimatedTripSchedule(params: {
  destination: SchedulePoint;
  daysCount: number;
  transportMode: ScheduleTransportMode;
  origin?: SchedulePoint | null;
  originDepartureTime?: string | null;
  returnDepartureTime?: string | null;
  includeRoadTripLeg?: boolean;
  preferEvCharging?: boolean;
  checkInTime?: string | null;
  checkOutTime?: string | null;
}): EstimatedTripSchedule {
  const mode = params.transportMode || 'LOCAL_ONLY';
  const destName = (params.destination.name || 'Điểm đến').trim();
  const originName = (params.origin?.name || 'Điểm xuất phát').trim();
  const hasOriginCoords = Boolean(
    mode !== 'LOCAL_ONLY' &&
      params.origin &&
      Number.isFinite(params.origin.lat) &&
      Number.isFinite(params.origin.lng)
  );
  const directKm = hasOriginCoords && params.origin
    ? haversineKm(params.origin.lat, params.origin.lng, params.destination.lat, params.destination.lng)
    : 0;
  const winding = directKm < 15 ? 1.28 : 1.32;
  const roadKm =
    directKm >= 0.15
      ? Math.round(directKm * winding * 10) / 10
      : Math.round(directKm * 100) / 100;

  const defaults = getDefaultDepartureInputs(mode);
  const depStr = isValidClockTime(params.originDepartureTime)
    ? params.originDepartureTime!.trim()
    : defaults.originDepartureTime;
  const retStr = isValidClockTime(params.returnDepartureTime)
    ? params.returnDepartureTime!.trim()
    : defaults.returnDepartureTime;

  const depM = clockToMinutes(depStr);
  const retDepM = clockToMinutes(retStr);

  const checkInStr =
    params.daysCount > 1
      ? isValidClockTime(params.checkInTime)
        ? params.checkInTime!.trim()
        : '14:00'
      : null;
  const checkOutStr =
    params.daysCount > 1
      ? isValidClockTime(params.checkOutTime)
        ? params.checkOutTime!.trim()
        : '12:00'
      : null;

  let outboundTravelMin = 0;
  let returnTravelMin = 0;
  let outboundStopsCount = 0;
  let returnStopsCount = 0;
  let plannerDepartureM = retDepM;
  let estimatedArrivalTotalM = depM;
  let estimatedReturnHomeTotalM = retDepM;
  let outboundBreakdown = '';
  let returnBreakdown = '';
  const warnings: string[] = [];

  if (mode === 'LOCAL_ONLY') {
    outboundBreakdown = `Tự túc tại ${destName} · Bắt đầu khám phá từ ${minutesToClock(depM)}`;
    returnBreakdown = `Kết thúc lịch trình ngày cuối tại ${destName} lúc ${minutesToClock(retDepM)}`;
  } else if (mode === 'FLIGHT') {
    const flightMin = hasOriginCoords ? Math.max(50, Math.round((directKm / 750) * 60 + 25)) : 75;
    const airportArrivalTransfer = 45;
    const airportDepBuffer = 105;
    outboundTravelMin = flightMin + airportArrivalTransfer;
    estimatedArrivalTotalM = roundUp5Minutes(depM + outboundTravelMin);
    plannerDepartureM = Math.max(clockToMinutes('05:00'), retDepM - airportDepBuffer);
    returnTravelMin = airportDepBuffer + flightMin + 25;
    estimatedReturnHomeTotalM = roundUp5Minutes(retDepM + flightMin + 25);
    const distLabel = hasOriginCoords ? ` (~${Math.round(directKm)} km đường bay)` : '';
    outboundBreakdown = `Bay từ ${originName} lúc ${minutesToClock(depM)} + ~${formatScheduleDurationVi(flightMin)} bay${distLabel} + ~${airportArrivalTransfer}p hành lý & vào trung tâm`;
    returnBreakdown = `Rời trung tâm ${destName} lúc ${minutesToClock(plannerDepartureM)} ra sân bay (trước 1g45p) · Bay ${minutesToClock(retDepM)} → Hạ cánh ${originName}`;
  } else if (mode === 'CAR' || mode === 'MOTORBIKE') {
    const driveMin =
      hasOriginCoords && params.origin
        ? estimateRoadTravelMinutes(
            params.origin.lat,
            params.origin.lng,
            params.destination.lat,
            params.destination.lng,
            mode
          ).minutes
        : 180;
    const useRoadStops = Boolean(params.includeRoadTripLeg && hasOriginCoords && directKm >= 60);
    const evExtra = params.preferEvCharging ? 10 : 0;
    let outRestMin = 0;
    let retRestMin = 0;
    if (useRoadStops) {
      if (directKm >= 180) {
        outboundStopsCount = 3;
        outRestMin = 15 + 80 + evExtra;
      } else if (directKm >= 100) {
        outboundStopsCount = 2;
        outRestMin = 15 + 55 + evExtra;
      } else {
        outboundStopsCount = 1;
        outRestMin = 15 + 25 + evExtra;
      }
      if (directKm >= 100) {
        returnStopsCount = 2;
        retRestMin = 15 + 50 + evExtra;
      } else {
        returnStopsCount = 1;
        retRestMin = 15 + 25 + evExtra;
      }
    } else {
      outRestMin = roadKm >= 150 ? 25 : roadKm >= 80 ? 15 : 0;
      retRestMin = outRestMin;
    }
    outboundTravelMin = driveMin + outRestMin;
    returnTravelMin = driveMin + retRestMin;
    estimatedArrivalTotalM = roundUp5Minutes(depM + outboundTravelMin);
    plannerDepartureM = retDepM;
    estimatedReturnHomeTotalM = roundUp5Minutes(retDepM + returnTravelMin);
    const distLabel = hasOriginCoords ? ` (~${Math.round(roadKm)} km)` : '';
    const stopLabel = useRoadStops
      ? ` + ${outboundStopsCount} trạm dừng nghỉ (~${formatScheduleDurationVi(outRestMin)})`
      : outRestMin > 0
        ? ` + nghỉ ngắn ~${outRestMin}p`
        : '';
    outboundBreakdown = `Xuất phát từ ${originName} lúc ${minutesToClock(depM)} + ~${formatScheduleDurationVi(driveMin)} lái xe${distLabel}${stopLabel}`;
    const retStopLabel = useRoadStops ? ` + ${returnStopsCount} trạm dừng nghỉ` : '';
    returnBreakdown = `Rời ${destName} lúc ${minutesToClock(retDepM)} + ~${formatScheduleDurationVi(driveMin)} lái xe${retStopLabel} về ${originName}`;
  } else if (mode === 'BUS') {
    const driveMin =
      hasOriginCoords && params.origin
        ? estimateRoadTravelMinutes(
            params.origin.lat,
            params.origin.lng,
            params.destination.lat,
            params.destination.lng,
            'BUS'
          ).minutes
        : 240;
    const restMin = roadKm >= 120 ? 25 : 0;
    const stationMin = 20;
    outboundTravelMin = driveMin + restMin + stationMin;
    returnTravelMin = driveMin + restMin + stationMin;
    estimatedArrivalTotalM = roundUp5Minutes(depM + outboundTravelMin);
    plannerDepartureM = retDepM;
    estimatedReturnHomeTotalM = roundUp5Minutes(retDepM + driveMin + restMin);
    const distLabel = hasOriginCoords ? ` (~${Math.round(roadKm)} km)` : '';
    outboundBreakdown = `Xe khởi hành từ ${originName} lúc ${minutesToClock(depM)} + ~${formatScheduleDurationVi(driveMin + restMin)}${distLabel} + ~${stationMin}p từ bến vào trung tâm`;
    returnBreakdown = `Lên xe rời ${destName} lúc ${minutesToClock(retDepM)} + ~${formatScheduleDurationVi(driveMin + restMin)} về ${originName}`;
  } else {
    const railMin = hasOriginCoords ? Math.max(20, Math.round((roadKm / 52) * 60)) : 240;
    const stationMin = 25;
    outboundTravelMin = railMin + stationMin;
    returnTravelMin = railMin + stationMin;
    estimatedArrivalTotalM = roundUp5Minutes(depM + outboundTravelMin);
    plannerDepartureM = retDepM;
    estimatedReturnHomeTotalM = roundUp5Minutes(retDepM + railMin);
    const distLabel = hasOriginCoords ? ` (~${Math.round(roadKm)} km)` : '';
    outboundBreakdown = `Tàu xuất phát từ ${originName} lúc ${minutesToClock(depM)} + ~${formatScheduleDurationVi(railMin)}${distLabel} + ~${stationMin}p từ ga vào trung tâm`;
    returnBreakdown = `Lên tàu rời ${destName} lúc ${minutesToClock(retDepM)} + ~${formatScheduleDurationVi(railMin)} về ${originName}`;
  }

  const arrivalDayOffset = Math.floor(estimatedArrivalTotalM / 1440);
  const returnDayOffset = Math.floor(estimatedReturnHomeTotalM / 1440);
  const effectiveArrivalM = estimatedArrivalTotalM % 1440;
  const effectiveReturnHomeM = estimatedReturnHomeTotalM % 1440;

  const isOvernightTransit =
    arrivalDayOffset > 0 && (mode === 'BUS' || mode === 'TRAIN') && depM >= clockToMinutes('18:00');
  if (arrivalDayOffset > 0 && !isOvernightTransit) {
    warnings.push(
      `Dự kiến đến ${destName} sau nửa đêm (~${minutesToClock(effectiveArrivalM)} hôm sau). Nên chọn giờ khởi hành sớm hơn.`
    );
  } else if (isOvernightTransit) {
    outboundBreakdown += ` (chuyến đêm, đến sáng sớm ${minutesToClock(effectiveArrivalM)})`;
  }

  if (returnDayOffset > 0 && (mode === 'CAR' || mode === 'MOTORBIKE')) {
    warnings.push(
      `Dự kiến về đến ${originName} qua nửa đêm (~${minutesToClock(effectiveReturnHomeM)} hôm sau). Nên rời ${destName} sớm hơn.`
    );
  }

  let stayHint = '';
  let effectiveCheckIn = checkInStr;
  let effectiveCheckOut = checkOutStr;

  if (params.daysCount > 1 && checkInStr) {
    const ciM = clockToMinutes(checkInStr);
    if (effectiveArrivalM < ciM - 20) {
      const earlyGap = formatScheduleDurationVi(ciM - effectiveArrivalM);
      stayHint = `Đến sớm ~${earlyGap} trước giờ nhận phòng (${checkInStr}) — AI sẽ xếp tham quan / ăn uống nhẹ trước khi check-in.`;
    } else if (effectiveArrivalM > ciM) {
      const adjCi = Math.min(clockToMinutes('23:25'), roundUp5Minutes(effectiveArrivalM));
      effectiveCheckIn = minutesToClock(adjCi);
      stayHint = `Đến sau giờ nhận phòng chuẩn (${checkInStr}) — lịch sẽ xếp nhận phòng ngay khi đến (${effectiveCheckIn}).`;
    } else {
      stayHint = `Vừa khớp giờ nhận phòng khách sạn (${checkInStr}).`;
    }
  }

  if (params.daysCount > 1 && checkOutStr) {
    const coM = clockToMinutes(checkOutStr);
    if (plannerDepartureM < coM + 30) {
      const adjCo = Math.max(clockToMinutes('06:00'), plannerDepartureM - 45);
      effectiveCheckOut = minutesToClock(adjCo);
      if (plannerDepartureM < clockToMinutes('06:45')) {
        warnings.push('Giờ khởi hành về khá sớm so với giờ trả phòng, hãy kiểm tra lại giờ đi.');
      } else {
        const checkoutNote = `Rời đi sớm hơn giờ trả phòng chuẩn (${checkOutStr}) — lịch sẽ xếp trả phòng sớm lúc ${effectiveCheckOut}.`;
        stayHint = `${stayHint} ${checkoutNote}`.trim();
      }
    }
  }

  return {
    transport_mode: mode,
    origin_name: mode !== 'LOCAL_ONLY' ? originName : destName,
    destination_name: destName,
    road_distance_km: hasOriginCoords ? Math.round(roadKm * 10) / 10 : null,
    direct_distance_km: hasOriginCoords ? Math.round(directKm * 10) / 10 : null,
    origin_departure_time: minutesToClock(depM),
    return_departure_time: minutesToClock(retDepM),
    estimated_arrival_time: minutesToClock(effectiveArrivalM),
    estimated_arrival_day_offset: arrivalDayOffset,
    planner_departure_time: minutesToClock(plannerDepartureM),
    estimated_return_home_time: minutesToClock(effectiveReturnHomeM),
    estimated_return_day_offset: returnDayOffset,
    outbound_travel_minutes: outboundTravelMin,
    return_travel_minutes: returnTravelMin,
    outbound_stops_count: outboundStopsCount,
    return_stops_count: returnStopsCount,
    effective_check_in: effectiveCheckIn,
    effective_check_out: effectiveCheckOut,
    outbound_breakdown: outboundBreakdown,
    return_breakdown: returnBreakdown,
    stay_hint: stayHint,
    warnings,
  };
}
