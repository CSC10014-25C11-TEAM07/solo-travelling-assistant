import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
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
import { PassportStampSvg } from '@/components/travel/PassportStampSvg';
import { PlaceCardV3 } from '@/components/travel/PlaceCardV3';
import { TripWizardModal } from '@/components/travel/TripWizardModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { SpringPressable } from '@/components/ui/MotionPrimitives';
import { ActionButton } from '@/components/ui/travel-primitives';
import {
  changePassword,
  getRecoverySettings,
  logout,
  updateRecoverySettings,
} from '@/features/plan/api';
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
  type PlaceV3,
  type TransportMode,
  type TravelGroup,
  type TripPace,
} from '@/services/travel-api';
import { useAppTheme } from '@/theme/ThemeProvider';
import { fonts, spacing, surfaceMetrics } from '@/theme/highland';
import { formatAccountDisplayName, isGuestOrDemoUsername } from '@/utils/guest-account';
import { evaluatePasswordRules, isValidRecoveryEmail } from '@/utils/password-recovery';

const BUDGET_TIERS: { id: 'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY'; label: string }[] = [
  { id: 'BUDGET', label: 'Tiết kiệm' },
  { id: 'MODERATE', label: 'Vừa phải' },
  { id: 'COMFORT', label: 'Thoải mái' },
  { id: 'LUXURY', label: 'Cao cấp' },
];

const FITNESS_LEVELS: { id: FitnessLevel; label: string }[] = [
  { id: 'LIGHT', label: 'Nhẹ nhàng · Ít đi bộ' },
  { id: 'MODERATE', label: 'Vừa phải' },
  { id: 'ACTIVE', label: 'Năng động · Ưa khám phá' },
];

const DAILY_RHYTHMS: { id: DailyRhythm; label: string }[] = [
  { id: 'EARLY_BIRD', label: 'Dậy sớm (07:30)' },
  { id: 'BALANCED', label: 'Cân bằng (08:30)' },
  { id: 'LATE_RISER', label: 'Khởi hành muộn (09:30)' },
];

const STAY_STYLES: { id: string; label: string }[] = [
  { id: 'HOMESTAY', label: 'Homestay' },
  { id: 'HOTEL', label: 'Khách sạn' },
  { id: 'RESORT', label: 'Resort' },
  { id: 'HOSTEL', label: 'Hostel' },
];

const PACE_OPTIONS: TripPace[] = ['RELAXED', 'BALANCED', 'PACKED'];

const INITIAL_SAVED_PREVIEW = 4;

