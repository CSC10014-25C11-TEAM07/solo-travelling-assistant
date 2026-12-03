import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

import {
  getCurrentEnriched,
  getProfile,
  type EnrichedTrip,
  type RiderProfile,
} from '@/services/v2-api';

type AssistantState = {
  profile: RiderProfile | null;
  enriched: EnrichedTrip | null;
  selectedStayId: string | null;
  selectedStayName: string | null;
  demoSimEnabled: boolean;
  loading: boolean;
  setProfile: (p: RiderProfile | null) => void;
  setEnriched: (e: EnrichedTrip | null) => void;
  setSelectedStay: (id: string | null, name?: string | null) => void;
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
  const [demoSimEnabled, setDemoSimEnabled] = useState(false);
  const [loading, setLoading] = useState(false);

  const setSelectedStay = useCallback((id: string | null, name?: string | null) => {
    setSelectedStayId(id);
    setSelectedStayName(name ?? null);
  }, []);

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
    setDemoSimEnabled(false);
  }, []);

  return (
    <Ctx.Provider
      value={{
        profile,
        enriched,
        selectedStayId,
        selectedStayName,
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
