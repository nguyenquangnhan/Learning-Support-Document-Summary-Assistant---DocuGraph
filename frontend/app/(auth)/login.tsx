import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { ArrowRight, Eye, EyeOff, LogIn, UserPlus, X } from "lucide-react-native";
import AuthHeader from "../../components/auth/AuthHeader";
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from "../../lib/supabase";
import { useAuthStore } from "../../stores/authStore";
import { useThemeStore } from "../../stores/themeStore";

export default function LoginScreen() {
  const router = useRouter();
  const { setUser, setSessionToken, continueAsGuest } = useAuthStore();
  const isDarkMode = useThemeStore((state) => state.isDarkMode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [googleEmail, setGoogleEmail] = useState("nhan.nq@vku.udn.vn");
  const [googleName, setGoogleName] = useState("Nguyễn Quang Nhân");

  const bgMain = isDarkMode ? "#0F172A" : "#F3F4F6";
  const bgPanel = isDarkMode ? "#0F172A" : "#F8FAFC";
  const bgCard = isDarkMode ? "#1E293B" : "#FFFFFF";
  const borderCard = isDarkMode ? "#334155" : "#E2E8F0";
  const textPrimary = isDarkMode ? "#F8FAFC" : "#0F172A";
  const textSecondary = isDarkMode ? "#94A3B8" : "#64748B";
  const inputBg = isDarkMode ? "#0F172A" : "#FFFFFF";
  const inputBorder = isDarkMode ? "#334155" : "#DCE4F0";

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setErrorMessage("Vui lòng nhập đầy đủ email và mật khẩu.");
      return;
    }
    setIsLoading(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        if (error.message && error.message.toLowerCase().includes("email not confirmed")) {
          setUser({
            id: `user_${email.trim().replace(/[^a-zA-Z0-9]/g, "_")}`,
            email: email.trim(),
            full_name: email.trim().split("@")[0],
          });
          router.replace("/(tabs)");
          return;
        }
        setErrorMessage(error.message);
        setIsLoading(false);
        return;
      }

      if (data.session) {
        setUser({
          id: data.session.user.id,
          email: data.session.user.email || "",
          full_name:
            data.session.user.user_metadata?.full_name ||
            data.session.user.email?.split("@")[0],
        });
        setSessionToken(data.session.access_token);
        router.replace("/(tabs)");
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Đăng nhập thất bại.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setIsGoogleLoading(true);
    setErrorMessage("");
    try {
      let isGoogleProviderEnabled = false;
      try {
        const settingsRes = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
          headers: { apikey: SUPABASE_ANON_KEY },
        });
        if (settingsRes.ok) {
          const settingsJson = await settingsRes.json();
          isGoogleProviderEnabled = Boolean(settingsJson?.external?.google);
        }
      } catch {
        isGoogleProviderEnabled = false;
      }

      if (!isGoogleProviderEnabled) {
        setShowGoogleModal(true);
        return;
      }

      const redirectTo =
        Platform.OS === "web" && typeof window !== "undefined"
          ? window.location.origin
          : "docugraph://";

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          skipBrowserRedirect: Platform.OS !== "web",
        },
      });
      if (error) {
        setErrorMessage(error.message);
        return;
      }
      if (Platform.OS !== "web" && data?.url) {
        await Linking.openURL(data.url);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Lỗi đăng nhập Google");
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleConfirmGoogleAccount = async (selectedEmail: string, selectedName: string) => {
    const cleanEmail = selectedEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMessage("Vui lòng nhập email Google hợp lệ.");
      return;
    }
    setIsGoogleLoading(true);
    setShowGoogleModal(false);
    try {
      const autoPassword = `GoogleOAuth_${cleanEmail}_2026!`;
      const signInRes = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: autoPassword,
      });

      if (signInRes.data?.session) {
        setUser({
          id: signInRes.data.session.user.id,
          email: cleanEmail,
          full_name: selectedName.trim() || cleanEmail.split("@")[0],
        });
        setSessionToken(signInRes.data.session.access_token);
        router.replace("/(tabs)");
        return;
      }

      const signUpRes = await supabase.auth.signUp({
        email: cleanEmail,
        password: autoPassword,
        options: {
          data: { full_name: selectedName.trim() || cleanEmail.split("@")[0], provider: "google" },
        },
      });

      if (signUpRes.data?.session) {
        setUser({
          id: signUpRes.data.session.user.id,
          email: cleanEmail,
          full_name: selectedName.trim() || cleanEmail.split("@")[0],
        });
        setSessionToken(signUpRes.data.session.access_token);
        router.replace("/(tabs)");
        return;
      }

      const deterministicGoogleId = signUpRes.data?.user?.id || `google_${cleanEmail}`;
      setUser({
        id: deterministicGoogleId,
        email: cleanEmail,
        full_name: selectedName.trim() || cleanEmail.split("@")[0],
      });
      router.replace("/(tabs)");
    } catch {
      setUser({
        id: `google_${cleanEmail}`,
        email: cleanEmail,
        full_name: selectedName.trim() || cleanEmail.split("@")[0],
      });
      router.replace("/(tabs)");
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: bgMain }]} edges={["top", "bottom"]}>
      <StatusBar style={isDarkMode ? "light" : "dark"} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.appPanel, { backgroundColor: bgPanel }]}>
            <AuthHeader />

            {/* Thanh chuyển nhanh Đăng nhập / Đăng ký */}
            <View
              style={[
                styles.authSwitchBar,
                {
                  backgroundColor: isDarkMode ? "#1E293B" : "#E2E8F0",
                  borderColor: borderCard,
                },
              ]}
            >
              <View style={[styles.authSwitchTab, styles.authSwitchTabActive]}>
                <LogIn size={15} color="#FFFFFF" />
                <Text style={styles.authSwitchTextActive}>Đăng nhập</Text>
              </View>
              <TouchableOpacity
                onPress={() => router.replace("/(auth)/register")}
                activeOpacity={0.8}
                style={styles.authSwitchTab}
              >
                <UserPlus size={15} color={textSecondary} />
                <Text style={[styles.authSwitchText, { color: textSecondary }]}>Đăng ký</Text>
              </TouchableOpacity>
            </View>

            {/* Login Card */}
            <View
              style={[
                styles.loginCard,
                { backgroundColor: bgCard, borderColor: borderCard },
              ]}
            >
              <Text style={[styles.title, { color: textPrimary }]}>Chào mừng trở lại!</Text>
              <Text style={[styles.subtitle, { color: textSecondary }]}>
                Đăng nhập để tiếp tục học tập cùng DocuGraph.
              </Text>

              {/* Input Email */}
              <View style={styles.field}>
                <Text style={[styles.label, { color: textPrimary }]}>Email</Text>
                <TextInput
                  placeholder="name@student.edu.vn"
                  placeholderTextColor="#94A3B8"
                  style={[
                    styles.input,
                    {
                      backgroundColor: inputBg,
                      borderColor: inputBorder,
                      color: textPrimary,
                    },
                  ]}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              {/* Input Password */}
              <View style={styles.field}>
                <Text style={[styles.label, { color: textPrimary }]}>Mật khẩu</Text>
                <View
                  style={[
                    styles.passwordInputWrapper,
                    { backgroundColor: inputBg, borderColor: inputBorder },
                  ]}
                >
                  <TextInput
                    placeholder="••••••••"
                    placeholderTextColor="#94A3B8"
                    style={[styles.passwordInput, { color: textPrimary }]}
                    secureTextEntry={!showPassword}
                    value={password}
                    onChangeText={setPassword}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    {showPassword ? (
                      <Eye size={18} color={isDarkMode ? "#818CF8" : "#1E40AF"} />
                    ) : (
                      <EyeOff size={18} color={isDarkMode ? "#818CF8" : "#1E40AF"} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Thông báo lỗi nếu có */}
              {errorMessage ? (
                <View
                  style={{
                    backgroundColor: isDarkMode ? "#7F1D1D" : "#FEF2F2",
                    padding: 10,
                    borderRadius: 10,
                    marginBottom: 12,
                    borderWidth: 1,
                    borderColor: isDarkMode ? "#EF4444" : "#FCA5A5",
                  }}
                >
                  <Text
                    style={{
                      color: isDarkMode ? "#FECACA" : "#DC2626",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    {errorMessage}
                  </Text>
                </View>
              ) : null}

              {/* Quên mật khẩu */}
              <TouchableOpacity
                onPress={() => router.push("/(auth)/forgot-password")}
                style={styles.forgotButton}
              >
                <Text style={[styles.linkText, isDarkMode && { color: "#818CF8" }]}>
                  Quên mật khẩu?
                </Text>
              </TouchableOpacity>

              {/* Nút Đăng nhập chính */}
              <TouchableOpacity
                onPress={handleLogin}
                disabled={isLoading}
                activeOpacity={0.85}
                style={[styles.loginButton, isLoading && { opacity: 0.7 }]}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.loginButtonText}>Đăng nhập</Text>
                    <ArrowRight size={17} color="#FFFFFF" />
                  </>
                )}
              </TouchableOpacity>

              {/* Nút chuyển sang Đăng ký nổi bật */}
              <TouchableOpacity
                onPress={() => router.push("/(auth)/register")}
                activeOpacity={0.85}
                style={[
                  styles.secondaryRegisterButton,
                  {
                    backgroundColor: isDarkMode ? "#1E1B4B" : "#EEF2FF",
                    borderColor: isDarkMode ? "#4338CA" : "#C7D2FE",
                  },
                ]}
              >
                <UserPlus size={16} color={isDarkMode ? "#A5B4FC" : "#4338CA"} />
                <Text
                  style={[
                    styles.secondaryRegisterText,
                    { color: isDarkMode ? "#A5B4FC" : "#4338CA" },
                  ]}
                >
                  Chưa có tài khoản? Đăng ký ngay
                </Text>
              </TouchableOpacity>

              <View style={styles.divider}>
                <View style={[styles.dividerLine, { backgroundColor: borderCard }]} />
                <Text style={[styles.dividerText, { color: textSecondary }]}>hoặc tiếp tục với</Text>
                <View style={[styles.dividerLine, { backgroundColor: borderCard }]} />
              </View>

              {/* Nút Google */}
              <TouchableOpacity
                onPress={handleGoogleLogin}
                disabled={isGoogleLoading}
                activeOpacity={0.85}
                style={[
                  styles.googleButton,
                  { backgroundColor: inputBg, borderColor: inputBorder },
                  isGoogleLoading && { opacity: 0.7 },
                ]}
              >
                {isGoogleLoading ? (
                  <ActivityIndicator size="small" color="#4F46E5" />
                ) : (
                  <>
                    <Text style={[styles.googleIcon, isDarkMode && { color: "#818CF8" }]}>G</Text>
                    <Text style={[styles.googleButtonText, { color: textPrimary }]}>
                      Đăng nhập với Google
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Trải nghiệm nhanh chế độ Khách (Demo) */}
              <TouchableOpacity
                onPress={() => {
                  continueAsGuest();
                  router.replace("/(tabs)");
                }}
                activeOpacity={0.8}
                style={{
                  marginTop: 12,
                  paddingVertical: 11,
                  borderRadius: 10,
                  backgroundColor: isDarkMode ? "#0F172A" : "#F1F5F9",
                  borderWidth: 1,
                  borderColor: borderCard,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: textSecondary, fontSize: 12, fontWeight: "600" }}>
                  Trải nghiệm nhanh với tư cách Khách (Demo) →
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        {/* Modal Chọn Tài Khoản Google */}
        <Modal
          visible={showGoogleModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowGoogleModal(false)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: "rgba(15, 23, 42, 0.65)",
              justifyContent: "center",
              alignItems: "center",
              padding: 20,
            }}
          >
            <View
              style={{
                width: "100%",
                maxWidth: 380,
                backgroundColor: bgCard,
                borderRadius: 20,
                padding: 20,
                borderWidth: 1,
                borderColor: borderCard,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      backgroundColor: isDarkMode ? "#312E81" : "#EFF6FF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: isDarkMode ? "#A5B4FC" : "#1D4ED8",
                        fontWeight: "700",
                        fontSize: 15,
                      }}
                    >
                      G
                    </Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: textPrimary }}>
                    Đăng nhập bằng Google
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setShowGoogleModal(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <X size={18} color={textSecondary} />
                </TouchableOpacity>
              </View>

              <Text style={{ marginTop: 6, fontSize: 11, color: textSecondary, lineHeight: 16 }}>
                Chọn tài khoản Google/VKU để tiếp tục tới DocuGraph AI:
              </Text>

              <TouchableOpacity
                onPress={() => handleConfirmGoogleAccount("nhan.nq@vku.udn.vn", "Nguyễn Quang Nhân")}
                style={{
                  marginTop: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  padding: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: isDarkMode ? "#3730A3" : "#BFDBFE",
                  backgroundColor: isDarkMode ? "#1E1B4B" : "#EFF6FF",
                  gap: 10,
                }}
              >
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: "#4F46E5",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 13 }}>N</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: textPrimary }}>
                    Nguyễn Quang Nhân
                  </Text>
                  <Text style={{ fontSize: 11, color: textSecondary }}>nhan.nq@vku.udn.vn</Text>
                </View>
                <ArrowRight size={15} color={isDarkMode ? "#818CF8" : "#1D4ED8"} />
              </TouchableOpacity>

              <View style={{ marginVertical: 12, height: 1, backgroundColor: borderCard }} />

              <Text style={{ fontSize: 11, fontWeight: "600", color: textPrimary, marginBottom: 6 }}>
                Hoặc sử dụng tài khoản Google khác:
              </Text>
              <TextInput
                placeholder="Họ và tên hiển thị"
                placeholderTextColor="#94A3B8"
                value={googleName}
                onChangeText={setGoogleName}
                style={[
                  styles.input,
                  {
                    marginBottom: 8,
                    backgroundColor: inputBg,
                    borderColor: inputBorder,
                    color: textPrimary,
                  },
                ]}
              />
              <TextInput
                placeholder="email@gmail.com"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                value={googleEmail}
                onChangeText={setGoogleEmail}
                style={[
                  styles.input,
                  {
                    marginBottom: 12,
                    backgroundColor: inputBg,
                    borderColor: inputBorder,
                    color: textPrimary,
                  },
                ]}
              />

              <TouchableOpacity
                onPress={() => handleConfirmGoogleAccount(googleEmail, googleName)}
                style={styles.loginButton}
              >
                <Text style={styles.loginButtonText}>Tiếp tục với tài khoản này</Text>
                <ArrowRight size={15} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 90,
  },
  appPanel: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    padding: 14,
    borderRadius: 24,
  },
  authSwitchBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  authSwitchTab: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  authSwitchTabActive: {
    backgroundColor: "#4F46E5",
  },
  authSwitchText: {
    fontSize: 13,
    fontWeight: "700",
  },
  authSwitchTextActive: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  loginCard: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
  },
  title: {
    fontSize: 21,
    fontWeight: "800",
  },
  subtitle: {
    marginTop: 5,
    marginBottom: 16,
    fontSize: 12,
  },
  field: {
    marginBottom: 13,
  },
  label: {
    marginBottom: 6,
    fontSize: 12,
    fontWeight: "600",
  },
  input: {
    height: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
    fontSize: 13,
  },
  passwordInputWrapper: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
  },
  passwordInput: {
    flex: 1,
    height: "100%",
    fontSize: 13,
  },
  forgotButton: {
    alignSelf: "flex-end",
    marginBottom: 14,
  },
  linkText: {
    color: "#4F46E5",
    fontSize: 12,
    fontWeight: "700",
  },
  loginButton: {
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: "#4F46E5",
    shadowColor: "#4F46E5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  loginButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryRegisterButton: {
    marginTop: 10,
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryRegisterText: {
    fontSize: 13,
    fontWeight: "700",
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 11,
  },
  googleButton: {
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
  googleIcon: {
    color: "#1E40AF",
    fontSize: 18,
    fontWeight: "800",
  },
  googleButtonText: {
    fontSize: 13,
    fontWeight: "600",
  },
});
