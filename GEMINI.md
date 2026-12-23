---
description: Quy tắc kiến trúc, đồng bộ dữ liệu, NativeWind/Expo và quy trình Git cho dự án DocuGraph AI
---

# DocuGraph AI – Project Engineering Rules

## 1. Bảo toàn Dữ liệu Tủ sách (Offline-First & Supabase Fallback)
- **Không bao giờ ghi đè xóa dữ liệu cục bộ bằng danh sách rỗng từ server**: Trong `DocumentLocalDataSourceImpl`, mọi thao tác `cacheDocuments`, `upsertCachedDocument`, `removeCachedDocument` bắt buộc phải nạp dữ liệu hiện có từ `AsyncStorage` theo `userId` trước khi merge; chỉ xóa tài liệu khi người dùng chủ động bấm Xóa.
- **Chờ khởi tạo Auth trước khi truy vấn Tủ sách**: Trong màn hình Tủ sách (`frontend/app/(tabs)/index.tsx`), chỉ chạy query tải danh sách tài liệu khi `!isAuthLoading` để tránh ghi/đọc nhầm kho `"guest"`.
- **Supabase JWT/RLS Fallback trên Backend**: Khi truy vấn hoặc ghi bảng `documents` trên Supabase Cloud (`backend/app/services/supabase_service.py`), nếu `user_jwt` trả về lỗi (`401`/`403`) hoặc mảng rỗng `[]`, bắt buộc fallback sang `SUPABASE_SECRET_KEY` với điều kiện lọc tường minh `user_id=eq.<user_id>` (đối với danh sách) hoặc `id=eq.<document_id>` (đối với tài liệu đã chia sẻ).

## 2. Logic Nhóm học tập & Chia sẻ Tài liệu Chung
- **Chỉ chia sẻ chủ động**: Tài liệu chỉ được thêm vào nhóm qua `POST /api/v1/groups/{code}/resources`. Endpoint `/sync` tuyệt đối không được tự động gộp `payload["resources"]` của thành viên vào nhóm.
- **Đảm bảo đủ nội dung tóm tắt cho mọi thành viên**:
  - Backend `POST /groups/{code}/resources` phải tự động nạp bổ sung `summary_tldr` và `summary_detailed` từ Supabase nếu client gửi thiếu.
  - Frontend không truyền văn bản tóm tắt dài qua URL query params của Expo Router; luôn dùng Zustand in-memory preview (`useSharedDocsStore.previewResourceById`) hoặc gọi `GET /documents/{id}` mà không trộn tài liệu của người khác vào Tủ sách cá nhân.
- **Chia sẻ độc lập theo từng nhóm & Giải tán nhóm đồng bộ**:
  - Chặn chia sẻ trùng trong cùng 1 nhóm (`409 Conflict`), nhưng vẫn cho phép chia sẻ cùng tài liệu sang nhóm khác.
  - Khi Trưởng nhóm xóa nhóm, Backend ghi nhận vào `DELETED_GROUPS` và trả `410 Gone` để máy của các thành viên tự động xóa nhóm và hủy toàn bộ nhãn `"Đã chia sẻ"` liên quan.

## 3. Giao diện React Native, NativeWind v4 & Expo SDK 52
- **Tránh lỗi mất màu nút NativeWind v4**: Không dùng function style `style={({ pressed }) => [...]}` trên `Pressable`; luôn dùng `TouchableOpacity` với `activeOpacity` hoặc `Pressable` với object/array style tĩnh.
- **Camera & ML Kit**: Không đặt children trực tiếp bên trong `<CameraView>` trên Expo SDK 52; ưu tiên Google ML Kit Document Scanner API làm trình quét chính (lazy-load an toàn cho Web/Expo Go).

## 4. Công cụ & Quy trình Git (Windows)
- Đường dẫn thư mục dự án có ký tự `&`: luôn chạy Expo/EAS/TypeScript CLI trực tiếp qua `node node_modules/...` (ví dụ `node node_modules/eas-cli/bin/run ...`), không dùng `npx` trực tiếp.
- Chỉ sử dụng `npm`, không sử dụng `pnpm`.
- Định dạng commit Git: `nhan [action] [subject]`.
