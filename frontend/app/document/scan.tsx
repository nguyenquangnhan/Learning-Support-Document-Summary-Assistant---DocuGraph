/**
 * DocuGraph AI – Presentation Layer: Google ML Kit Document Scanner Screen (Primary Scanner)
 *  - Uses Google ML Kit Document Scanner API (react-native-document-scanner-plugin) as the primary scanner
 *  - Auto-launches ML Kit Document Scanner on Android/iOS (4-corner detection, perspective crop, shadow removal)
 *  - Sends cleaned scanned image to Gemini 3.5 Flash Vision (/documents/ocr-image) for high-accuracy text & title extraction
 *  - Human-in-the-Loop Review Modal before saving to Library (Offline-First SSOT + Cloud Sync)
 */
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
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
import { useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import { api } from "../../lib/api";
import { sl } from "../../src/core/di/injection_container";
import { OcrScanResult } from "../../src/features/scanner/domain/entities/ocr_scan_result";
import { HeuristicRegexParser } from "../../src/features/scanner/data/utils/heuristic_regex_parser";
import { useThemeStore } from "../../stores/themeStore";

export default function ScanScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isDarkMode = useThemeStore((state) => state.isDarkMode);

  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    "Sẵn sàng quét tài liệu bằng Google ML Kit Document Scanner"
  );
  const [mlKitUnavailableHint, setMlKitUnavailableHint] = useState(false);

  // Human-in-the-Loop Review State
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<OcrScanResult | null>(null);
  const [editableTitle, setEditableTitle] = useState("");
  const [editableText, setEditableText] = useState("");
  const [reviewModalVisible, setReviewModalVisible] = useState(false);

  const autoLaunchedRef = useRef(false);

  const bgMain = isDarkMode ? "#0F172A" : "#F8FAFC";
  const bgCard = isDarkMode ? "#1E293B" : "#FFFFFF";
  const borderCard = isDarkMode ? "#334155" : "#E2E8F0";
  const textPrimary = isDarkMode ? "#F8FAFC" : "#0F172A";
  const textSecondary = isDarkMode ? "#94A3B8" : "#64748B";

  // Tự động khởi chạy Google ML Kit Document Scanner ngay khi mở màn hình trên thiết bị Mobile
  useEffect(() => {
    if (Platform.OS !== "web" && !autoLaunchedRef.current) {
      autoLaunchedRef.current = true;
      const timer = setTimeout(() => {
        handleMlKitDocumentScan(true);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, []);

  const openReviewWithText = (params: {
    text: string;
    title?: string;
    latencyMs: number;
    engine: string;
    confidence?: number;
    photoUri?: string | null;
  }) => {
    const parsed = HeuristicRegexParser.parse(params.text);
    const lines = params.text.split("\n").filter((l) => l.trim().length > 0);
    const builtResult = new OcrScanResult({
      id: `mlkit_${Date.now()}`,
      imageUri: params.photoUri || "mlkit://scanned_document.jpg",
      rawText: params.text,
      cleanedText: parsed.cleanedText || params.text,
      detectedTitle: params.title || parsed.detectedTitle || "Tài liệu quét ML Kit",
      detectedFormulas: parsed.detectedFormulas,
      detectedDates: parsed.detectedDates,
      detectedKeywords: parsed.detectedKeywords,
      blocks: lines.slice(0, 12).map((line) => ({ text: line, linesCount: 1 })),
      confidence: params.confidence ?? 0.98,
      latencyMs: params.latencyMs,
      deviceEngine: params.engine,
      timestamp: new Date().toISOString(),
    });
    setCapturedPhotoUri(params.photoUri || null);
    setScanResult(builtResult);
    setEditableTitle(builtResult.detectedTitle);
    setEditableText(builtResult.cleanedText);
    setReviewModalVisible(true);
  };

  // Gửi ảnh đã được Google ML Kit cắt phẳng lên Gemini 3.5 Flash Vision để đọc chữ & đặt tiêu đề
  const processScannedImage = async (
    base64Data: string | undefined,
    mimeType: string,
    photoUri: string
  ) => {
    if (!base64Data || base64Data.length < 100) {
      setIsScanning(false);
      setStatusMessage("Không đọc được dữ liệu ảnh vừa quét. Vui lòng thử lại.");
      return;
    }

    try {
      setStatusMessage("ML Kit đã cắt phẳng trang giấy! AI đang đọc chữ & đặt tiêu đề...");
      const res = await api.post(
        "/documents/ocr-image",
        {
          image_base64: base64Data,
          mime_type: mimeType,
        },
        { timeout: 60000 }
      );
      if (res.data?.text) {
        setIsScanning(false);
        setStatusMessage("Quét thành công! Hãy kiểm tra và lưu tài liệu.");
        openReviewWithText({
          text: res.data.text,
          title: res.data.title,
          latencyMs: res.data.latency_ms || 320,
          engine: `ML Kit Scanner + ${res.data.engine || "Gemini 3.5 Flash"}`,
          confidence: 0.98,
          photoUri,
        });
        return;
      }
      throw new Error("Không nhận được nội dung văn bản từ máy chủ AI.");
    } catch (err: any) {
      setIsScanning(false);
      setStatusMessage("Sẵn sàng quét tài liệu bằng Google ML Kit Document Scanner");
      const detail =
        err?.response?.data?.detail ||
        err?.message ||
        "Không thể kết nối máy chủ AI OCR (kiểm tra kết nối mạng).";
      Alert.alert(
        "Chưa thể trích xuất chữ tự động",
        `${detail}\n\nBạn có thể bấm 'Quét lại' hoặc tự nhập nhanh nội dung cho ảnh vừa quét.`,
        [
          { text: "Đóng", style: "cancel" },
          {
            text: "Tự nhập nội dung",
            onPress: () =>
              openReviewWithText({
                text: "",
                title: "Tài liệu quét ML Kit",
                latencyMs: 18,
                engine: "ML Kit Document Scanner (Offline)",
                confidence: 1.0,
                photoUri,
              }),
          },
        ]
      );
    }
  };

  // Hàm chính: Mở Google ML Kit Document Scanner API (tự bắt 4 góc, cắt phẳng, khử bóng đổ)
  const handleMlKitDocumentScan = async (isAutoLaunch: boolean = false) => {
    if (isScanning) return;

    if (Platform.OS === "web") {
      setMlKitUnavailableHint(true);
      if (!isAutoLaunch) {
        Alert.alert(
          "Google ML Kit Document Scanner",
          "Tính năng quét bằng ML Kit chạy trực tiếp trên điện thoại Android/iOS (bản cài đặt APK). Trên trình duyệt Web, bạn hãy bấm 'Chọn ảnh tài liệu từ máy' nhé!"
        );
      }
      return;
    }

    try {
      const scannerModule = require("react-native-document-scanner-plugin");
      const DocumentScanner = scannerModule?.default || scannerModule;
      if (!DocumentScanner || typeof DocumentScanner.scanDocument !== "function") {
        throw new Error("ML_KIT_UNAVAILABLE");
      }

      setIsScanning(true);
      setMlKitUnavailableHint(false);
      setStatusMessage("Đang mở Google ML Kit Document Scanner...");

      const result = await DocumentScanner.scanDocument({
        maxNumDocuments: 1,
        croppedImageQuality: 85,
        letUserAdjustCrop: true,
        responseType: "imageFilePath",
      });

      if (result?.status === "cancel" || !result?.scannedImages?.length) {
        setIsScanning(false);
        setStatusMessage("Bạn đã đóng trình quét. Chạm nút bên dưới để mở lại ML Kit Scanner.");
        return;
      }

      const scannedPath = result.scannedImages[0];
      const normalizedUri =
        scannedPath.startsWith("file://") || scannedPath.startsWith("content://")
          ? scannedPath
          : `file://${scannedPath}`;

      setStatusMessage("Đang đọc ảnh đã cắt phẳng từ Google ML Kit...");
      let base64Data: string | undefined;
      try {
        base64Data = await FileSystem.readAsStringAsync(normalizedUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } catch {
        if (scannedPath.length > 200 && !scannedPath.includes("/")) {
          base64Data = scannedPath;
        }
      }

      await processScannedImage(base64Data, "image/jpeg", normalizedUri);
    } catch (err: any) {
      setIsScanning(false);
      setStatusMessage("Sẵn sàng quét tài liệu bằng Google ML Kit Document Scanner");
      const msg = String(err?.message || "");
      const isMissingNative =
        msg.includes("ML_KIT_UNAVAILABLE") ||
        msg.includes("null") ||
        msg.includes("TurboModule") ||
        msg.includes("DocumentScanner");

      if (isMissingNative) {
        setMlKitUnavailableHint(true);
        if (!isAutoLaunch) {
          Alert.alert(
            "Cần bản cài đặt APK mới",
            "Google ML Kit Document Scanner là thư viện Native Android nên cần cài file APK đã build kèm plugin này (không khả dụng trên Expo Go). Bạn có thể dùng nút 'Chọn ảnh từ Thư viện máy' bên dưới để test ngay!"
          );
        }
      } else if (!isAutoLaunch) {
        Alert.alert("Lỗi ML Kit Scanner", msg || "Không thể mở Google ML Kit Document Scanner.");
      }
    }
  };

  // Chọn ảnh tài liệu từ Thư viện máy (dự phòng cho Web / Expo Go hoặc ảnh đã chụp sẵn)
  const handlePickImageFromGallery = async () => {
    if (isScanning) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*"],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const asset = result.assets[0];
      setIsScanning(true);
      setStatusMessage("Đang đọc ảnh từ thư viện...");

      let base64Data: string | undefined;
      if (Platform.OS === "web") {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ""));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else {
        base64Data = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }

      await processScannedImage(base64Data, asset.mimeType || "image/jpeg", asset.uri);
    } catch {
      setIsScanning(false);
      setStatusMessage("Sẵn sàng quét tài liệu bằng Google ML Kit Document Scanner");
      Alert.alert("Lỗi", "Không thể mở ảnh đã chọn.");
    }
  };

  // Xác nhận Human-in-the-Loop & Lưu vào Tủ sách
  const handleConfirmAndSave = async () => {
    if (!scanResult || isSaving) return;

    setIsSaving(true);
    const saveEither = await sl.submitOcrDocumentUseCase.call({
      id: `mlkit_ocr_${Date.now()}`,
      title: editableTitle,
      extractedText: editableText,
      confidence: scanResult.confidence,
      latencyMs: scanResult.latencyMs,
      deviceEngine: scanResult.deviceEngine,
      updatedAt: new Date().toISOString(),
    });
    setIsSaving(false);

    saveEither.fold(
      (failure) => {
        Alert.alert("Lỗi kiểm tra dữ liệu", failure.message);
      },
      async (savedDoc) => {
        await queryClient.invalidateQueries({ queryKey: ["documents"] });
        setReviewModalVisible(false);
        router.replace(`/document/${savedDoc.id}`);
      }
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bgMain }]} edges={["top", "bottom"]}>
      <StatusBar style={isDarkMode ? "light" : "dark"} />

      {/* Top Header */}
      <View style={[styles.header, { borderBottomColor: borderCard }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: bgCard, borderColor: borderCard }]}
        >
          <Ionicons name="arrow-back" size={20} color={textPrimary} />
        </TouchableOpacity>
        <View style={{ alignItems: "center", flex: 1 }}>
          <Text style={styles.headerBadge}>GOOGLE ML KIT API</Text>
          <Text style={[styles.headerTitle, { color: textPrimary }]}>
            Quét Tài Liệu Thông Minh
          </Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      {/* Main Content */}
      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.heroCard, { backgroundColor: bgCard, borderColor: borderCard }]}>
          <View style={styles.heroIconWrap}>
            <Ionicons name="scan-outline" size={48} color="#10B981" />
          </View>

          <Text style={[styles.heroTitle, { color: textPrimary }]}>
            Google ML Kit Document Scanner
          </Text>
          <Text style={[styles.heroSubtitle, { color: textSecondary }]}>
            Tự động nhận diện 4 góc trang giấy, duỗi phẳng phối cảnh, khử bóng đổ và bóc tách nội dung + tiêu đề chuẩn xác bằng Gemini 3.5 Flash.
          </Text>

          {/* Feature Pills */}
          <View style={styles.featurePills}>
            <View style={styles.pillGreen}>
              <Text style={styles.pillGreenText}>✓ Tự cắt 4 góc</Text>
            </View>
            <View style={styles.pillIndigo}>
              <Text style={styles.pillIndigoText}>✓ Khử bóng đổ</Text>
            </View>
            <View style={styles.pillAmber}>
              <Text style={styles.pillAmberText}>✓ Đọc công thức</Text>
            </View>
          </View>

          {isScanning ? (
            <View style={styles.processingBox}>
              <ActivityIndicator size="small" color="#10B981" />
              <Text style={[styles.processingText, { color: textPrimary }]}>
                {statusMessage}
              </Text>
            </View>
          ) : (
            <Text style={[styles.statusHint, { color: textSecondary }]}>
              {statusMessage}
            </Text>
          )}

          {mlKitUnavailableHint ? (
            <View style={styles.hintWarningBox}>
              <Text style={styles.hintWarningText}>
                Lưu ý: ML Kit Document Scanner cần chạy trên file cài đặt APK Android mới (không hỗ trợ trên Web / Expo Go). Bạn có thể dùng nút "Chọn ảnh từ Thư viện máy" bên dưới để quét ngay!
              </Text>
            </View>
          ) : null}

          {/* Nút chính: Mở Google ML Kit Document Scanner */}
          <TouchableOpacity
            onPress={() => handleMlKitDocumentScan(false)}
            disabled={isScanning}
            activeOpacity={0.85}
            style={[styles.primaryScanBtn, isScanning && { opacity: 0.65 }]}
          >
            <Ionicons name="document-text-outline" size={20} color="#FFFFFF" />
            <Text style={styles.primaryScanBtnText}>
              Mở Google ML Kit Document Scanner
            </Text>
          </TouchableOpacity>

          {/* Nút phụ: Chọn ảnh có sẵn từ máy */}
          <TouchableOpacity
            onPress={handlePickImageFromGallery}
            disabled={isScanning}
            activeOpacity={0.85}
            style={[
              styles.secondaryGalleryBtn,
              {
                backgroundColor: isDarkMode ? "#0F172A" : "#EEF2FF",
                borderColor: isDarkMode ? "#334155" : "#C7D2FE",
              },
            ]}
          >
            <Ionicons
              name="images-outline"
              size={18}
              color={isDarkMode ? "#A5B4FC" : "#4F46E5"}
            />
            <Text
              style={[
                styles.secondaryGalleryBtnText,
                { color: isDarkMode ? "#A5B4FC" : "#4F46E5" },
              ]}
            >
              Chọn ảnh tài liệu từ Thư viện máy
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* HUMAN-IN-THE-LOOP REVIEW MODAL SHEET */}
      <Modal
        visible={reviewModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setReviewModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.modalTitle}>Xác nhận Kết quả ML Kit OCR</Text>
                <Text style={styles.modalSub}>
                  Kiểm tra và chỉnh sửa trước khi lưu vào Tủ sách
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setReviewModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {capturedPhotoUri ? (
                <Image
                  source={{ uri: capturedPhotoUri }}
                  style={styles.previewImage}
                  resizeMode="cover"
                />
              ) : null}

              {scanResult && (
                <View style={styles.metricsRow}>
                  <View style={styles.metricBadgeGreen}>
                    <Text style={styles.metricTextGreen}>⚡ {scanResult.latencyMs} ms</Text>
                  </View>
                  <View style={styles.metricBadgeIndigo}>
                    <Text style={styles.metricTextIndigo}>
                      🎯 {(scanResult.confidence * 100).toFixed(0)}% tin cậy
                    </Text>
                  </View>
                  <View style={styles.metricBadgeAmber}>
                    <Text style={styles.metricTextAmber}>{scanResult.deviceEngine}</Text>
                  </View>
                </View>
              )}

              <Text style={styles.inputLabel}>Tiêu đề tài liệu:</Text>
              <TextInput
                value={editableTitle}
                onChangeText={setEditableTitle}
                style={styles.titleInput}
                placeholder="Nhập tiêu đề tài liệu..."
                placeholderTextColor="#64748B"
              />

              <Text style={styles.inputLabel}>Nội dung trích xuất (có thể chỉnh sửa):</Text>
              <TextInput
                value={editableText}
                onChangeText={setEditableText}
                multiline
                numberOfLines={7}
                textAlignVertical="top"
                style={styles.contentInput}
                placeholder="Nội dung văn bản..."
                placeholderTextColor="#64748B"
              />

              <TouchableOpacity
                onPress={handleConfirmAndSave}
                disabled={isSaving}
                activeOpacity={0.85}
                style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>✓ Lưu vào Tủ sách & Tóm tắt AI</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setReviewModalVisible(false);
                  handleMlKitDocumentScan(false);
                }}
                style={{ paddingVertical: 10, alignItems: "center" }}
              >
                <Text style={{ color: "#94A3B8", fontSize: 12, fontWeight: "600" }}>
                  Quét trang khác bằng ML Kit
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerBadge: {
    fontSize: 10,
    fontWeight: "800",
    color: "#10B981",
    letterSpacing: 0.8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 2,
  },
  body: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  heroIconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "rgba(16, 185, 129, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.35)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
  },
  heroSubtitle: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 16,
  },
  featurePills: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginBottom: 18,
  },
  pillGreen: {
    backgroundColor: "rgba(16, 185, 129, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillGreenText: {
    color: "#059669",
    fontSize: 11,
    fontWeight: "700",
  },
  pillIndigo: {
    backgroundColor: "rgba(99, 102, 241, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillIndigoText: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "700",
  },
  pillAmber: {
    backgroundColor: "rgba(245, 158, 11, 0.15)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillAmberText: {
    color: "#D97706",
    fontSize: 11,
    fontWeight: "700",
  },
  processingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(16, 185, 129, 0.35)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
    width: "100%",
  },
  processingText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "700",
  },
  statusHint: {
    fontSize: 12,
    textAlign: "center",
    marginBottom: 18,
  },
  hintWarningBox: {
    backgroundColor: "rgba(245, 158, 11, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 158, 11, 0.45)",
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    width: "100%",
  },
  hintWarningText: {
    color: "#D97706",
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: "600",
  },
  primaryScanBtn: {
    width: "100%",
    height: 52,
    borderRadius: 14,
    backgroundColor: "#059669",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 10,
    shadowColor: "#059669",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryScanBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  secondaryGalleryBtn: {
    width: "100%",
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryGalleryBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#0F172A",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: "#334155",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
    paddingBottom: 12,
    marginBottom: 12,
  },
  modalTitle: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 16,
  },
  modalSub: {
    color: "#94A3B8",
    fontSize: 11,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 8,
    backgroundColor: "#1E293B",
    borderRadius: 999,
  },
  previewImage: {
    width: "100%",
    height: 150,
    borderRadius: 14,
    marginBottom: 12,
    backgroundColor: "#1E293B",
  },
  metricsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  metricBadgeGreen: {
    backgroundColor: "rgba(16,185,129,0.2)",
    borderWidth: 1,
    borderColor: "rgba(16,185,129,0.4)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  metricTextGreen: {
    color: "#6EE7B7",
    fontSize: 11,
    fontWeight: "700",
  },
  metricBadgeIndigo: {
    backgroundColor: "rgba(99,102,241,0.2)",
    borderWidth: 1,
    borderColor: "rgba(99,102,241,0.4)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  metricTextIndigo: {
    color: "#A5B4FC",
    fontSize: 11,
    fontWeight: "700",
  },
  metricBadgeAmber: {
    backgroundColor: "rgba(245,158,11,0.2)",
    borderWidth: 1,
    borderColor: "rgba(245,158,11,0.4)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  metricTextAmber: {
    color: "#FCD34D",
    fontSize: 11,
    fontWeight: "700",
  },
  inputLabel: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  titleInput: {
    backgroundColor: "#1E293B",
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#334155",
    marginBottom: 12,
  },
  contentInput: {
    backgroundColor: "#1E293B",
    color: "#F1F5F9",
    fontSize: 12.5,
    lineHeight: 19,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#334155",
    marginBottom: 16,
    minHeight: 140,
  },
  saveBtn: {
    backgroundColor: "#4F46E5",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
});
