import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  fetchDestinations,
  fetchProfileV3,
  fetchSavedPlaces,
  fetchTripDetailV3,
  fetchTripsV3,
  patchTripV3,
  removeBookmarkV3,
  saveBookmarkV3,
  type Destination,
  type PlaceV3,
  type SavedPlaceRow,
  type TravelerProfileV3,
  type TripDetailV3,
  type TripSummaryV3,
} from '@/services/travel-api';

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
  loading: boolean;
  setProfile: (p: TravelerProfileV3 | null) => void;
  setActiveDestination: (d: Destination) => void;
  setActiveTrip: (t: TripDetailV3 | null) => void;
  selectTrip: (tripId: string) => Promise<TripDetailV3 | null>;
  renameTrip: (tripId: string, title: string) => Promise<TripDetailV3>;
  toggleSavePlace: (place: Partial<PlaceV3> & { place_id: string }) => Promise<boolean>;
  refreshAll: () => Promise<TravelerProfileV3 | null>;
  refreshTrips: (focusTripId?: string) => Promise<void>;
  refreshSaved: () => Promise<void>;
  resetTravelState: () => void;
};

const TravelContext = createContext<TravelContextValue | null>(null);

export function TravelProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<TravelerProfileV3 | null>(null);
  const [destinations, setDestinations] = useState<Destination[]>([FALLBACK_DALAT]);
  const [activeDestination, setActiveDestination] = useState<Destination>(FALLBACK_DALAT);
  const [trips, setTrips] = useState<TripSummaryV3[]>([]);
  const [activeTrip, setActiveTrip] = useState<TripDetailV3 | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceRow[]>([]);
  const [loading, setLoading] = useState(false);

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
    try {
      const [prof, dests, saved, tripList] = await Promise.all([
        fetchProfileV3().catch(() => null),
        fetchDestinations().catch(() => null),
        fetchSavedPlaces().catch(() => null),
        fetchTripsV3().catch(() => null),
      ]);
      if (prof) setProfile(prof);
      if (dests && dests.length > 0) {
        setDestinations(dests);
        setActiveDestination(prev => {
          const updated = dests.find(d => d.destination_id === prev.destination_id);
          return updated || dests[0];
        });
      }
      if (saved) setSavedPlaces(saved);
      if (tripList) {
        setTrips(tripList);
        const activeId = tripList.find(t => t.is_active)?.trip_id || tripList[0]?.trip_id;
        if (activeId) {
          const detail = await fetchTripDetailV3(activeId).catch(() => null);
          if (detail) setActiveTrip(detail);
        } else {
          setActiveTrip(null);
        }
      }
      return prof;
    } finally {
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
    setProfile(null);
    setTrips([]);
    setActiveTrip(null);
    setSavedPlaces([]);
    setActiveDestination(FALLBACK_DALAT);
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
        loading,
        setProfile,
        setActiveDestination,
        setActiveTrip,
        selectTrip,
        renameTrip,
        toggleSavePlace,
        refreshAll,
        refreshTrips,
        refreshSaved,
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
