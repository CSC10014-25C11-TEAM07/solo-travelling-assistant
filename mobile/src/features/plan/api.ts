import * as SecureStore from 'expo-secure-store';
import {Platform} from 'react-native';
let memorySessionToken: string | null = null;
const store = {
  getItemAsync: async (k: string) => {
    if (Platform.OS === 'web') {
      const fromLocal = typeof localStorage === 'undefined' ? null : localStorage.getItem(k);
      if (fromLocal !== null) return fromLocal;
      return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(k);
    }
    if (k === 'access_token' && memorySessionToken) return memorySessionToken;
    return SecureStore.getItemAsync(k);
  },
  setItemAsync: async (k: string, v: string, persist = true) => {
    if (Platform.OS === 'web') {
      if (persist) {
        if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(k);
      } else {
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(k, v);
        if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
      }
      return;
    }
    if (k === 'access_token' && !persist) {
      memorySessionToken = v;
      try {
        await SecureStore.deleteItemAsync(k);
      } catch {
        // ignore if no persisted token existed
      }
      return;
    }
    if (k === 'access_token') memorySessionToken = null;
    await SecureStore.setItemAsync(k, v);
  },
  deleteItemAsync: async (k: string) => {
    if (k === 'access_token') memorySessionToken = null;
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(k);
    } else {
      await SecureStore.deleteItemAsync(k);
    }
  },
};
const RAW_BASE = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/$/, '');
const BASE = RAW_BASE || (Platform.OS === 'web' ? 'http://127.0.0.1:8002' : '');
export const configured = !!BASE;
export const sourcedDemo = process.env.EXPO_PUBLIC_SOURCED_DEMO === 'true';
export function resolveAssetUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && BASE) return `${BASE}${trimmed}`;
  if (/^http:\/\//i.test(trimmed)) {
    try {
      const assetHost = new URL(trimmed).host.toLowerCase();
      const baseHost = BASE ? new URL(BASE).host.toLowerCase() : '';
      if (
        (BASE.startsWith('https://') && assetHost === baseHost) ||
        assetHost.endsWith('.pythonanywhere.com')
      ) {
        return `https://${trimmed.slice('http://'.length)}`;
      }
    } catch {
      // keep original URL if parsing fails
    }
  }
  return trimmed;
}
export type Place = {place_id:string;name:string;image_url:string|null;reason:string};
export type Activity = {activity_id:string;type:'TRAVEL'|'REST'|'VISIT';name:string;start_time:string;end_time:string;status:'PENDING'|'DONE'|'DROPPED'|'REPLACED';place_id?:string|null};
export type TripDay = {day_id:string;day_number:number;date:string;end_deadline?:string;enforce_end_deadline?:boolean;activities:Activity[]};
export type Trip = {itinerary_id:string;status:'DRAFT'|'CURRENT';version:number;departure_date:string;return_date:string;itinerary_days?:TripDay[];days?:TripDay[];is_demo_sample?:boolean;outdoor_place_ids?:string[]};
export type FormData = {departure_date:string;return_date:string;departure_time:string;min_rest_minutes:string;interests:string[]};
export async function clearSavedTrip(){await store.deleteItemAsync('han_demo_trip')}
export async function clearToken(){await store.deleteItemAsync('access_token')}
export async function saveToken(value:string,staySignedIn=true){await store.setItemAsync('access_token',value,staySignedIn)}
export async function token(){try{return await store.getItemAsync('access_token')}catch{return null}}

export type ApiError = Error & {
  status?: number;
  code?: string;
  field?: string;
};

