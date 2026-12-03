import { useState } from 'react';
import { router } from 'expo-router';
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

import { login } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { demoLogin } from '@/services/v2-api';
import { highland } from '@/theme/highland';

export default function Login() {
  const { setAccount } = usePlan();
  const { refreshAll } = useAssistant();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function enterApp(accountName: string) {
    setAccount(accountName);
    const { profile } = await refreshAll();
    if (profile && !profile.onboarding_completed) {
      router.replace('/(tabs)/assistant');
    } else {
      router.replace('/(tabs)');
    }
  }

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập gồm 3–30 ký tự: a–z, số hoặc _.');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    setBusy(true);
    try {
      await login(username, password);
      await enterApp(account);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể đăng nhập.');
    } finally {
      setBusy(false);
    }
  }

  async function quickDemo() {
    setError('');
    setBusy(true);
    try {
      const res = await demoLogin();
      await enterApp(res.user.username);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa kết nối được máy chủ dùng thử.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.hero}>
            <Text style={s.badge}>🏍️ AI RIDING & TRAVEL CO-PILOT</Text>
            <Text style={s.brand}>Solo Travelling{'\n'}Đà Lạt</Text>
            <Text style={s.tagline}>
              Trợ lý AI cá nhân hóa theo tay lái · 87+ điểm Đà Lạt & QL20 · Tracking trực tiếp &
              điều chỉnh 1 chạm khi gặp mưa, mệt hay kẹt đèo.
            </Text>
          </View>

          <View style={s.card}>
            <Text style={s.heading}>Đăng nhập</Text>

            <View style={s.fieldWrap}>
              <Text style={s.label}>Tên đăng nhập</Text>
              <TextInput
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                placeholder="vd: minhnhat_rider"
                placeholderTextColor={highland.muted}
                style={s.input}
              />
            </View>

            <View style={s.fieldWrap}>
              <Text style={s.label}>Mật khẩu (tối thiểu 6 ký tự)</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!show}
                autoCapitalize="none"
                placeholder="Nhập mật khẩu"
                placeholderTextColor={highland.muted}
                style={s.input}
              />
              <Pressable onPress={() => setShow(v => !v)} style={s.showBtn}>
                <Text style={s.showText}>{show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}</Text>
              </Pressable>
            </View>

            {!!error && <Text style={s.error}>{error}</Text>}

            <Pressable
              disabled={busy}
              onPress={() => void submit()}
              style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={s.primaryBtnText}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</Text>
            </Pressable>

            <Pressable
              disabled={busy}
              onPress={() => void quickDemo()}
              style={({ pressed }) => [s.demoBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={s.demoBtnText}>⚡ Dùng thử nhanh 1 chạm (Demo Rider)</Text>
            </Pressable>

            <Pressable onPress={() => router.push('/register')} style={s.linkBtn}>
              <Text style={s.linkText}>Chưa có tài khoản? Tạo tài khoản mới →</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: highland.bg },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 18,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  hero: {
    backgroundColor: highland.pine,
    borderRadius: 26,
    padding: 24,
    gap: 10,
  },
  badge: {
    alignSelf: 'flex-start',
    color: '#FFE4D6',
    backgroundColor: 'rgba(224,109,59,0.28)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '800',
    overflow: 'hidden',
  },
  brand: { color: '#FFF', fontSize: 34, fontWeight: '900', lineHeight: 40, letterSpacing: -0.8 },
  tagline: { color: '#CFE8E0', fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: highland.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 14,
  },
  heading: { fontSize: 22, fontWeight: '800', color: highland.ink },
  fieldWrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '700', color: highland.ink },
  input: {
    backgroundColor: highland.bg,
    borderWidth: 1,
    borderColor: highland.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: highland.ink,
  },
  showBtn: { alignSelf: 'flex-end', paddingVertical: 4 },
  showText: { fontSize: 12, fontWeight: '700', color: highland.pine },
  error: {
    backgroundColor: highland.dangerSoft,
    color: highland.danger,
    padding: 12,
    borderRadius: 12,
    fontSize: 13,
    fontWeight: '600',
  },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 15, borderRadius: 15, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  demoBtn: {
    backgroundColor: highland.accentSoft,
    borderWidth: 1,
    borderColor: '#F6C8B2',
    paddingVertical: 14,
    borderRadius: 15,
    alignItems: 'center',
  },
  demoBtnText: { color: highland.accentDark, fontSize: 14, fontWeight: '800' },
  linkBtn: { alignItems: 'center', paddingVertical: 6 },
  linkText: { color: highland.pine, fontSize: 14, fontWeight: '700' },
});
