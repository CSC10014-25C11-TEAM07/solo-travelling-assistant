import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import { clearToken, token, type ApiError } from '@/features/plan/api';
import { clearPlaceSnapshotCache } from '@/services/place-cache';
import {
  fetchDestinations,
  fetchPassportV3,
  fetchProfileV3,
  fetchSavedPlaces,
  fetchTripDetailV3,
  fetchTripsV3,
  patchTripV3,
  removeBookmarkV3,
  saveBookmarkV3,
  type Destination,
  type PassportSummaryV3,
  type PlaceV3,
  type SavedPlaceRow,
  type TravelerProfileV3,
  type TripDetailV3,
  type TripSummaryV3,
} from '@/services/travel-api';
import { tokenCacheFingerprint } from '@/utils/guest-account';

const WEB_SNAPSHOT_KEY = 'sta_travel_session_cache_v1';

type TravelSessionSnapshot = {
  fp: string;
  profile: TravelerProfileV3 | null;
  destinations: Destination[];
  activeDestination: Destination;
  trips: TripSummaryV3[];
  activeTrip: TripDetailV3 | null;
  savedPlaces: SavedPlaceRow[];
};

function readSyncWebToken(): string | null {
  if (Platform.OS !== 'web') return null;
  try {
    const fromLocal = typeof localStorage === 'undefined' ? null : localStorage.getItem('access_token');
    if (fromLocal !== null) return fromLocal;
    return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('access_token');
  } catch {
    return null;
  }
}

