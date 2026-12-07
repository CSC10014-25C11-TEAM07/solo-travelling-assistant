import { router } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddToTripSheet } from '@/components/travel/AddToTripSheet';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton, ThemeModeSegmentedControl } from '@/components/ui/travel-primitives';
import { logout } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import {
  GROUP_LABELS,
  INTEREST_OPTIONS,
  TRANSPORT_LABELS,
  updateProfileV3,
  type PlaceV3,
  type TransportMode,
  type TravelGroup,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, radius, spacing } from '@/theme/highland';

const BUDGET_TIERS: { id: 'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY'; label: string }[] = [
  { id: 'BUDGET', label: 'Tiết kiệm' },
  { id: 'MODERATE', label: 'Vừa phải' },
  { id: 'COMFORT', label: 'Thoải mái' },
  { id: 'LUXURY', label: 'Cao cấp' },
];

export default function SavedAndProfileScreen() {
  const { theme } = useAppTheme();
  const { account, setAccount } = usePlan();
  const {
    profile,
    setProfile,
    savedPlaces,
    resetTravelState,
    activeDestination,
  } = useTravel();

  const [section, setSection] = useState<'SAVED' | 'PROFILE'>('SAVED');
  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [homeCity, setHomeCity] = useState('');
  const [defaultTransport, setDefaultTransport] = useState<TransportMode>('FLIGHT');
  const [defaultGroup, setDefaultGroup] = useState<TravelGroup>('SOLO');
  const [budgetTier, setBudgetTier] = useState<'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY'>('MODERATE');
  const [stylesList, setStylesList] = useState<string[]>(['nature', 'food', 'cafe']);
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const [hydratedProfileKey, setHydratedProfileKey] = useState<string>('');
  const profileKey = profile ? `${profile.user_id}:${profile.updated_at || ''}` : '';
  if (profile && profileKey !== hydratedProfileKey) {
    setHydratedProfileKey(profileKey);
    setDisplayName(profile.display_name || '');
    setHomeCity(profile.home_city || '');
    setDefaultTransport(profile.default_transport || 'FLIGHT');
    setDefaultGroup(profile.default_group || 'SOLO');
    setBudgetTier(profile.budget_tier || 'MODERATE');
    setStylesList(profile.travel_styles?.length ? profile.travel_styles : ['nature', 'food', 'cafe']);
    setDietaryNotes(profile.dietary_notes || '');
    setEmergencyName(profile.emergency_contact_name || '');
    setEmergencyPhone(profile.emergency_contact_phone || '');
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3500);
  }

  function toggleStyle(id: string) {
    setStylesList(prev =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter(x => x !== id) : prev) : [...prev, id]
    );
  }

  async function handleSaveProfile() {
    setSaving(true);
    try {
      const updated = await updateProfileV3({
        display_name: displayName.trim(),
        home_city: homeCity.trim(),
        default_transport: defaultTransport,
        default_group: defaultGroup,
        budget_tier: budgetTier,
        travel_styles: stylesList,
        dietary_notes: dietaryNotes.trim(),
        emergency_contact_name: emergencyName.trim(),
        emergency_contact_phone: emergencyPhone.trim(),
      });
      setProfile(updated);
      showToast('Đã lưu hồ sơ du lịch của bạn.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Chưa lưu được hồ sơ.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // ignore
    }
    setAccount(null);
    resetTravelState();
    router.replace('/login');
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={styles.headerInner}>
          <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.ink }]}>
            {section === 'SAVED' ? 'Địa điểm đã lưu' : 'Hồ sơ & Cài đặt'}
          </Text>
          <View style={[styles.segBar, { backgroundColor: theme.bg }]}>
            <Pressable
              onPress={() => setSection('SAVED')}
              style={[
                styles.segBtn,
                section === 'SAVED' && { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 },
              ]}
            >
              <AppIcon
                name="heart"
                size={15}
                color={section === 'SAVED' ? theme.accent : theme.muted}
                weight={section === 'SAVED' ? 'fill' : 'regular'}
              />
              <Text
                style={[
                  styles.segText,
                  { color: section === 'SAVED' ? theme.ink : theme.muted },
                ]}
              >
                Đã lưu ({savedPlaces.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSection('PROFILE')}
              style={[
                styles.segBtn,
                section === 'PROFILE' && { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1 },
              ]}
            >
              <AppIcon
                name="user"
                size={15}
                color={section === 'PROFILE' ? theme.primary : theme.muted}
                weight={section === 'PROFILE' ? 'fill' : 'regular'}
              />
              <Text
                style={[
                  styles.segText,
                  { color: section === 'PROFILE' ? theme.ink : theme.muted },
                ]}
              >
                Hồ sơ
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {section === 'SAVED' ? (
          savedPlaces.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={[styles.emptyCircle, { backgroundColor: theme.accentSoft }]}>
                <AppIcon name="heart" size={30} color={theme.accent} weight="duotone" />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                Chưa có địa điểm yêu thích nào
              </Text>
              <Text style={[styles.emptySub, { color: theme.muted }]}>
                Nhấn biểu tượng trái tim trên bất kỳ khách sạn, quán ăn hay điểm tham quan nào để
                lưu lại cho các chuyến đi sắp tới.
              </Text>
              <ActionButton
                label="Khám phá địa điểm"
                icon="compass"
                onPress={() => router.push('/(tabs)/explore')}
              />
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {savedPlaces.map(row =>
                row.place ? (
                  <PlaceCardV3
                    key={row.place_id}
                    place={row.place}
                    horizontal
                    onPress={() => router.push(`/place/${encodeURIComponent(row.place_id)}`)}
                    onAddPress={() => setAddTarget(row.place)}
                  />
                ) : null
              )}
            </View>
          )
        ) : (
          <View style={{ gap: 16 }}>
            {/* Account Summary */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.accountRow}>
                <View style={[styles.avatar, { backgroundColor: theme.primarySoft }]}>
                  <AppIcon name="user" size={24} color={theme.primary} weight="duotone" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.accountName, { color: theme.ink }]}>
                    {displayName || account || 'Du khách Solo Travelling'}
                  </Text>
                  <Text style={[styles.accountMeta, { color: theme.muted }]}>
                    {homeCity ? `Xuất phát thường xuyên từ ${homeCity}` : 'Cập nhật sở thích để gợi ý chuẩn xác hơn'}
                  </Text>
                </View>
              </View>
            </View>

            {/* Preferences Form */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Hồ sơ & Sở thích du lịch</Text>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Tên hiển thị</Text>
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="Tên của bạn"
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Thành phố xuất phát mặc định</Text>
                <TextInput
                  value={homeCity}
                  onChangeText={setHomeCity}
                  placeholder="VD: TP. Hồ Chí Minh, Hà Nội, Đà Nẵng..."
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Phương tiện di chuyển ưa thích</Text>
                <View style={styles.chipRow}>
                  {(Object.keys(TRANSPORT_LABELS) as TransportMode[]).map(t => {
                    const active = defaultTransport === t;
                    return (
                      <Pressable
                        key={t}
                        onPress={() => setDefaultTransport(t)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {TRANSPORT_LABELS[t]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Nhóm đi thường xuyên</Text>
                <View style={styles.chipRow}>
                  {(Object.keys(GROUP_LABELS) as TravelGroup[]).map(g => {
                    const active = defaultGroup === g;
                    return (
                      <Pressable
                        key={g}
                        onPress={() => setDefaultGroup(g)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {GROUP_LABELS[g]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Mức ngân sách quen thuộc</Text>
                <View style={styles.chipRow}>
                  {BUDGET_TIERS.map(b => {
                    const active = budgetTier === b.id;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setBudgetTier(b.id)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {b.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Sở thích du lịch</Text>
                <View style={styles.chipRow}>
                  {INTEREST_OPTIONS.map(opt => {
                    const active = stylesList.includes(opt.id);
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => toggleStyle(opt.id)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primarySoft : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? theme.primary : theme.ink }]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Ghi chú ăn uống / lưu ý riêng</Text>
                <TextInput
                  value={dietaryNotes}
                  onChangeText={setDietaryNotes}
                  placeholder="VD: Ăn chay, không ăn hải sản, thích chỗ yên tĩnh..."
                  placeholderTextColor={theme.muted}
                  style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Liên hệ khẩn cấp (tùy chọn)</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={emergencyName}
                    onChangeText={setEmergencyName}
                    placeholder="Tên người thân"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { flex: 1, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                  />
                  <TextInput
                    value={emergencyPhone}
                    onChangeText={setEmergencyPhone}
                    keyboardType="phone-pad"
                    placeholder="Số điện thoại"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { flex: 1, backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
                  />
                </View>
              </View>

              <ActionButton
                label={saving ? 'Đang lưu...' : 'Lưu hồ sơ du lịch'}
                icon="checkCircle"
                loading={saving}
                onPress={() => void handleSaveProfile()}
              />
            </View>

            {/* Appearance */}
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.cardTitle, { color: theme.ink }]}>Giao diện hiển thị</Text>
              <ThemeModeSegmentedControl />
            </View>

            {/* Sign out */}
            <ActionButton
              label="Đăng xuất tài khoản"
              icon="logout"
              variant="danger"
              onPress={() => void handleLogout()}
            />
          </View>
        )}
      </ScrollView>

      <AddToTripSheet
        visible={Boolean(addTarget)}
        place={addTarget}
        onClose={() => setAddTarget(null)}
        onAdded={(_, msg) => showToast(msg)}
        onRequestNewTrip={() => setWizardOpen(true)}
      />

      <TripWizardModal
        visible={wizardOpen}
        initialDestination={activeDestination}
        onClose={() => setWizardOpen(false)}
        onCreated={() => router.push('/(tabs)/trip')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 10,
  },
  headerInner: {
    gap: 10,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  headerTitle: {
    fontSize: 21,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.3,
  },
  segBar: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.md,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segText: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  content: {
    padding: spacing.md,
    paddingBottom: 32,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  emptyCard: {
    padding: 28,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  emptyCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: fonts.sansBold,
  },
  emptySub: {
    fontSize: 13.5,
    fontFamily: fonts.sans,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 6,
  },
  card: {
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 14,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountName: {
    fontSize: 17,
    fontFamily: fonts.sansBold,
  },
  accountMeta: {
    fontSize: 12.5,
    fontFamily: fonts.sans,
    marginTop: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontFamily: fonts.sansBold,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  input: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: fonts.sans,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
});