export async function request(
  path: string,
  options: RequestInit = {},
  requiresAuth = true,
  timeoutMs = 15000
) {
  if (!BASE) {
    throw new Error('Chưa cấu hình địa chỉ API.');
  }

  const t = requiresAuth ? await token() : null;

  if (requiresAuth && !t) {
    throw new Error('Vui lòng đăng nhập để tiếp tục.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const res = await fetch(BASE + path, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
        ...options.headers,
      },
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      const detail =
        typeof data.detail === 'object' &&
        data.detail !== null &&
        !Array.isArray(data.detail)
          ? data.detail
          : {};

      const error = new Error(
        data.message ||
        detail.message ||
        (typeof data.detail === 'string'
          ? data.detail
          : `HTTP ${res.status}`)
      ) as ApiError;

      error.status = res.status;
      error.code = data.code || detail.code;
      error.field = data.field || detail.field;
      throw error;
    }
    return data;
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new Error(
        'Máy chủ phản hồi quá lâu. Vui lòng thử lại.'
      );
    }
    if (
      e instanceof TypeError ||
      (e instanceof Error &&
        e.message === 'Network request failed')
    ) {
      throw new Error(
        `Không thể kết nối máy chủ. Mở ${BASE}/health trên thiết bị này để kiểm tra địa chỉ và cổng backend.`
      );
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}
export async function register(username:string,password:string,recoveryEmail?:string){
  const body: Record<string, string> = {
    username: username.trim().toLowerCase(),
    password,
  };
  const cleanEmail = (recoveryEmail || '').trim().toLowerCase();
  if (cleanEmail) {
    body.recovery_email = cleanEmail;
  }
  const data = await request('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(body) }, false);
  if (data?.access_token) {
    await store.setItemAsync('access_token', data.access_token);
  }
  return data;
}
export async function login(username:string,password:string,staySignedIn=true){const data=await request('/api/v1/auth/login',{method:'POST',body:JSON.stringify({username:username.trim().toLowerCase(),password})},false);await store.setItemAsync('access_token',data.access_token,staySignedIn);return data}
export async function me(){return request('/api/v1/auth/me')}
export async function logout():Promise<void>{
 // Only a successful response or a confirmed invalid session may end the local session.
 // Network failures, timeouts, and 5xx errors must preserve the saved token.
 try { await request('/api/v1/auth/logout',{method:'POST'}); }
 catch (error) { if ((error as {status?:number}).status !== 401) throw error; }
 await clearToken();
}

export type PasswordRecoveryRequestResult = {
  request_id: string;
  delivery_channel: 'EMAIL' | 'LOCAL_PREVIEW';
  masked_email: string | null;
  expires_in_seconds: number;
  has_recovery_key: boolean;
  message: string;
  dev_otp_code?: string;
};

export type PasswordRecoveryVerifyResult = {
  reset_token: string;
  expires_in_seconds: number;
  username: string;
  verified_via: 'OTP' | 'RECOVERY_KEY';
};

export type PasswordRecoveryResetResult = {
  status: 'ok';
  username: string;
  sessions_revoked: number;
  recovery_key_consumed: boolean;
  message: string;
};

export type RecoverySettings = {
  username: string;
  recovery_email: string;
  masked_email: string | null;
  has_recovery_key: boolean;
  is_demo_account: boolean;
  generated_recovery_key?: string;
};

export async function requestPasswordRecovery(
  identifier: string
): Promise<PasswordRecoveryRequestResult> {
  return request(
    '/api/v1/auth/password-recovery/request',
    {
      method: 'POST',
      body: JSON.stringify({ identifier: identifier.trim().toLowerCase() }),
    },
    false
  );
}

export async function verifyPasswordRecovery(params: {
  identifier: string;
  requestId?: string | null;
  otpCode?: string;
  recoveryKey?: string;
}): Promise<PasswordRecoveryVerifyResult> {
  const payload: Record<string, string> = {
    identifier: params.identifier.trim().toLowerCase(),
  };
  if (params.requestId) payload.request_id = params.requestId;
  if (params.otpCode) payload.otp_code = params.otpCode.trim();
  if (params.recoveryKey) payload.recovery_key = params.recoveryKey.trim();
  return request(
    '/api/v1/auth/password-recovery/verify',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    false
  );
}

export async function resetPasswordWithToken(
  resetToken: string,
  newPassword: string
): Promise<PasswordRecoveryResetResult> {
  return request(
    '/api/v1/auth/password-recovery/reset',
    {
      method: 'POST',
      body: JSON.stringify({
        reset_token: resetToken,
        new_password: newPassword,
      }),
    },
    false
  );
}

export async function getRecoverySettings(): Promise<RecoverySettings> {
  return request('/api/v1/auth/recovery-settings');
}

export async function updateRecoverySettings(params: {
  recoveryEmail?: string;
  generateRecoveryKey?: boolean;
}): Promise<RecoverySettings> {
  const payload: Record<string, unknown> = {};
  if (params.recoveryEmail !== undefined) {
    payload.recovery_email = params.recoveryEmail.trim().toLowerCase();
  }
  if (params.generateRecoveryKey) {
    payload.generate_recovery_key = true;
  }
  return request('/api/v1/auth/recovery-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ status: 'ok'; other_sessions_revoked: number; message: string }> {
  return request('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
}

export async function recommendations(interests:string[]):Promise<Place[]>{const qs=interests.map(i=>'interests='+encodeURIComponent(i)).join('&');const data=await request('/api/v1/places/recommendations?'+qs);return Array.isArray(data.places)?data.places.slice(0,3):[]}

export type DraftResult = {
  draft_id: string;
  itinerary: Trip;
};


export async function createDraft(
  input: FormData
): Promise<DraftResult> {
  const data = await request(
    '/api/v1/itinerary-drafts',
    {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        min_rest_minutes: Number(input.min_rest_minutes),
      }),
    },
    true,
    90000
  );

  if (!data?.draft_id || !data?.itinerary) {
    throw new Error('Backend trả về lịch nháp không hợp lệ.');
  }

  return {
    draft_id: data.draft_id,
    itinerary: data.itinerary,
  };
}

export async function confirmDraft(
  draftId: string,
  acceptArrivalTimes = false
): Promise<Trip> {
  const data = await request(
    `/api/v1/itinerary-drafts/${encodeURIComponent(draftId)}/confirm`,
    { method: 'POST', body: JSON.stringify({accept_arrival_times: acceptArrivalTimes}) }
  );

 if (!data?.itinerary) {
  throw new Error('Không nhận được lịch đã xác nhận.');
}

return data.itinerary;
}

export async function latestTrip(): Promise<Trip | null> {
  const data = await request(
    '/api/v1/itineraries/current'
  );

  return data.itinerary ?? null;
}

export async function selectDemoTrip(current: Trip | null, close: boolean): Promise<Trip | null> {
  const path = close ? '/api/v1/demo-itineraries/close' : '/api/v1/demo-itineraries';
  const data = await request(path, { method: 'POST', body: JSON.stringify({
    itinerary_id: current?.itinerary_id ?? null, version: current?.version ?? null,
  }) });
  return data.itinerary;
}

export async function markDone(
  tripId: string,
  activityId: string,
  version: number
): Promise<Trip> {
  const data = await request(
    `/api/v1/itineraries/${encodeURIComponent(tripId)}/activities/${encodeURIComponent(activityId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'DONE',
        base_version: version,
      }),
    }
  );

  return data.itinerary;
}
