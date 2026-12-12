import { router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon } from '@/components/ui/AppIcon';
import { ActionButton } from '@/components/ui/travel-primitives';
import { usePlan } from '@/features/plan/state';
import { useTravel } from '@/features/travel/context';
import { useDesktopLayout } from '@/hooks/use-desktop-layout';
import {
  GROUP_LABELS,
  INTEREST_OPTIONS,
  PACE_LABELS,
  TRANSPORT_LABELS,
  updateProfileV3,
  type DailyRhythm,
  type FitnessLevel,
  type TransportMode,
  type TravelGroup,
  type TripPace,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics, type AppIconName } from '@/theme/highland';

const HOME_CITY_CHIPS = [
  'TP. Hồ Chí Minh',
  'Hà Nội',
  'Đà Nẵng',
  'Cần Thơ',
  'Nha Trang',
  'Biên Hòa',
];

const TRANSPORT_CHOICES: { id: TransportMode; icon: AppIconName }[] = [
  { id: 'FLIGHT', icon: 'airplane' },
  { id: 'CAR', icon: 'car' },
  { id: 'BUS', icon: 'bus' },
  { id: 'TRAIN', icon: 'train' },
  { id: 'MOTORBIKE', icon: 'navigate' },
  { id: 'LOCAL_ONLY', icon: 'compass' },
];

const GROUP_CHOICES: { id: TravelGroup; icon: AppIconName }[] = [
  { id: 'SOLO', icon: 'user' },
  { id: 'COUPLE', icon: 'heart' },
  { id: 'FRIENDS', icon: 'smile' },
  { id: 'FAMILY', icon: 'home' },
];

const BUDGET_CHOICES: {
  id: 'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY';
  label: string;
  hint: string;
}[] = [
  { id: 'BUDGET', label: 'Tiết kiệm', hint: '~600k–900k/ngày' },
  { id: 'MODERATE', label: 'Cân bằng', hint: '~1–1.5 triệu/ngày' },
  { id: 'COMFORT', label: 'Thoải mái', hint: '~1.8–2.8 triệu/ngày' },
  { id: 'LUXURY', label: 'Cao cấp', hint: '> 3 triệu/ngày' },
];

const STAY_CHOICES: { id: string; label: string; icon: AppIconName }[] = [
  { id: 'HOTEL', label: 'Khách sạn', icon: 'suitcase' },
  { id: 'HOMESTAY', label: 'Homestay', icon: 'home' },
  { id: 'RESORT', label: 'Resort', icon: 'sun' },
  { id: 'HOSTEL', label: 'Hostel', icon: 'compass' },
];

const FITNESS_CHOICES: { id: FitnessLevel; label: string; hint: string }[] = [
  { id: 'LIGHT', label: 'Nhẹ nhàng', hint: 'Ít đi bộ, tránh dốc cao' },
  { id: 'MODERATE', label: 'Vừa phải', hint: 'Cân bằng di chuyển & nghỉ' },
  { id: 'ACTIVE', label: 'Năng động', hint: 'Ưa khám phá, đi nhiều' },
];

const RHYTHM_CHOICES: { id: DailyRhythm; label: string; hint: string }[] = [
  { id: 'EARLY_BIRD', label: 'Dậy sớm', hint: 'Khởi hành từ 07:30' },
  { id: 'BALANCED', label: 'Cân bằng', hint: 'Khởi hành từ 08:30' },
  { id: 'LATE_RISER', label: 'Thong thả sáng', hint: 'Khởi hành từ 09:30' },
];

const PACE_CHOICES: TripPace[] = ['RELAXED', 'BALANCED', 'PACKED'];

function normalizeStyles(raw?: string[]): string[] {
  const validIds = new Set(INTEREST_OPTIONS.map(o => o.id));
  const out = (raw || [])
    .map(s => (s === 'coffee' ? 'cafe' : s))
    .filter(s => validIds.has(s));
  return out.length > 0 ? Array.from(new Set(out)) : ['nature', 'food', 'cafe'];
}