function readWebSessionSnapshot(): TravelSessionSnapshot | null {
  if (Platform.OS !== 'web') return null;
  try {
    const fp = tokenCacheFingerprint(readSyncWebToken());
    if (!fp || typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(WEB_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TravelSessionSnapshot;
    if (!parsed || parsed.fp !== fp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeWebSessionSnapshot(snapshot: Omit<TravelSessionSnapshot, 'fp'>): void {
  if (Platform.OS !== 'web') return;
  try {
    const fp = tokenCacheFingerprint(readSyncWebToken());
    if (!fp || typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(WEB_SNAPSHOT_KEY, JSON.stringify({ fp, ...snapshot }));
  } catch {
    // ignore storage quota failures
  }
}

function clearWebSessionSnapshot(): void {
  if (Platform.OS !== 'web') return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(WEB_SNAPSHOT_KEY);
    }
  } catch {
    // ignore
  }
}

const FALLBACK_DALAT: Destination = {
  destination_id: 'dalat',
  slug: 'dalat',
  name: 'Đà Lạt',
  region: 'Lâm Đồng',
  country: 'Việt Nam',
  tagline: 'Thành phố ngàn hoa, khí hậu mát mẻ & ẩm thực cao nguyên',
  lat: 11.9404,
  lng: 108.4583,
  center_lat: 11.9424,
  center_lng: 108.4375,
  hero_image_url: '/api/v1/places/photos/dalat-hero-hd.jpg',
  catalog_status: 'CURATED',
};

type TravelContextValue = {
  profile: TravelerProfileV3 | null;
  destinations: Destination[];
  activeDestination: Destination;
  trips: TripSummaryV3[];
  activeTrip: TripDetailV3 | null;
  savedPlaces: SavedPlaceRow[];
  savedPlaceIds: Set<string>;
  passportSummary: PassportSummaryV3 | null;
  loading: boolean;
  hydrated: boolean;
  loadError: string | null;
  setProfile: (p: TravelerProfileV3 | null) => void;
  setActiveDestination: (d: Destination) => void;
  setActiveTrip: (t: TripDetailV3 | null) => void;
  selectTrip: (tripId: string) => Promise<TripDetailV3 | null>;
  renameTrip: (tripId: string, title: string) => Promise<TripDetailV3>;
  toggleSavePlace: (place: Partial<PlaceV3> & { place_id: string }) => Promise<boolean>;
  refreshAll: () => Promise<TravelerProfileV3 | null>;
  refreshTrips: (focusTripId?: string) => Promise<void>;
  refreshSaved: () => Promise<void>;
  refreshPassport: () => Promise<PassportSummaryV3 | null>;
  resetTravelState: () => void;
};

const TravelContext = createContext<TravelContextValue | null>(null);

export function TravelProvider({ children }: { children: ReactNode }) {
  const [initialSnap] = useState<TravelSessionSnapshot | null>(() => readWebSessionSnapshot());

  const [profile, setProfile] = useState<TravelerProfileV3 | null>(() => initialSnap?.profile ?? null);
  const [destinations, setDestinations] = useState<Destination[]>(
    () => (initialSnap?.destinations?.length ? initialSnap.destinations : [FALLBACK_DALAT])
  );
  const [activeDestination, setActiveDestination] = useState<Destination>(
    () => initialSnap?.activeDestination ?? FALLBACK_DALAT
  );
  const [trips, setTrips] = useState<TripSummaryV3[]>(() => initialSnap?.trips ?? []);
  const [activeTrip, setActiveTrip] = useState<TripDetailV3 | null>(() => initialSnap?.activeTrip ?? null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceRow[]>(() => initialSnap?.savedPlaces ?? []);
  const [passportSummary, setPassportSummary] = useState<PassportSummaryV3 | null>(null);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState<boolean>(() => Boolean(initialSnap));
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated && !profile && trips.length === 0 && !activeTrip) return;
    writeWebSessionSnapshot({
      profile,
      destinations,
      activeDestination,
      trips,
      activeTrip,
      savedPlaces,
    });
  }, [hydrated, profile, destinations, activeDestination, trips, activeTrip, savedPlaces]);

  const savedPlaceIds = useMemo(
    () => new Set(savedPlaces.map(r => r.place_id)),
    [savedPlaces]
  );

  const refreshSaved = useCallback(async () => {
    try {
      const rows = await fetchSavedPlaces();
      setSavedPlaces(rows);
    } catch {
      // ignore transient network errors
    }
  }, []);

  const refreshPassport = useCallback(async (): Promise<PassportSummaryV3 | null> => {
    try {
      const data = await fetchPassportV3();
      setPassportSummary(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const refreshTrips = useCallback(async (focusTripId?: string) => {
    try {
      const list = await fetchTripsV3();
      setTrips(list);
      const targetId = focusTripId || list.find(t => t.is_active)?.trip_id || list[0]?.trip_id;
      if (targetId) {
        const detail = await fetchTripDetailV3(targetId);
        setActiveTrip(detail);
      } else {
        setActiveTrip(null);
      }
    } catch {
      // preserve current state on transient failure
    }
  }, []);

  const selectTrip = useCallback(async (tripId: string) => {
    try {
      const detail = await patchTripV3(tripId, { is_active: true });
      setActiveTrip(detail);
      const list = await fetchTripsV3();
      setTrips(list);
      return detail;
    } catch {
      return null;
    }
  }, []);

  const renameTrip = useCallback(async (tripId: string, title: string) => {
    const updated = await patchTripV3(tripId, { title });
    setTrips(prev =>
      prev.map(t => (t.trip_id === tripId ? { ...t, title: updated.title } : t))
    );
    setActiveTrip(prev => (prev && prev.trip_id === tripId ? updated : prev));
    return updated;
  }, []);

  const refreshAll = useCallback(async (): Promise<TravelerProfileV3 | null> => {
    setLoading(true);
    setLoadError(null);
    try {
      const currentToken = await token();
      if (!currentToken) {
        clearWebSessionSnapshot();
        setHydrated(true);
        return null;
      }

      let unauthorized = false;
      let coreError: string | null = null;

      const captureErr = (e: unknown, isCore = false) => {
        const err = e as ApiError | undefined;
        if (err?.status === 401) {
          unauthorized = true;
        } else if (isCore && !coreError) {
          coreError = err?.message || 'Không thể kết nối máy chủ.';
        }
        return null;
      };

      const [prof, dests, saved, tripList, passport] = await Promise.all([
        fetchProfileV3().catch(e => captureErr(e, true)),
        fetchDestinations().catch(e => captureErr(e, false)),
        fetchSavedPlaces().catch(e => captureErr(e, false)),
        fetchTripsV3().catch(e => captureErr(e, true)),
        fetchPassportV3().catch(e => captureErr(e, false)),
      ]);

      if (unauthorized) {
        await clearToken();
        clearWebSessionSnapshot();
        clearPlaceSnapshotCache();
        setProfile(null);
        setTrips([]);
        setActiveTrip(null);
        setSavedPlaces([]);
        setPassportSummary(null);
        setHydrated(true);
        const authErr = new Error('Phiên đăng nhập đã hết hạn.') as ApiError;
        authErr.status = 401;
        throw authErr;
      }

      if (prof) setProfile(prof);
      if (dests && dests.length > 0) {
        setDestinations(dests);
        setActiveDestination(prev => {
          const updated = dests.find(d => d.destination_id === prev.destination_id);
          return updated || dests[0];
        });
      }
      if (saved) setSavedPlaces(saved);
      if (passport) setPassportSummary(passport);
      if (tripList) {
        setTrips(tripList);
        const activeId = tripList.find(t => t.is_active)?.trip_id || tripList[0]?.trip_id;
        if (activeId) {
          const detail = await fetchTripDetailV3(activeId).catch(e => captureErr(e, true));
          if (detail) {
            setActiveTrip(detail);
          }
        } else {
          setActiveTrip(null);
        }
      }
      if (coreError && !tripList) {
        setLoadError(coreError);
      } else {
        setLoadError(null);
      }
      return prof;
    } finally {
      setHydrated(true);
      setLoading(false);
    }
  }, []);

  const toggleSavePlace = useCallback(
    async (place: Partial<PlaceV3> & { place_id: string }) => {
      const exists = savedPlaceIds.has(place.place_id);
      if (exists) {
        setSavedPlaces(prev => prev.filter(r => r.place_id !== place.place_id));
        try {
          await removeBookmarkV3(place.place_id);
        } catch {
          void refreshSaved();
        }
        return false;
      }
      const optimistic: SavedPlaceRow = {
        place_id: place.place_id,
        destination_id: place.destination_id || activeDestination.destination_id,
        collection_name: 'Yêu thích',
        created_at: new Date().toISOString(),
        place: place as PlaceV3,
      };
      setSavedPlaces(prev => [optimistic, ...prev]);
      try {
        await saveBookmarkV3(place);
      } catch {
        void refreshSaved();
      }
      return true;
    },
    [savedPlaceIds, activeDestination.destination_id, refreshSaved]
  );

  const resetTravelState = useCallback(() => {
    clearWebSessionSnapshot();
    clearPlaceSnapshotCache();
    setProfile(null);
    setTrips([]);
    setActiveTrip(null);
    setSavedPlaces([]);
    setPassportSummary(null);
    setActiveDestination(FALLBACK_DALAT);
    setLoadError(null);
    setHydrated(false);
  }, []);

  return (
    <TravelContext.Provider
      value={{
        profile,
        destinations,
        activeDestination,
        trips,
        activeTrip,
        savedPlaces,
        savedPlaceIds,
        passportSummary,
        loading,
        hydrated,
        loadError,
        setProfile,
        setActiveDestination,
        setActiveTrip,
        selectTrip,
        renameTrip,
        toggleSavePlace,
        refreshAll,
        refreshTrips,
        refreshSaved,
        refreshPassport,
        resetTravelState,
      }}
    >
      {children}
    </TravelContext.Provider>
  );
}

export function useTravel() {
  const ctx = useContext(TravelContext);
  if (!ctx) throw new Error('useTravel must be used inside TravelProvider');
  return ctx;
}
