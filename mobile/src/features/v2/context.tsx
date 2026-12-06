import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import {
  getCurrentEnriched,
  getProfile,
  type EnrichedTrip,
  type RichPlace,
  type RiderProfile,
} from '@/services/v2-api';

const STAY_STORAGE_KEY = 'sta_selected_stay_v2';

type StoredStay = {
  id: string;
  name: string | null;
  place?: Partial<RichPlace> | null;
};

async function readStoredStay(): Promise<StoredStay | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof localStorage === 'undefined'
          ? null
          : localStorage.getItem(STAY_STORAGE_KEY)
        : await SecureStore.getItemAsync(STAY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredStay;
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}

async function writeStoredStay(data: StoredStay | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      if (data) localStorage.setItem(STAY_STORAGE_KEY, JSON.stringify(data));
      else localStorage.removeItem(STAY_STORAGE_KEY);
    } else if (data) {
      await SecureStore.setItemAsync(STAY_STORAGE_KEY, JSON.stringify(data));
    } else {
      await SecureStore.deleteItemAsync(STAY_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors on restricted platforms
  }
}

type AssistantState = {
  profile: RiderProfile | null;
  enriched: EnrichedTrip | null;
  selectedStayId: string | null;
  selectedStayName: string | null;
  selectedStayPlace: Partial<RichPlace> | null;
  demoSimEnabled: boolean;
  loading: boolean;
  setProfile: (p: RiderProfile | null) => void;
  setEnriched: (e: EnrichedTrip | null) => void;
  setSelectedStay: (
    id: string | null,
    name?: string | null,
    place?: Partial<RichPlace> | null
  ) => void;
  setDemoSimEnabled: (v: boolean) => void;
  refreshAll: () => Promise<{ profile: RiderProfile | null; enriched: EnrichedTrip | null }>;
  refreshTrip: () => Promise<EnrichedTrip | null>;
  refreshProfile: () => Promise<RiderProfile | null>;
  resetAssistantState: () => void;
};

const Ctx = createContext<AssistantState | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<RiderProfile | null>(null);
  const [enriched, setEnriched] = useState<EnrichedTrip | null>(null);
  const [selectedStayId, setSelectedStayId] = useState<string | null>(null);
  const [selectedStayName, setSelectedStayName] = useState<string | null>(null);
  const [selectedStayPlace, setSelectedStayPlace] = useState<Partial<RichPlace> | null>(null);
  const [demoSimEnabled, setDemoSimEnabled] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void readStoredStay().then(saved => {
      if (!active || !saved) return;
      setSelectedStayId(saved.id);
      setSelectedStayName(saved.name ?? null);
      setSelectedStayPlace(saved.place ?? null);
    });
    return () => {
      active = false;
    };
  }, []);

  const setSelectedStay = useCallback(
    (id: string | null, name?: string | null, place?: Partial<RichPlace> | null) => {
      setSelectedStayId(id);
      setSelectedStayName(name ?? place?.name ?? null);
      setSelectedStayPlace(place ?? null);
      if (id) {
        const compactPlace = place
          ? {
              place_id: place.place_id,
              name: place.name,
              address: place.address,
              lat: place.lat,
              lng: place.lng,
              price_min_vnd: place.price_min_vnd,
              price_max_vnd: place.price_max_vnd,
            }
          : null;
        void writeStoredStay({ id, name: name ?? place?.name ?? null, place: compactPlace });
      } else {
        void writeStoredStay(null);
      }
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    try {
      const p = await getProfile();
      setProfile(p);
      return p;
    } catch {
      return null;
    }
  }, []);

  const refreshTrip = useCallback(async () => {
    try {
      const e = await getCurrentEnriched();
      setEnriched(e);
      return e;
    } catch {
      return null;
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [p, e] = await Promise.all([refreshProfile(), refreshTrip()]);
      return { profile: p, enriched: e };
    } finally {
      setLoading(false);
    }
  }, [refreshProfile, refreshTrip]);

  const resetAssistantState = useCallback(() => {
    setProfile(null);
    setEnriched(null);
    setSelectedStayId(null);
    setSelectedStayName(null);
    setSelectedStayPlace(null);
    setDemoSimEnabled(false);
    void writeStoredStay(null);
  }, []);

  return (
    <Ctx.Provider
      value={{
        profile,
        enriched,
        selectedStayId,
        selectedStayName,
        selectedStayPlace,
        demoSimEnabled,
        loading,
        setProfile,
        setEnriched,
        setSelectedStay,
        setDemoSimEnabled,
        refreshAll,
        refreshTrip,
        refreshProfile,
        resetAssistantState,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAssistant() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAssistant must be used inside AssistantProvider');
  return ctx;
}