export default function OnboardingScreen() {
  const { theme } = useAppTheme();
  const { isDesktop } = useDesktopLayout();
  const { account } = usePlan();
  const { profile, setProfile } = useTravel();

  const [step, setStep] = useState<1 | 2>(1);
  const [displayName, setDisplayName] = useState(() => profile?.display_name || account || '');
  const [homeCity, setHomeCity] = useState(() => profile?.home_city || 'TP. Hồ Chí Minh');
  const [defaultTransport, setDefaultTransport] = useState<TransportMode>(
    () => profile?.default_transport || 'FLIGHT'
  );
  const [defaultGroup, setDefaultGroup] = useState<TravelGroup>(
    () => profile?.default_group || 'SOLO'
  );
  const [budgetTier, setBudgetTier] = useState<'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY'>(
    () => profile?.budget_tier || 'MODERATE'
  );
  const [preferredStayStyle, setPreferredStayStyle] = useState(
    () => profile?.preferred_stay_style || 'HOTEL'
  );
  const [travelStyles, setTravelStyles] = useState<string[]>(() =>
    normalizeStyles(profile?.travel_styles)
  );
  const [fitnessLevel, setFitnessLevel] = useState<FitnessLevel>(
    () => profile?.fitness_level || 'MODERATE'
  );
  const [dailyRhythm, setDailyRhythm] = useState<DailyRhythm>(
    () => profile?.daily_rhythm || 'BALANCED'
  );
  const [preferredPace, setPreferredPace] = useState<TripPace>(
    () => profile?.preferred_pace || 'BALANCED'
  );
  const [dietaryNotes, setDietaryNotes] = useState(() => profile?.dietary_notes || '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleStyle(id: string) {
    setTravelStyles(prev =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter(x => x !== id)
          : prev
        : [...prev, id]
    );
  }

  async function handleFinish() {
    setError('');
    setSaving(true);
    try {
      const updated = await updateProfileV3({
        display_name: displayName.trim() || account || 'Du khách',
        home_city: homeCity.trim() || 'TP. Hồ Chí Minh',
        default_transport: defaultTransport,
        default_group: defaultGroup,
        budget_tier: budgetTier,
        preferred_stay_style: preferredStayStyle,
        travel_styles: travelStyles,
        fitness_level: fitnessLevel,
        daily_rhythm: dailyRhythm,
        preferred_pace: preferredPace,
        dietary_notes: dietaryNotes.trim(),
        onboarding_completed: true,
      });
      setProfile(updated);
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa lưu được hồ sơ du lịch. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Progress Header */}
        <View
          style={[
            styles.headerBar,
            { backgroundColor: theme.surface, borderBottomColor: theme.border },
          ]}
        >
          <View style={[styles.headerInner, isDesktop && styles.desktopInner]}>
            <View style={styles.brandRow}>
              <View style={[styles.brandIcon, { backgroundColor: theme.primary }]}>
                <AppIcon name="sparkle" size={18} color="#FFFFFF" weight="fill" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.eyebrow, { color: theme.primary }]}>
                  THIẾT LẬP HỒ SƠ DU LỊCH · BƯỚC {step}/2
                </Text>
                <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.ink }]}>
                  {step === 1 ? 'Thói quen di chuyển & ngân sách' : 'Sở thích & thể lực cá nhân'}
                </Text>
              </View>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: theme.surfaceMuted }]}>
              <View
                style={[
                  styles.progressFill,
                  { backgroundColor: theme.primary, width: step === 1 ? '50%' : '100%' },
                ]}
              />
            </View>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScroll]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.infoBanner, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
            <AppIcon name="check" size={16} color={theme.primary} weight="bold" />
            <Text style={[styles.infoBannerText, { color: theme.ink }]}>
              Thiết lập 1 lần duy nhất — mọi tùy chọn sẽ tự động điền sẵn khi tạo chuyến đi và giúp AI xếp lịch trình phù hợp nhất với bạn.
            </Text>
          </View>

          {step === 1 ? (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {/* Display name & Home city */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Tên hiển thị</Text>
                <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <AppIcon name="user" size={16} color={theme.primary} weight="fill" />
                  <TextInput
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="Ví dụ: Minh Anh"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { color: theme.ink }]}
                  />
                </View>
              </View>

              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Thành phố xuất phát mặc định</Text>
                <View style={[styles.inputShell, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <AppIcon name="pin" size={16} color={theme.primary} weight="fill" />
                  <TextInput
                    value={homeCity}
                    onChangeText={setHomeCity}
                    placeholder="TP. Hồ Chí Minh"
                    placeholderTextColor={theme.muted}
                    style={[styles.input, { color: theme.ink }]}
                  />
                </View>
                <View style={styles.chipWrap}>
                  {HOME_CITY_CHIPS.map(city => {
                    const active = homeCity.trim().toLowerCase() === city.toLowerCase();
                    return (
                      <Pressable
                        key={city}
                        onPress={() => setHomeCity(city)}
                        accessibilityRole="button"
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {city}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Default Transport */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Phương tiện ưu tiên</Text>
                <View style={styles.gridTwo}>
                  {TRANSPORT_CHOICES.map(opt => {
                    const active = defaultTransport === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setDefaultTransport(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.optionTile,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name={opt.icon}
                          size={16}
                          color={active ? '#FFFFFF' : theme.primary}
                          weight="fill"
                        />
                        <Text
                          numberOfLines={1}
                          style={[styles.optionTileText, { color: active ? '#FFFFFF' : theme.ink }]}
                        >
                          {TRANSPORT_LABELS[opt.id]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Default Group */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Bạn thường đi du lịch với ai?</Text>
                <View style={styles.gridTwo}>
                  {GROUP_CHOICES.map(opt => {
                    const active = defaultGroup === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setDefaultGroup(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.optionTile,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name={opt.icon}
                          size={16}
                          color={active ? '#FFFFFF' : theme.primary}
                          weight="fill"
                        />
                        <Text
                          numberOfLines={1}
                          style={[styles.optionTileText, { color: active ? '#FFFFFF' : theme.ink }]}
                        >
                          {GROUP_LABELS[opt.id]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Budget Tier */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Mức ngân sách mong muốn</Text>
                <View style={styles.gridTwo}>
                  {BUDGET_CHOICES.map(opt => {
                    const active = budgetTier === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setBudgetTier(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.stackTile,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.stackTitle, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {opt.label}
                        </Text>
                        <Text style={[styles.stackHint, { color: active ? '#EFF3FF' : theme.muted }]}>
                          {opt.hint}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {/* Preferred Stay Style */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Loại hình lưu trú yêu thích</Text>
                <View style={styles.gridTwo}>
                  {STAY_CHOICES.map(opt => {
                    const active = preferredStayStyle === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setPreferredStayStyle(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.optionTile,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <AppIcon
                          name={opt.icon}
                          size={16}
                          color={active ? '#FFFFFF' : theme.primary}
                          weight="fill"
                        />
                        <Text style={[styles.optionTileText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Travel Styles */}
              <View style={styles.section}>
                <View style={styles.labelRow}>
                  <Text style={[styles.sectionLabel, { color: theme.ink }]}>Phong cách & sở thích du lịch</Text>
                  <Text style={[styles.labelCount, { color: theme.primary }]}>
                    Đã chọn {travelStyles.length}
                  </Text>
                </View>
                <View style={styles.chipWrap}>
                  {INTEREST_OPTIONS.map(opt => {
                    const active = travelStyles.includes(opt.id);
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => toggleStyle(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Fitness Level */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Thể lực & khả năng đi bộ</Text>
                <View style={styles.colList}>
                  {FITNESS_CHOICES.map(opt => {
                    const active = fitnessLevel === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setFitnessLevel(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.rowChoice,
                          {
                            backgroundColor: active ? theme.primarySoft : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.stackTitle, { color: theme.ink }]}>{opt.label}</Text>
                          <Text style={[styles.stackHint, { color: theme.muted }]}>{opt.hint}</Text>
                        </View>
                        <View
                          style={[
                            styles.radioDot,
                            {
                              borderColor: active ? theme.primary : theme.border,
                              backgroundColor: active ? theme.primary : 'transparent',
                            },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Daily Rhythm */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Nhịp sinh học trong ngày</Text>
                <View style={styles.gridThree}>
                  {RHYTHM_CHOICES.map(opt => {
                    const active = dailyRhythm === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setDailyRhythm(opt.id)}
                        accessibilityRole="button"
                        style={[
                          styles.stackTile,
                          {
                            flex: 1,
                            minWidth: 100,
                            backgroundColor: active ? theme.primary : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <Text style={[styles.stackTitle, { color: active ? '#FFFFFF' : theme.ink }]}>
                          {opt.label}
                        </Text>
                        <Text style={[styles.stackHint, { color: active ? '#EFF3FF' : theme.muted }]}>
                          {opt.hint}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Pace */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>Nhịp độ lịch trình mặc định</Text>
                <View style={styles.colList}>
                  {PACE_CHOICES.map(p => {
                    const active = preferredPace === p;
                    return (
                      <Pressable
                        key={p}
                        onPress={() => setPreferredPace(p)}
                        accessibilityRole="button"
                        style={[
                          styles.rowChoice,
                          {
                            backgroundColor: active ? theme.primarySoft : theme.bg,
                            borderColor: active ? theme.primary : theme.border,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.stackTitle, { color: theme.ink }]}>
                            {PACE_LABELS[p].label}
                          </Text>
                          <Text style={[styles.stackHint, { color: theme.muted }]}>
                            {PACE_LABELS[p].desc}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.radioDot,
                            {
                              borderColor: active ? theme.primary : theme.border,
                              backgroundColor: active ? theme.primary : 'transparent',
                            },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Dietary / Mobility Notes */}
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: theme.ink }]}>
                  Ghi chú ăn uống / lưu ý riêng (không bắt buộc)
                </Text>
                <TextInput
                  value={dietaryNotes}
                  onChangeText={setDietaryNotes}
                  placeholder="Ví dụ: Ăn chay, dị ứng hải sản, say xe..."
                  placeholderTextColor={theme.muted}
                  multiline
                  style={[
                    styles.notesInput,
                    { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                  ]}
                />
              </View>
            </View>
          )}

          {!!error && (
            <View style={[styles.errorBox, { backgroundColor: theme.dangerSoft, borderColor: theme.danger }]}>
              <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
            </View>
          )}
        </ScrollView>

        {/* Sticky Footer CTA */}
        <View
          style={[
            styles.footerBar,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}
        >
          <View style={[styles.footerInner, isDesktop && styles.desktopInner]}>
            {step === 2 && (
              <Pressable
                onPress={() => setStep(1)}
                accessibilityRole="button"
                style={[styles.backStepBtn, { borderColor: theme.border, backgroundColor: theme.bg }]}
              >
                <AppIcon name="arrowLeft" size={16} color={theme.ink} weight="bold" />
                <Text style={[styles.backStepText, { color: theme.ink }]}>Quay lại</Text>
              </Pressable>
            )}
            <View style={{ flex: 1 }}>
              {step === 1 ? (
                <ActionButton
                  label="Tiếp tục · Sở thích & Thể lực"
                  icon="arrowRight"
                  onPress={() => setStep(2)}
                />
              ) : (
                <ActionButton
                  label={saving ? 'Đang lưu hồ sơ...' : 'Hoàn tất & Khám phá ngay'}
                  icon="check"
                  loading={saving}
                  onPress={() => void handleFinish()}
                />
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerBar: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerInner: { width: '100%', gap: 10 },
  desktopInner: { maxWidth: 680, alignSelf: 'center', width: '100%' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  brandIcon: {
    width: 38,
    height: 38,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrow: {
    fontFamily: fonts.sansBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  headerTitle: {
    fontFamily: fonts.sansExtraBold,
    fontSize: surfaceMetrics.screenTitleSize - 1,
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  progressTrack: {
    height: 5,
    borderRadius: 99,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 99,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  desktopScroll: {
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
  },
  infoBannerText: {
    flex: 1,
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.cardRadius,
    padding: 18,
    gap: spacing.lg,
  },
  section: { gap: 10 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
  },
  labelCount: {
    fontFamily: fonts.sansBold,
    fontSize: 12,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    height: surfaceMetrics.inputHeight,
  },
  input: {
    flex: 1,
    fontFamily: fonts.sansMedium,
    fontSize: 14,
    paddingVertical: 0,
  },
  notesInput: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
    minHeight: 74,
    textAlignVertical: 'top',
    fontFamily: fonts.sans,
    fontSize: 14,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.chipRadius,
    minHeight: surfaceMetrics.chipHeight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 12.5,
  },
  gridTwo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  gridThree: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    paddingVertical: 11,
    width: '48%',
    flexGrow: 1,
  },
  optionTileText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
    flexShrink: 1,
  },
  stackTile: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 12,
    paddingVertical: 11,
    width: '48%',
    flexGrow: 1,
    gap: 3,
  },
  stackTitle: {
    fontFamily: fonts.sansBold,
    fontSize: 13.5,
  },
  stackHint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  colList: { gap: 8 },
  rowChoice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  radioDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    padding: 12,
  },
  errorText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13,
  },
  footerBar: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  footerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  backStepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: surfaceMetrics.controlRadius,
    paddingHorizontal: 14,
    height: surfaceMetrics.inputHeight,
  },
  backStepText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14,
  },
});
