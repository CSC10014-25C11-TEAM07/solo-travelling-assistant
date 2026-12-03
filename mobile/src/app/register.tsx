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

import { login, register } from '@/features/plan/api';
import { usePlan } from '@/features/plan/state';
import { useAssistant } from '@/features/v2/context';
import { highland } from '@/theme/highland';

export default function Register() {
  const { setAccount } = usePlan();
  const { refreshAll } = useAssistant();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    const account = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(account)) {
      return setError('Tên đăng nhập cần 3–30 ký tự gồm chữ thường a–z, số hoặc dấu _.');
    }
    if (Array.from(password).length < 6 || Array.from(password).length > 128) {
      return setError('Mật khẩu cần từ 6 đến 128 ký tự.');
    }
    if (password !== confirm) {
      return setError('Mật khẩu xác nhận không khớp.');
    }
    setBusy(true);
    try {
      await register(account, password);
      await login(account, password);
      setAccount(account);
      await refreshAll();
      // New user goes straight into AI Co-Pilot Onboarding!
      router.replace('/(tabs)/assistant');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tạo tài khoản.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.card}>
            <Text style={s.eyebrow}>CHÀO MỪNG ĐẾN ĐÀ LẠT</Text>
            <Text style={s.heading}>Tạo tài khoản mới</Text>
            <Text style={s.sub}>
              Sau khi tạo tài khoản, Trợ lý AI sẽ hỏi nhanh vài câu để hiểu rõ tay lái và gu du lịch
              của riêng bạn.
            </Text>

            <View style={s.fieldWrap}>
              <Text style={s.label}>Tên đăng nhập</Text>
              <TextInput
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                placeholder="vd: nhat_dalat"
                placeholderTextColor={highland.muted}
                style={s.input}
              />
            </View>

            <View style={s.fieldWrap}>
              <Text style={s.label}>Mật khẩu (tối thiểu 6 ký tự)</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Nhập mật khẩu"
                placeholderTextColor={highland.muted}
                style={s.input}
              />
            </View>

            <View style={s.fieldWrap}>
              <Text style={s.label}>Xác nhận mật khẩu</Text>
              <TextInput
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Nhập lại mật khẩu"
                placeholderTextColor={highland.muted}
                style={s.input}
              />
            </View>

            {!!error && <Text style={s.error}>{error}</Text>}

            <Pressable
              disabled={busy}
              onPress={() => void submit()}
              style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={s.primaryBtnText}>
                {busy ? 'Đang khởi tạo…' : 'Tạo tài khoản & Gặp Trợ lý AI →'}
              </Text>
            </Pressable>

            <Pressable onPress={() => router.replace('/login')} style={s.linkBtn}>
              <Text style={s.linkText}>← Đã có tài khoản? Quay về đăng nhập</Text>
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
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  card: {
    backgroundColor: highland.surface,
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: highland.border,
    gap: 14,
  },
  eyebrow: { fontSize: 11, fontWeight: '800', color: highland.accent, letterSpacing: 0.6 },
  heading: { fontSize: 26, fontWeight: '900', color: highland.ink },
  sub: { fontSize: 14, color: highland.muted, lineHeight: 20 },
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
  error: { backgroundColor: highland.dangerSoft, color: highland.danger, padding: 12, borderRadius: 12, fontSize: 13, fontWeight: '600' },
  primaryBtn: { backgroundColor: highland.pine, paddingVertical: 15, borderRadius: 15, alignItems: 'center' },
  primaryBtnText: { color: '#FFF', fontSize: 15, fontWeight: '800' },
  linkBtn: { alignItems: 'center', paddingVertical: 6 },
  linkText: { color: highland.pine, fontSize: 14, fontWeight: '700' },
});
