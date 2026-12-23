import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { ArrowRight, Eye, EyeOff, Info, LogIn, UserPlus } from "lucide-react-native";
import AuthHeader from "../../components/auth/AuthHeader";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../stores/authStore";
import { useThemeStore } from "../../stores/themeStore";

export default function RegisterScreen() {
  const router = useRouter();
  const { setUser, setSessionToken } = useAuthStore();
  const isDarkMode = useThemeStore((state) => state.isDarkMode);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const bgMain = isDarkMode ? "#0F172A" : "#F3F4F6";
  const bgPanel = isDarkMode ? "#0F172A" : "#F8FAFC";
  const bgCard = isDarkMode ? "#1E293B" : "#FFFFFF";
  const borderCard = isDarkMode ? "#334155" : "#E2E8F0";
  const textPrimary = isDarkMode ? "#F8FAFC" : "#0F172A";
  const textSecondary = isDarkMode ? "#94A3B8" : "#64748B";
  const inputBg = isDarkMode ? "#0F172A" : "#FFFFFF";
  const inputBorder = isDarkMode ? "#334155" : "#DCE4F0";

  const handleRegister = async () => {
    if (!fullName.trim() || !email.trim() || !password) {
      setErrorMessage("Vui lòng điền đầy đủ các trường thông tin.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (password.length < 6) {
      setErrorMessage("Mật khẩu phải có tối thiểu 6 ký tự.");
      return;
    }
    setIsLoading(true);
    setErrorMessage("");
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
          },
        },
      });

      if (error) {
        setErrorMessage(error.message);
        setIsLoading(false);
        return;
      }

      if (data.session) {
        setUser({
          id: data.session.user.id,
          email: data.session.user.email || "",
          full_name: fullName.trim(),
        });
        setSessionToken(data.session.access_token);
        router.replace("/(tabs)");
      } else {
        const loginRes = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (loginRes.data?.session) {
          setUser({
            id: loginRes.data.session.user.id,
            email: loginRes.data.session.user.email || "",
            full_name: fullName.trim(),
          });
          setSessionToken(loginRes.data.session.access_token);
          router.replace("/(tabs)");
          return;
        }

        const userId = data.user?.id || `user_${Date.now()}`;
        setUser({
          id: userId,
          email: email.trim(),
          full_name: fullName.trim(),
        });
        router.replace("/(tabs)");
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Đăng ký thất bại.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: bgMain }]} edges={["top", "bottom"]}>
      <StatusBar style={isDarkMode ? "light" : "dark"} />
      <KeyboardAvoidingView
        style={styles.keyboardView}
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
              <TouchableOpacity
                onPress={() => router.replace("/(auth)/login")}
                activeOpacity={0.8}
                style={styles.authSwitchTab}
              >
                <LogIn size={15} color={textSecondary} />
                <Text style={[styles.authSwitchText, { color: textSecondary }]}>Đăng nhập</Text>
              </TouchableOpacity>
              <View style={[styles.authSwitchTab, styles.authSwitchTabActive]}>
                <UserPlus size={15} color="#FFFFFF" />
                <Text style={styles.authSwitchTextActive}>Đăng ký</Text>
              </View>
            </View>

            <View
              style={[
                styles.registerCard,
                { backgroundColor: bgCard, borderColor: borderCard },
              ]}
            >
              <Text style={[styles.title, { color: textPrimary }]}>Tạo tài khoản của bạn</Text>
              <Text style={[styles.subtitle, { color: textSecondary }]}>
                Bắt đầu cùng DocuGraph. Chỉ mất một phút.
              </Text>

              <View style={styles.field}>
                <Text style={[styles.label, { color: textPrimary }]}>Họ và tên</Text>
                <TextInput
                  accessibilityLabel="Họ và tên"
                  placeholder="Nhập họ và tên của bạn"
                  placeholderTextColor="#94A3B8"
                  style={[
                    styles.input,
                    { backgroundColor: inputBg, borderColor: inputBorder, color: textPrimary },
                  ]}
                  autoCapitalize="words"
                  autoComplete="name"
                  value={fullName}
                  onChangeText={setFullName}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: textPrimary }]}>Email</Text>
                <TextInput
                  accessibilityLabel="Email"
                  placeholder="Nhập địa chỉ email của bạn"
                  placeholderTextColor="#94A3B8"
                  style={[
                    styles.input,
                    { backgroundColor: inputBg, borderColor: inputBorder, color: textPrimary },
                  ]}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              <View style={styles.field}>
                <Text style={[styles.label, { color: textPrimary }]}>Mật khẩu</Text>
                <View
                  style={[
                    styles.passwordInputWrapper,
                    { backgroundColor: inputBg, borderColor: inputBorder },
                  ]}
                >
                  <TextInput
                    accessibilityLabel="Mật khẩu"
                    placeholder="Tạo mật khẩu"
                    placeholderTextColor="#94A3B8"
                    style={[styles.passwordInput, { color: textPrimary }]}
                    secureTextEntry={!showPassword}
                    autoComplete="new-password"
                    value={password}
                    onChangeText={setPassword}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((visible) => !visible)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    {showPassword ? (
                      <Eye size={17} color={isDarkMode ? "#818CF8" : "#64748B"} />
                    ) : (
                      <EyeOff size={17} color={isDarkMode ? "#818CF8" : "#64748B"} />
                    )}
                  </TouchableOpacity>
                </View>
                <View style={styles.passwordHint}>
                  <Info size={12} color={textSecondary} />
                  <Text style={[styles.passwordHintText, { color: textSecondary }]}>
                    Tối thiểu 6 ký tự dễ nhớ để đăng nhập nhanh.
                  </Text>
                </View>
              </View>

              <View style={[styles.field, styles.confirmField]}>
                <Text style={[styles.label, { color: textPrimary }]}>Xác nhận mật khẩu</Text>
                <View
                  style={[
                    styles.passwordInputWrapper,
                    { backgroundColor: inputBg, borderColor: inputBorder },
                  ]}
                >
                  <TextInput
                    accessibilityLabel="Xác nhận mật khẩu"
                    placeholder="Nhập lại mật khẩu"
                    placeholderTextColor="#94A3B8"
                    style={[styles.passwordInput, { color: textPrimary }]}
                    secureTextEntry={!showConfirmPassword}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                  />
                  <TouchableOpacity
                    onPress={() => setShowConfirmPassword((visible) => !visible)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    {showConfirmPassword ? (
                      <Eye size={17} color={isDarkMode ? "#818CF8" : "#64748B"} />
                    ) : (
                      <EyeOff size={17} color={isDarkMode ? "#818CF8" : "#64748B"} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Thông báo lỗi */}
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

              {/* Thông báo thành công */}
              {successMessage ? (
                <View
                  style={{
                    backgroundColor: isDarkMode ? "#064E3B" : "#ECFDF5",
                    padding: 10,
                    borderRadius: 10,
                    marginBottom: 12,
                    borderWidth: 1,
                    borderColor: isDarkMode ? "#10B981" : "#6EE7B7",
                  }}
                >
                  <Text
                    style={{
                      color: isDarkMode ? "#A7F3D0" : "#047857",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    {successMessage}
                  </Text>
                </View>
              ) : null}

              {/* Nút Đăng ký chính */}
              <TouchableOpacity
                onPress={handleRegister}
                disabled={isLoading}
                activeOpacity={0.85}
                style={[styles.registerButton, isLoading && { opacity: 0.7 }]}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.registerButtonText}>Đăng ký tài khoản</Text>
                    <ArrowRight size={17} color="#FFFFFF" />
                  </>
                )}
              </TouchableOpacity>

              {/* Nút chuyển về Đăng nhập */}
              <TouchableOpacity
                onPress={() => router.replace("/(auth)/login")}
                activeOpacity={0.85}
                style={[
                  styles.secondaryLoginButton,
                  {
                    backgroundColor: isDarkMode ? "#1E1B4B" : "#EEF2FF",
                    borderColor: isDarkMode ? "#4338CA" : "#C7D2FE",
                  },
                ]}
              >
                <LogIn size={16} color={isDarkMode ? "#A5B4FC" : "#4338CA"} />
                <Text
                  style={[
                    styles.secondaryLoginText,
                    { color: isDarkMode ? "#A5B4FC" : "#4338CA" },
                  ]}
                >
                  Đã có tài khoản? Quay lại Đăng nhập
                </Text>
              </TouchableOpacity>

              <Text style={[styles.termsText, { color: textSecondary }]}>
                Bằng việc đăng ký, bạn đồng ý với{" "}
                <Text style={[styles.termsLink, isDarkMode && { color: "#818CF8" }]}>
                  Điều khoản sử dụng
                </Text>{" "}
                và{" "}
                <Text style={[styles.termsLink, isDarkMode && { color: "#818CF8" }]}>
                  Chính sách quyền riêng tư
                </Text>{" "}
                của DocuGraph.
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "flex-start",
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 100,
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
  registerCard: {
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
    marginBottom: 14,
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
  passwordHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
  },
  passwordHintText: {
    fontSize: 11,
  },
  confirmField: {
    marginBottom: 14,
  },
  registerButton: {
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    backgroundColor: "#4F46E5",
    marginTop: 6,
    shadowColor: "#4F46E5",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  registerButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  secondaryLoginButton: {
    marginTop: 10,
    height: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryLoginText: {
    fontSize: 13,
    fontWeight: "700",
  },
  termsText: {
    marginTop: 14,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
  },
  termsLink: {
    color: "#4F46E5",
    fontWeight: "600",
  },
});