export default function ProfileScreen() {
  const isFocused = useIsFocused();
  const { theme } = useAppTheme();
  const { isDesktop, contentMaxWidth, floatingDockClearance } = useDesktopLayout();
  const { account, setAccount } = usePlan();
  const {
    profile,
    setProfile,
    trips,
    savedPlaces,
    passportSummary,
    refreshPassport,
    resetTravelState,
    activeDestination,
  } = useTravel();

  useEffect(() => {
    if (isFocused) {
      void refreshPassport();
    }
  }, [isFocused, refreshPassport]);

  const [savedExpanded, setSavedExpanded] = useState(false);
  const [addTarget, setAddTarget] = useState<PlaceV3 | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Profile fields
  const [displayName, setDisplayName] = useState('');
  const [homeCity, setHomeCity] = useState('');
  const [defaultTransport, setDefaultTransport] = useState<TransportMode>('FLIGHT');
  const [defaultGroup, setDefaultGroup] = useState<TravelGroup>('SOLO');
  const [budgetTier, setBudgetTier] = useState<'BUDGET' | 'MODERATE' | 'COMFORT' | 'LUXURY'>('MODERATE');
  const [fitnessLevel, setFitnessLevel] = useState<FitnessLevel>('MODERATE');
  const [dailyRhythm, setDailyRhythm] = useState<DailyRhythm>('BALANCED');
  const [preferredPace, setPreferredPace] = useState<TripPace>('BALANCED');
  const [preferredStayStyle, setPreferredStayStyle] = useState('HOTEL');
  const [stylesList, setStylesList] = useState<string[]>(['nature', 'food', 'cafe']);
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  // Security & password recovery state
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [hasRecoveryKey, setHasRecoveryKey] = useState(false);
  const [isDemoAccount, setIsDemoAccount] = useState(false);
  const [freshRecoveryKey, setFreshRecoveryKey] = useState('');
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [securityError, setSecurityError] = useState('');

  // Inline change-password state
  const [passwordFormOpen, setPasswordFormOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    let active = true;
    getRecoverySettings()
      .then(res => {
        if (!active) return;
        setRecoveryEmail(res.recovery_email || '');
        setHasRecoveryKey(Boolean(res.has_recovery_key));
        setIsDemoAccount(Boolean(res.is_demo_account));
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, [account]);

  const [hydratedProfileKey, setHydratedProfileKey] = useState<string>('');
  const profileKey = profile ? `${profile.user_id}:${profile.updated_at || ''}` : '';
  if (profile && profileKey !== hydratedProfileKey) {
    setHydratedProfileKey(profileKey);
    setDisplayName(profile.display_name || '');
    setHomeCity(profile.home_city || '');
    setDefaultTransport(profile.default_transport || 'FLIGHT');
    setDefaultGroup(profile.default_group || 'SOLO');
    setBudgetTier(profile.budget_tier || 'MODERATE');
    setFitnessLevel(profile.fitness_level || 'MODERATE');
    setDailyRhythm(profile.daily_rhythm || 'BALANCED');
    setPreferredPace(profile.preferred_pace || 'BALANCED');
    setPreferredStayStyle(profile.preferred_stay_style || 'HOTEL');
    setStylesList(
      profile.travel_styles?.length
        ? Array.from(new Set(profile.travel_styles.map(s => (s === 'coffee' ? 'cafe' : s))))
        : ['nature', 'food', 'cafe']
    );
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
        fitness_level: fitnessLevel,
        daily_rhythm: dailyRhythm,
        preferred_pace: preferredPace,
        preferred_stay_style: preferredStayStyle,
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

  async function handleSaveRecoveryEmail() {
    setSecurityError('');
    const trimmed = recoveryEmail.trim().toLowerCase();
    if (trimmed && !isValidRecoveryEmail(trimmed)) {
      setSecurityError('Địa chỉ email khôi phục chưa đúng định dạng.');
      return;
    }
    setSavingSecurity(true);
    try {
      const updated = await updateRecoverySettings({ recoveryEmail: trimmed });
      setRecoveryEmail(updated.recovery_email || '');
      setHasRecoveryKey(Boolean(updated.has_recovery_key));
      showToast(
        trimmed
          ? 'Đã lưu email khôi phục mật khẩu.'
          : 'Đã gỡ email khôi phục khỏi tài khoản.'
      );
    } catch (e) {
      setSecurityError(e instanceof Error ? e.message : 'Chưa lưu được email khôi phục.');
    } finally {
      setSavingSecurity(false);
    }
  }

  async function handleGenerateRecoveryKey() {
    setSecurityError('');
    setSavingSecurity(true);
    try {
      const updated = await updateRecoverySettings({ generateRecoveryKey: true });
      setHasRecoveryKey(Boolean(updated.has_recovery_key));
      if (updated.generated_recovery_key) {
        setFreshRecoveryKey(updated.generated_recovery_key);
      }
      showToast('Đã tạo mã khôi phục dự phòng mới. Hãy lưu lại ngay.');
    } catch (e) {
      setSecurityError(e instanceof Error ? e.message : 'Chưa tạo được mã khôi phục.');
    } finally {
      setSavingSecurity(false);
    }
  }

  async function handleChangePassword() {
    setSecurityError('');
    if (Array.from(currentPassword).length < 6) {
      setSecurityError('Vui lòng nhập mật khẩu hiện tại (tối thiểu 6 ký tự).');
      return;
    }
    const rules = evaluatePasswordRules(newPassword, confirmNewPassword);
    if (!rules.lengthOk) {
      setSecurityError('Mật khẩu mới cần từ 6 đến 128 ký tự.');
      return;
    }
    if (!rules.matchesConfirm) {
      setSecurityError('Mật khẩu xác nhận chưa khớp.');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordFormOpen(false);
      showToast(res.message || 'Đã đổi mật khẩu thành công.');
    } catch (e) {
      setSecurityError(e instanceof Error ? e.message : 'Chưa thể đổi mật khẩu.');
    } finally {
      setChangingPassword(false);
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

  const validSavedRows = savedPlaces.filter(row => Boolean(row.place));
  const visibleSavedRows = savedExpanded
    ? validSavedRows
    : validSavedRows.slice(0, INITIAL_SAVED_PREVIEW);
  const hasMoreSaved = validSavedRows.length > INITIAL_SAVED_PREVIEW;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.bg }]}>
      <View style={[styles.header, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View
          style={[
            styles.headerInner,
            { maxWidth: contentMaxWidth },
            isDesktop && styles.headerInnerDesktop,
          ]}
        >
          <View style={styles.headerTitleGroup}>
            <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.ink }]}>
              Hồ Sơ
            </Text>
            <Text style={[styles.headerSubtitle, { color: theme.muted }]}>
              Tài khoản, địa điểm đã lưu và sở thích du lịch
            </Text>
          </View>

          <View style={styles.headerStatsRow}>
            <View
              style={[
                styles.headerStatPill,
                { backgroundColor: theme.paletteIce, borderColor: theme.border },
              ]}
            >
              <AppIcon name="heart" size={14} color={theme.paletteNavy} weight="fill" />
              <Text style={[styles.headerStatText, { color: theme.paletteNavy }]}>
                {validSavedRows.length} Đã Lưu
              </Text>
            </View>
            <View
              style={[
                styles.headerStatPill,
                { backgroundColor: theme.paletteIce, borderColor: theme.border },
              ]}
            >
              <AppIcon name="suitcase" size={14} color={theme.paletteSteel} weight="fill" />
              <Text style={[styles.headerStatText, { color: theme.ink }]}>
                {trips.length} Chuyến đi
              </Text>
            </View>
          </View>
        </View>
      </View>

      {!!toast && (
        <View style={[styles.toastBar, { backgroundColor: theme.successSoft, borderColor: theme.successBorder }]}>
          <AppIcon name="checkCircle" size={16} color={theme.success} weight="fill" />
          <Text style={[styles.toastText, { color: theme.success }]}>{toast}</Text>
        </View>
      )}

      <ScrollView
        style={styles.mainScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            maxWidth: contentMaxWidth,
            paddingBottom: floatingDockClearance,
            paddingHorizontal: isDesktop ? spacing.xl : spacing.md,
          },
        ]}
      >
        {/* Account Summary Card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.accountRow}>
            <View style={[styles.avatar, { backgroundColor: theme.paletteMist }]}>
              <AppIcon name="user" size={22} color={theme.paletteNavy} weight="fill" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.accountName, { color: theme.ink }]}>
                {formatAccountDisplayName(displayName, account)}
              </Text>
              <Text style={[styles.accountMeta, { color: theme.muted }]}>
                {isDemoAccount || isGuestOrDemoUsername(account)
                  ? 'Phiên Khách riêng tư trên trình duyệt này · Dữ liệu tách biệt hoàn toàn'
                  : homeCity
                    ? `Xuất phát thường xuyên từ ${homeCity}`
                    : 'Cập nhật sở thích để gợi ý hành trình chuẩn xác hơn'}
              </Text>
            </View>
          </View>
        </View>

        {/* Nhật ký & Thành tựu Card */}
        <SpringPressable
          variant="card"
          onPress={() => router.push('/passport' as never)}
          style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
        >
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <View style={[styles.sectionIconBox, { backgroundColor: theme.paletteMist }]}>
                <AppIcon name="medal" size={16} color={theme.paletteNavy} weight="fill" />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.ink }]}>
                  Nhật ký & Thành tựu
                </Text>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Lưu giữ con dấu, hành trình đã đi và thành tựu
                </Text>
              </View>
            </View>
            <View style={styles.inlineLinkBtn}>
              <Text style={[styles.inlineLinkText, { color: theme.primary }]}>Mở Nhật ký</Text>
              <AppIcon name="caretRight" size={12} color={theme.primary} weight="fill" />
            </View>
          </View>

          <View style={styles.passportStatsRow}>
            <View style={[styles.passportStatChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.passportStatNum, { color: theme.primary }]}>
                {passportSummary?.stats.completed_trips_count ?? 0}
              </Text>
              <Text style={[styles.passportStatLbl, { color: theme.muted }]}>Chuyến đã đi</Text>
            </View>
            <View style={[styles.passportStatChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.passportStatNum, { color: theme.ink }]}>
                {passportSummary?.stats.destinations_count ?? 0}
              </Text>
              <Text style={[styles.passportStatLbl, { color: theme.muted }]}>Con dấu</Text>
            </View>
            <View style={[styles.passportStatChip, { backgroundColor: theme.bg, borderColor: theme.border }]}>
              <Text style={[styles.passportStatNum, { color: theme.ink }]}>
                {passportSummary?.stats.unlocked_achievements_count ?? 0}/12
              </Text>
              <Text style={[styles.passportStatLbl, { color: theme.muted }]}>Huy hiệu</Text>
            </View>
          </View>

          {(passportSummary?.stamps?.length ?? 0) > 0 ? (
            <View style={styles.passportStampsPreview}>
              {passportSummary!.stamps.slice(0, 3).map(st => (
                <View key={st.destination_id} style={styles.passportMiniStamp}>
                  <PassportStampSvg
                    code={st.destination_code}
                    destinationName={st.destination_name}
                    dateText={st.last_completed_at}
                    tier={st.best_verification_tier}
                    shape={st.shape}
                    motif={st.motif}
                    accent={st.accent}
                    tripsCount={st.completed_trips_count}
                    size={76}
                  />
                </View>
              ))}
            </View>
          ) : (
            <Text style={[styles.passportEmptyHint, { color: theme.muted }]}>
              Hoàn thành chuyến đi đầu tiên để nhận con dấu và mở khóa thành tựu.
            </Text>
          )}
        </SpringPressable>

        {/* Đã Lưu Section (Integrated inside Hồ Sơ) */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <View style={[styles.sectionIconBox, { backgroundColor: theme.paletteMist }]}>
                <AppIcon name="heart" size={16} color={theme.paletteNavy} weight="fill" />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <View style={styles.sectionTitleLine}>
                  <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.ink }]}>
                    Đã Lưu
                  </Text>
                  <View style={[styles.countBadge, { backgroundColor: theme.paletteIce, borderColor: theme.border }]}>
                    <Text style={[styles.countBadgeText, { color: theme.paletteNavy }]}>
                      {validSavedRows.length}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Khách sạn, quán ăn và điểm tham quan bạn đã đánh dấu yêu thích
                </Text>
              </View>
            </View>

            {validSavedRows.length > 0 && (
              <Pressable
                onPress={() => router.push('/(tabs)/explore')}
                accessibilityRole="button"
                accessibilityLabel="Khám phá thêm địa điểm"
                style={({ pressed }) => [styles.inlineLinkBtn, pressed && { opacity: 0.72 }]}
              >
                <Text style={[styles.inlineLinkText, { color: theme.primary }]}>Khám phá thêm</Text>
                <AppIcon name="caretRight" size={12} color={theme.primary} weight="fill" />
              </Pressable>
            )}
          </View>

          {validSavedRows.length === 0 ? (
            <View
              style={[
                styles.savedEmptyBox,
                isDesktop && styles.savedEmptyBoxDesktop,
                { backgroundColor: theme.paletteIce, borderColor: theme.border },
              ]}
            >
              <View style={[styles.emptyIconBox, { backgroundColor: theme.paletteMist }]}>
                <AppIcon name="heart" size={20} color={theme.paletteSteel} weight="fill" />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                  Chưa có địa điểm yêu thích nào
                </Text>
                <Text style={[styles.emptySub, { color: theme.muted }]}>
                  Nhấn biểu tượng trái tim trên bất kỳ địa điểm nào để lưu vào mục Đã Lưu.
                </Text>
              </View>
              <ActionButton
                label="Khám phá địa điểm"
                icon="compass"
                onPress={() => router.push('/(tabs)/explore')}
              />
            </View>
          ) : (
            <>
              <View style={isDesktop ? styles.savedGridDesktop : styles.savedListMobile}>
                {visibleSavedRows.map(row =>
                  row.place ? (
                    <View key={row.place_id} style={isDesktop ? styles.savedGridCell : undefined}>
                      <PlaceCardV3
                        place={row.place}
                        horizontal
                        onPress={() => router.push(`/place/${encodeURIComponent(row.place_id)}`)}
                        onAddPress={() => setAddTarget(row.place)}
                      />
                    </View>
                  ) : null
                )}
              </View>

              {hasMoreSaved && (
                <Pressable
                  onPress={() => setSavedExpanded(v => !v)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.expandSavedBtn,
                    {
                      backgroundColor: theme.paletteIce,
                      borderColor: theme.borderStrong,
                      opacity: pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.expandSavedText, { color: theme.paletteNavy }]}>
                    {savedExpanded
                      ? 'Thu gọn danh sách Đã Lưu'
                      : `Xem tất cả ${validSavedRows.length} địa điểm đã lưu`}
                  </Text>
                  <AppIcon
                    name={savedExpanded ? 'caretUp' : 'caretDown'}
                    size={13}
                    color={theme.paletteNavy}
                    weight="fill"
                  />
                </Pressable>
              )}
            </>
          )}
        </View>

        {/* Preferences & Personal Profile Form */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.sectionTitleLeft}>
            <View style={[styles.sectionIconBox, { backgroundColor: theme.paletteMist }]}>
              <AppIcon name="sliders" size={16} color={theme.paletteNavy} weight="fill" />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.ink }]}>
                Thông tin & Sở thích du lịch
              </Text>
              <Text style={[styles.sectionSub, { color: theme.muted }]}>
                Cá nhân hóa gợi ý lịch trình, phương tiện và ngân sách mặc định
              </Text>
            </View>
          </View>

          <View style={isDesktop ? styles.twoColRow : styles.stackRow}>
            <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
              <Text style={[styles.label, { color: theme.ink }]}>Tên hiển thị</Text>
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Tên của bạn"
                placeholderTextColor={theme.muted}
                style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
              />
            </View>

            <View style={[styles.fieldGroup, isDesktop && { flex: 1 }]}>
              <Text style={[styles.label, { color: theme.ink }]}>Thành phố xuất phát mặc định</Text>
              <TextInput
                value={homeCity}
                onChangeText={setHomeCity}
                placeholder="VD: TP. Hồ Chí Minh, Hà Nội, Đà Nẵng..."
                placeholderTextColor={theme.muted}
                style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
              />
            </View>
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
            <Text style={[styles.label, { color: theme.ink }]}>Thể lực & Mức vận động</Text>
            <View style={styles.chipRow}>
              {FITNESS_LEVELS.map(f => {
                const active = fitnessLevel === f.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setFitnessLevel(f.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.primary : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.ink }]}>Nhịp sinh học trong ngày</Text>
            <View style={styles.chipRow}>
              {DAILY_RHYTHMS.map(r => {
                const active = dailyRhythm === r.id;
                return (
                  <Pressable
                    key={r.id}
                    onPress={() => setDailyRhythm(r.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.primary : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                      {r.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.ink }]}>Nhịp độ & Loại lưu trú ưa thích</Text>
            <View style={styles.chipRow}>
              {PACE_OPTIONS.map(p => {
                const active = preferredPace === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setPreferredPace(p)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.primary : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? '#FFFFFF' : theme.ink }]}>
                      {PACE_LABELS[p].label}
                    </Text>
                  </Pressable>
                );
              })}
              {STAY_STYLES.map(s => {
                const active = preferredStayStyle === s.id;
                return (
                  <Pressable
                    key={s.id}
                    onPress={() => setPreferredStayStyle(s.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.primarySoft : theme.bg,
                        borderColor: active ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? theme.primary : theme.ink }]}>
                      {s.label}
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
            <Text style={[styles.label, { color: theme.ink }]}>Ghi chú ăn uống, thể lực & lưu ý riêng</Text>
            <TextInput
              value={dietaryNotes}
              onChangeText={setDietaryNotes}
              placeholder="VD: Ăn chay, dị ứng hải sản, ít đi bộ, đi cùng người lớn tuổi, thích yên tĩnh..."
              placeholderTextColor={theme.muted}
              style={[styles.input, { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink }]}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: theme.ink }]}>Liên hệ khẩn cấp (tùy chọn)</Text>
            <View style={styles.twoColRow}>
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

          <View style={[styles.formActionsRow, isDesktop && styles.formActionsRowDesktop]}>
            <ActionButton
              label={saving ? 'Đang lưu...' : 'Lưu hồ sơ du lịch'}
              icon="checkCircle"
              loading={saving}
              style={isDesktop ? { minWidth: 210 } : { flex: 1 }}
              onPress={() => void handleSaveProfile()}
            />
          </View>
        </View>

        {/* Account Security & Password Recovery Card */}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <View style={[styles.sectionIconBox, { backgroundColor: theme.paletteMist }]}>
                <AppIcon name="shield" size={16} color={theme.paletteNavy} weight="fill" />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.ink }]}>
                  Bảo mật & Khôi phục mật khẩu
                </Text>
                <Text style={[styles.sectionSub, { color: theme.muted }]}>
                  Thiết lập email, mã dự phòng và đổi mật khẩu tài khoản
                </Text>
              </View>
            </View>
          </View>

          {isDemoAccount ? (
            <View
              style={[
                styles.securityNoticeBox,
                { backgroundColor: theme.paletteIce, borderColor: theme.border },
              ]}
            >
              <AppIcon name="info" size={16} color={theme.primary} weight="fill" />
              <Text style={[styles.securityNoticeText, { color: theme.inkSecondary }]}>
                Bạn đang dùng chế độ Khách dùng thử. Hãy tạo tài khoản cá nhân để thiết lập email
                khôi phục và bảo vệ dữ liệu chuyến đi lâu dài.
              </Text>
            </View>
          ) : (
            <>
              {/* Recovery Email */}
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: theme.ink }]}>Email khôi phục mật khẩu</Text>
                <View style={styles.securityInputRow}>
                  <TextInput
                    value={recoveryEmail}
                    onChangeText={val => {
                      setRecoveryEmail(val);
                      if (securityError) setSecurityError('');
                    }}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    placeholder="VD: ten_cua_ban@gmail.com"
                    placeholderTextColor={theme.muted}
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: theme.bg,
                        borderColor: theme.border,
                        color: theme.ink,
                      },
                    ]}
                  />
                  <Pressable
                    disabled={savingSecurity}
                    onPress={() => void handleSaveRecoveryEmail()}
                    accessibilityRole="button"
                    accessibilityLabel="Lưu email khôi phục"
                    style={({ pressed }) => [
                      styles.inlineSaveBtn,
                      {
                        backgroundColor: theme.primary,
                        opacity: savingSecurity ? 0.55 : pressed ? 0.86 : 1,
                      },
                    ]}
                  >
                    <Text style={styles.inlineSaveBtnText}>Lưu email</Text>
                  </Pressable>
                </View>
              </View>

              {/* Backup Recovery Key */}
              <View
                style={[
                  styles.backupKeyPanel,
                  { backgroundColor: theme.paletteIce, borderColor: theme.border },
                ]}
              >
                <View style={styles.backupKeyTop}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.label, { color: theme.ink }]}>
                      Mã khôi phục dự phòng (1 lần)
                    </Text>
                    <Text style={[styles.sectionSub, { color: theme.muted }]}>
                      Dùng để đặt lại mật khẩu ngay cả khi không truy cập được email.
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.keyStatusBadge,
                      {
                        backgroundColor: hasRecoveryKey ? theme.successSoft : theme.surface,
                        borderColor: hasRecoveryKey ? theme.successBorder : theme.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.keyStatusText,
                        { color: hasRecoveryKey ? theme.success : theme.muted },
                      ]}
                    >
                      {hasRecoveryKey ? 'Đã thiết lập' : 'Chưa tạo'}
                    </Text>
                  </View>
                </View>

                {!!freshRecoveryKey && (
                  <View
                    style={[
                      styles.freshKeyBox,
                      { backgroundColor: theme.surface, borderColor: theme.primary },
                    ]}
                  >
                    <Text style={[styles.freshKeyCode, { color: theme.ink }]} selectable>
                      {freshRecoveryKey}
                    </Text>
                    <Text style={[styles.freshKeyHint, { color: theme.primary }]}>
                      Hãy lưu mã này ở nơi an toàn — mã chỉ hiển thị một lần duy nhất.
                    </Text>
                  </View>
                )}

                <ActionButton
                  label={
                    hasRecoveryKey ? 'Tạo lại mã khôi phục dự phòng mới' : 'Tạo mã khôi phục dự phòng'
                  }
                  icon="lock"
                  variant="secondary"
                  disabled={savingSecurity}
                  onPress={() => void handleGenerateRecoveryKey()}
                />
              </View>

              {/* Change Password Accordion */}
              <View style={styles.fieldGroup}>
                <Pressable
                  onPress={() => {
                    setPasswordFormOpen(v => !v);
                    setSecurityError('');
                  }}
                  accessibilityRole="button"
                  style={[
                    styles.passwordToggleBtn,
                    { backgroundColor: theme.bg, borderColor: theme.border },
                  ]}
                >
                  <AppIcon name="lock" size={16} color={theme.primary} weight="fill" />
                  <Text style={[styles.passwordToggleText, { color: theme.ink }]}>
                    Đổi mật khẩu tài khoản
                  </Text>
                  <AppIcon
                    name={passwordFormOpen ? 'caretUp' : 'caretDown'}
                    size={14}
                    color={theme.muted}
                    weight="bold"
                  />
                </Pressable>

                {passwordFormOpen && (
                  <View style={styles.passwordForm}>
                    <TextInput
                      value={currentPassword}
                      onChangeText={setCurrentPassword}
                      secureTextEntry
                      placeholder="Mật khẩu hiện tại"
                      placeholderTextColor={theme.muted}
                      style={[
                        styles.input,
                        { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                      ]}
                    />
                    <TextInput
                      value={newPassword}
                      onChangeText={setNewPassword}
                      secureTextEntry
                      placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                      placeholderTextColor={theme.muted}
                      style={[
                        styles.input,
                        { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                      ]}
                    />
                    <TextInput
                      value={confirmNewPassword}
                      onChangeText={setConfirmNewPassword}
                      secureTextEntry
                      placeholder="Xác nhận mật khẩu mới"
                      placeholderTextColor={theme.muted}
                      onSubmitEditing={() => void handleChangePassword()}
                      style={[
                        styles.input,
                        { backgroundColor: theme.bg, borderColor: theme.border, color: theme.ink },
                      ]}
                    />
                    <ActionButton
                      label={changingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu mới'}
                      icon="checkCircle"
                      loading={changingPassword}
                      onPress={() => void handleChangePassword()}
                    />
                  </View>
                )}
              </View>

              {!!securityError && (
                <View
                  accessibilityRole="alert"
                  style={[
                    styles.securityErrBox,
                    { backgroundColor: theme.dangerSoft, borderColor: theme.dangerBorder },
                  ]}
                >
                  <AppIcon name="warning" size={16} color={theme.danger} weight="fill" />
                  <Text style={[styles.securityErrText, { color: theme.danger }]}>
                    {securityError}
                  </Text>
                </View>
              )}
            </>
          )}

          <ActionButton
            label="Đăng xuất tài khoản"
            icon="logout"
            variant="danger"
            style={isDesktop ? { alignSelf: 'flex-start', minWidth: 210 } : undefined}
            onPress={() => void handleLogout()}
          />
        </View>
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
  screen: { flex: 1, minHeight: 0, overflow: 'hidden' },
  mainScroll: { flex: 1, minHeight: 0 },
  header: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
    paddingBottom: 12,
  },
  headerInner: {
    gap: 10,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  headerInnerDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: {
    gap: 2,
  },
  headerTitle: {
    fontSize: surfaceMetrics.screenTitleSize,
    lineHeight: surfaceMetrics.screenTitleLineHeight,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: -0.35,
  },
  headerSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  headerStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerStatPill: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  headerStatText: {
    fontSize: 12,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  toastBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: surfaceMetrics.toastRadius,
    borderWidth: 1,
  },
  toastText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
  },
  content: {
    paddingVertical: spacing.md,
    gap: 18,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    padding: 16,
    borderRadius: surfaceMetrics.cardRadius,
    borderWidth: 1,
    gap: 16,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  accountName: {
    fontSize: 17.5,
    lineHeight: 25,
    fontFamily: fonts.sansBold,
  },
  accountMeta: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sectionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sectionTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontFamily: fonts.sansBold,
  },
  countBadge: {
    height: 22,
    minWidth: 24,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 11.5,
    fontFamily: fonts.monoBold,
    includeFontPadding: false,
  },
  sectionSub: {
    fontSize: 12.5,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  inlineLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 32,
    paddingHorizontal: 4,
    flexShrink: 0,
  },
  inlineLinkText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  savedEmptyBox: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
    alignItems: 'flex-start',
  },
  savedEmptyBoxDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  emptyIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: fonts.sansBold,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: fonts.sans,
    lineHeight: 21,
  },
  savedListMobile: {
    gap: 10,
  },
  savedGridDesktop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  savedGridCell: {
    width: '49%',
    flexGrow: 1,
    minWidth: 320,
  },
  expandSavedBtn: {
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  expandSavedText: {
    fontSize: 12.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  stackRow: {
    gap: 14,
  },
  fieldGroup: {
    gap: 8,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: fonts.sansBold,
  },
  input: {
    minHeight: surfaceMetrics.inputHeight,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: fonts.sans,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
    includeFontPadding: false,
  },
  formActionsRow: {
    gap: 10,
    marginTop: 4,
  },
  formActionsRowDesktop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  securityNoticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  securityNoticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: fonts.sans,
  },
  securityInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineSaveBtn: {
    height: surfaceMetrics.inputHeight,
    paddingHorizontal: 16,
    borderRadius: surfaceMetrics.controlRadius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  inlineSaveBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fonts.sansBold,
  },
  backupKeyPanel: {
    padding: 14,
    borderRadius: surfaceMetrics.tileRadius,
    borderWidth: 1,
    gap: 12,
  },
  backupKeyTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  keyStatusBadge: {
    height: 26,
    paddingHorizontal: 9,
    borderRadius: surfaceMetrics.chipRadius,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  keyStatusText: {
    fontSize: 11.5,
    fontFamily: fonts.sansBold,
    includeFontPadding: false,
  },
  freshKeyBox: {
    padding: 12,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1.5,
    gap: 4,
    alignItems: 'center',
  },
  freshKeyCode: {
    fontSize: 16,
    fontFamily: fonts.sansExtraBold,
    letterSpacing: 1.4,
  },
  freshKeyHint: {
    fontSize: 11.5,
    fontFamily: fonts.sansSemiBold,
    textAlign: 'center',
  },
  passwordToggleBtn: {
    height: surfaceMetrics.inputHeight,
    paddingHorizontal: 14,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  passwordToggleText: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: fonts.sansBold,
  },
  passwordForm: {
    gap: 10,
    marginTop: 4,
  },
  securityErrBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
  },
  securityErrText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.sansSemiBold,
  },
  passportStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  passportStatChip: {
    flex: 1,
    borderRadius: surfaceMetrics.controlRadius,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 2,
  },
  passportStatNum: {
    fontSize: 16,
    fontFamily: fonts.sansExtraBold,
  },
  passportStatLbl: {
    fontSize: 11,
    fontFamily: fonts.sansMedium,
  },
  passportStampsPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 2,
  },
  passportMiniStamp: {
    alignItems: 'center',
  },
  passportEmptyHint: {
    fontSize: 12,
    fontFamily: fonts.sans,
    lineHeight: 18,
  },
});
