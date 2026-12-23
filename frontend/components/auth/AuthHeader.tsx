import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Moon, Sun } from "lucide-react-native";
import { SvgUri } from "react-native-svg";
import { Asset } from "expo-asset";
import { useThemeStore } from "../../stores/themeStore";

interface AuthHeaderProps {
  brandName?: string;
}

// Lấy đường dẫn URI chuẩn của file Logo.svg từ assets
const logoUri = Asset.fromModule(require("../../assets/Logo.svg")).uri;

export default function AuthHeader({ brandName = "DocuGraph" }: AuthHeaderProps) {
  const router = useRouter();
  const { isDarkMode, toggleDarkMode } = useThemeStore();

  return (
    <View style={styles.header}>
      <View style={styles.brand}>
        <SvgUri width={32} height={32} uri={logoUri} />
        <Text style={[styles.brandName, isDarkMode && { color: "#818CF8" }]}>
          {brandName}
        </Text>
      </View>

      <View style={styles.rightActions}>
        <TouchableOpacity
          onPress={toggleDarkMode}
          activeOpacity={0.8}
          style={[
            styles.themeToggle,
            {
              backgroundColor: isDarkMode ? "#1E293B" : "#EEF2FF",
              borderColor: isDarkMode ? "#334155" : "#C7D2FE",
            },
          ]}
        >
          {isDarkMode ? (
            <>
              <Sun size={15} color="#FBBF24" />
              <Text style={[styles.themeText, { color: "#FBBF24" }]}>Sáng</Text>
            </>
          ) : (
            <>
              <Moon size={15} color="#4F46E5" />
              <Text style={[styles.themeText, { color: "#4F46E5" }]}>Tối</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.push("/(auth)/forgot-password")}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.helpText, isDarkMode && { color: "#94A3B8" }]}>
            Trợ giúp
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  brandName: {
    color: "#1D3BB9",
    fontSize: 20,
    fontWeight: "800",
  },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  themeToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  themeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  helpText: {
    color: "#2547BD",
    fontSize: 12,
    fontWeight: "600",
  },
});
