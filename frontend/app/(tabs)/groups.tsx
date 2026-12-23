import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  ArrowLeft,
  Bell,
  CheckCircle,
  Copy,
  Download,
  Eye,
  FileText,
  GitFork,
  LogIn,
  MessageSquare,
  Plus,
  Share2,
  Swords,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../../lib/api";
import { sl } from "../../src/core/di/injection_container";
import { DocumentModel } from "../../src/features/documents/data/models/document_model";
import { useAuthStore } from "../../stores/authStore";
import { useThemeStore } from "../../stores/themeStore";
import { useSharedDocsStore } from "../../stores/sharedDocsStore";
import { battleApi } from "../../lib/battleApi";

interface GroupMember {
  id: string;
  name: string;
  email: string;
  role: "Trưởng nhóm" | "Thành viên";
  color: string;
}

interface SharedResource {
  id: string;
  title: string;
  fileType: string;
  numPages: number;
  uploadedBy: string;
  summaryTldr?: string;
  summaryDetailed?: string;
  createdAt: string;
}

interface GroupEvent {
  id: string;
  type: string;
  actor_id: string;
  actor_name: string;
  message: string;
  timestamp: number;
}

interface StudyGroup {
  id: string;
  name: string;
  code: string;
  isPrivate: boolean;
  members: GroupMember[];
  resources: SharedResource[];
  last_event?: GroupEvent | null;
}

const STORAGE_KEY_GROUPS = "@docugraph/study_groups_v1";
const AVATAR_COLORS = ["#4F46E5", "#10B981", "#F59E0B", "#EC4899", "#06B6D4", "#8B5CF6"];

function formatGroupTitle(name: string, code: string): string {
  const cleanName = (name || "").trim();
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode) return cleanName;
  if (cleanName.toUpperCase().includes(`(${cleanCode})`)) {
    return cleanName;
  }
  return `${cleanName} (${cleanCode})`;
}

export default function GroupScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const isDarkMode = useThemeStore((state) => state.isDarkMode);
  const {
    sharedGroupsByDocId,
    setPreviewResource,
    markDocumentSharedInGroup,
    isDocumentSharedInGroup,
    unlinkDocumentFromGroup,
    unlinkGroupFromAllDocuments,
  } = useSharedDocsStore();
  const currentUserId = user?.id || "guest_user";
  const currentUserName = user?.full_name?.trim() || user?.email?.split("@")[0] || "Bạn";
  const currentUserEmail = user?.email || "student@vku.udn.vn";

  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [offlineSavedIds, setOfflineSavedIds] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<string>("");
  const [liveJoinNotice, setLiveJoinNotice] = useState<string>("");
  const seenEventIdsRef = useRef<Record<string, boolean>>({});
  const knownMemberIdsRef = useRef<Record<string, Set<string>>>({});

  // Modals state
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [showJoinGroupModal, setShowJoinGroupModal] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [showShareDocModal, setShowShareDocModal] = useState(false);
  const [showMembersListModal, setShowMembersListModal] = useState(false);
  const [showDeleteGroupModal, setShowDeleteGroupModal] = useState(false);
  const [resourceToRemove, setResourceToRemove] = useState<SharedResource | null>(null);

  // Inputs state
  const [newGroupName, setNewGroupName] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [creatingBattle, setCreatingBattle] = useState(false);

  // Load user's personal uploaded documents so they can share 1-click into the group
  const { data: myDocuments = [], isLoading: isLoadingMyDocs } = useQuery({
    queryKey: ["documents", user?.id || "guest"],
    queryFn: async () => {
      const resEither = await sl.getDocumentsUseCase.call();
      return resEither.fold(
        () => [],
        (list) => list
      );
    },
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? "" : prev));
    }, 2800);
  };

  // Load persisted study groups for current user (starts empty for new accounts)
  useEffect(() => {
    const loadGroups = async () => {
      const storageKey = `${STORAGE_KEY_GROUPS}_${user?.id || "guest"}`;
      try {
        if (typeof window !== "undefined") {
          const raw = await AsyncStorage.getItem(storageKey);
          if (raw) {
            const parsed: StudyGroup[] = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              // Xóa bỏ dữ liệu mẫu cũ (grp_default_1 / m_host) nếu còn trong cache
              const cleaned = parsed
                .filter((g) => g.id !== "grp_default_1")
                .map((g) => ({
                  ...g,
                  members: (g.members || []).filter((m) => m.id !== "m_host"),
                }));
              setGroups(cleaned);
              setSelectedGroupId(cleaned[0]?.id || "");
              return;
            }
          }
        }
      } catch {
        // Ignore storage error
      }

      // Thử tải các nhóm thật mà tài khoản này đã tham gia trên server (nếu có)
      if (user?.id) {
        try {
          const res = await api.get("/groups", { params: { user_id: user.id } });
          if (Array.isArray(res.data) && res.data.length > 0) {
            setGroups(res.data);
            setSelectedGroupId(res.data[0].id);
            return;
          }
        } catch {
          // Offline / chưa có nhóm trên server
        }
      }

      // Tài khoản mới hoàn toàn bắt đầu với danh sách nhóm trống
      setGroups([]);
      setSelectedGroupId("");
    };
    loadGroups();
  }, [user?.id]);

  const persistGroups = async (updated: StudyGroup[]) => {
    setGroups(updated);
    const storageKey = `${STORAGE_KEY_GROUPS}_${user?.id || "guest"}`;
    try {
      if (typeof window !== "undefined") {
        await AsyncStorage.setItem(storageKey, JSON.stringify(updated));
      }
    } catch {
      // Ignore storage error
    }
  };

  const activeGroup = groups.find((g) => g.id === selectedGroupId) || groups[0];

  const isCurrentUserHost = React.useMemo(() => {
    if (!activeGroup) return false;
    const me = activeGroup.members.find((m) => m.id === currentUserId);
    return me?.role === "Trưởng nhóm";
  }, [activeGroup, currentUserId]);

  // Chỉ hiển thị các tài liệu THỰC SỰ đã được chia sẻ vào nhóm (không tự động lấy tài liệu cá nhân chưa chia sẻ)
  const groupResources: SharedResource[] = React.useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.resources || [];
  }, [activeGroup]);

  // Đồng bộ nhóm hiện tại lên server và Polling mỗi 2.5 giây để nhận thành viên mới + thông báo
  useEffect(() => {
    if (!activeGroup?.code) return;
    let isMounted = true;
    const code = activeGroup.code.trim().toUpperCase();

    // Khởi tạo danh sách thành viên đã biết cho nhóm này
    if (!knownMemberIdsRef.current[code]) {
      knownMemberIdsRef.current[code] = new Set(activeGroup.members.map((m) => m.id));
    }

    const syncAndPollGroup = async () => {
      try {
        // Chỉ gửi metadata nhóm & thành viên (KHÔNG tự động đẩy tài liệu cá nhân lên server)
        // Tài liệu CHỈ được đưa vào nhóm khi người dùng chủ động bấm nút Chia sẻ (POST /groups/{code}/resources)
        let remoteGroup: StudyGroup | null = null;
        try {
          const getRes = await api.get(`/groups/${code}`);
          remoteGroup = getRes.data;
        } catch (err: any) {
          const status = err?.response?.status;
          // Nếu nhóm đã bị Trưởng nhóm giải tán (410 Gone) HOẶC Thành viên thấy nhóm không còn tồn tại (404)
          // -> tự động xóa nhóm khỏi máy thành viên và hủy liên kết tài liệu đã chia sẻ!
          if (status === 410 || (status === 404 && !isCurrentUserHost)) {
            if (!isMounted) return;
            const deletedGroupId = activeGroup.id;
            const deletedGroupName = activeGroup.name;
            await unlinkGroupFromAllDocuments(deletedGroupId, code);
            setGroups((prev) => {
              const remaining = prev.filter(
                (g) => g.id !== deletedGroupId && g.code.toUpperCase() !== code
              );
              const storageKey = `${STORAGE_KEY_GROUPS}_${user?.id || "guest"}`;
              AsyncStorage.setItem(storageKey, JSON.stringify(remaining)).catch(() => { });
              setSelectedGroupId(remaining[0]?.id || "");
              return remaining;
            });
            showToast(`⚠️ Nhóm "${deletedGroupName}" (${code}) đã bị Trưởng nhóm giải tán!`);
            return;
          }

          // Chỉ Trưởng nhóm mới được tự đồng bộ lại nhóm nếu Render vừa restart (404 nhưng chưa bị xóa)
          if (status === 404 && isCurrentUserHost) {
            const syncRes = await api.post(`/groups/${code}/sync`, {
              id: activeGroup.id,
              name: activeGroup.name,
              code: activeGroup.code,
              isPrivate: activeGroup.isPrivate,
              members: activeGroup.members,
              resources: [],
            });
            remoteGroup = syncRes.data;
          } else {
            throw err;
          }
        }
        if (!isMounted || !remoteGroup || !Array.isArray(remoteGroup.members)) return;

        // Nếu tài khoản hiện tại vừa bị Trưởng nhóm xóa khỏi danh sách thành viên -> tự rời nhóm luôn
        const stillInGroup = remoteGroup.members.some((m) => m.id === currentUserId);
        if (!stillInGroup && !isCurrentUserHost) {
          const removedGroupId = activeGroup.id;
          const removedGroupName = activeGroup.name;
          await unlinkGroupFromAllDocuments(removedGroupId, code);
          setGroups((prev) => {
            const remaining = prev.filter(
              (g) => g.id !== removedGroupId && g.code.toUpperCase() !== code
            );
            const storageKey = `${STORAGE_KEY_GROUPS}_${user?.id || "guest"}`;
            AsyncStorage.setItem(storageKey, JSON.stringify(remaining)).catch(() => { });
            setSelectedGroupId(remaining[0]?.id || "");
            return remaining;
          });
          showToast(`Bạn không còn là thành viên của nhóm "${removedGroupName}".`);
          return;
        }

        // Kiểm tra xem có thành viên mới nào vừa tham gia không
        const knownSet = knownMemberIdsRef.current[code] || new Set<string>();
        const newJoiners = remoteGroup.members.filter(
          (m) => m.id && !knownSet.has(m.id) && m.id !== currentUserId
        );

        for (const m of remoteGroup.members) {
          if (m.id) knownSet.add(m.id);
        }
        knownMemberIdsRef.current[code] = knownSet;

        if (newJoiners.length > 0) {
          const names = newJoiners.map((j) => j.name).join(", ");
          const msg = `🎉 ${names} vừa tham gia vào nhóm "${remoteGroup.name}"!`;
          setLiveJoinNotice(msg);
          showToast(msg);
          setTimeout(() => {
            setLiveJoinNotice((prev) => (prev === msg ? "" : prev));
          }, 6000);
        } else if (
          remoteGroup.last_event &&
          remoteGroup.last_event.id &&
          !seenEventIdsRef.current[remoteGroup.last_event.id]
        ) {
          seenEventIdsRef.current[remoteGroup.last_event.id] = true;
          if (
            remoteGroup.last_event.actor_id !== currentUserId &&
            remoteGroup.last_event.type !== "created"
          ) {
            setLiveJoinNotice(remoteGroup.last_event.message);
            showToast(remoteGroup.last_event.message);
            setTimeout(() => {
              setLiveJoinNotice((prev) =>
                prev === remoteGroup.last_event?.message ? "" : prev
              );
            }, 6000);
          }
        }

        // Cập nhật tên nhóm, danh sách thành viên & tài nguyên nếu có thay đổi từ server
        // Quan trọng: So sánh cả độ dài summaryTldr & summaryDetailed để tự cập nhật nếu cache cũ bị thiếu bản tóm tắt!
        const currentMemKey = activeGroup.members.map((m) => `${m.id}:${m.name}:${m.role}`).join("|");
        const remoteMemKey = remoteGroup.members.map((m) => `${m.id}:${m.name}:${m.role}`).join("|");
        const currentResKey = activeGroup.resources
          .map(
            (r) =>
              `${r.id}:${(r.summaryTldr || "").length}:${(r.summaryDetailed || "").length}`
          )
          .join("|");
        const remoteResKey = (remoteGroup.resources || [])
          .map(
            (r) =>
              `${r.id}:${(r.summaryTldr || "").length}:${(r.summaryDetailed || "").length}`
          )
          .join("|");

        if (
          currentMemKey !== remoteMemKey ||
          currentResKey !== remoteResKey ||
          (remoteGroup.name && remoteGroup.name !== activeGroup.name)
        ) {
          setGroups((prev) => {
            const updated = prev.map((g) =>
              g.code.toUpperCase() === code
                ? {
                  ...g,
                  name: remoteGroup.name || g.name,
                  members: remoteGroup.members,
                  resources: remoteGroup.resources || g.resources,
                }
                : g
            );
            const storageKey = `${STORAGE_KEY_GROUPS}_${user?.id || "guest"}`;
            AsyncStorage.setItem(storageKey, JSON.stringify(updated)).catch(() => { });
            return updated;
          });
        }
      } catch {
        // Ignore network/offline polling error
      }
    };

    syncAndPollGroup();
    const timer = setInterval(syncAndPollGroup, 2500);
    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [activeGroup, currentUserId, isCurrentUserHost]);

  // Tạo phòng Đấu trí Trắc nghiệm cho nhóm
  const handleCreateGroupBattle = async () => {
    const firstDoc = groupResources[0];
    if (!firstDoc) {
      showToast("Nhóm chưa có tài liệu nào để thi đấu. Hãy tải tài liệu lên trước!");
      return;
    }
    setCreatingBattle(true);
    try {
      const room = await battleApi.createRoom({
        hostId: user?.id || `usr_${Date.now().toString(36)}`,
        hostName: currentUserName || "Chủ phòng",
        documentId: firstDoc.id,
        documentTitle: firstDoc.title,
        documentContent: [firstDoc.summaryTldr, firstDoc.summaryDetailed]
          .filter(Boolean)
          .join("\n\n") || undefined,
        numQuestions: 5,
      });
      showToast(`Đã tạo phòng đấu trí: ${room.room_code}`);
      router.push({ pathname: `/battle/${room.room_code}` as any });
    } catch (err: any) {
      showToast(err.message || "Không thể tạo phòng đấu trí");
    } finally {
      setCreatingBattle(false);
    }
  };

  // 1. Copy Group Code
  const handleCopyGroupCode = async () => {
    if (!activeGroup) return;
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(activeGroup.code);
      }
    } catch {
      // Fallback
    }
    showToast(`Đã sao chép mã nhóm: ${activeGroup.code}`);
  };

  // 2. Create New Study Group
  const handleCreateGroup = async () => {
    const cleanName = newGroupName.trim();
    if (!cleanName) {
      showToast("Vui lòng nhập tên nhóm học tập!");
      return;
    }
    const randomCode =
      "VKU" +
      Math.random()
        .toString(36)
        .substring(2, 5)
        .toUpperCase();

    let newGroup: StudyGroup = {
      id: `grp_${Date.now()}`,
      name: cleanName,
      code: randomCode,
      isPrivate: true,
      members: [
        {
          id: currentUserId,
          name: currentUserName,
          email: currentUserEmail,
          role: "Trưởng nhóm",
          color: "#4F46E5",
        },
      ],
      resources: [],
    };

    try {
      const res = await api.post("/groups", {
        name: cleanName,
        code: randomCode,
        host_id: currentUserId,
        host_name: currentUserName,
        host_email: currentUserEmail,
        is_private: true,
      });
      if (res.data && res.data.code) {
        newGroup = res.data;
      }
    } catch {
      // Fallback offline creation
    }

    knownMemberIdsRef.current[newGroup.code] = new Set(newGroup.members.map((m) => m.id));
    const nextGroups = [newGroup, ...groups];
    await persistGroups(nextGroups);
    setSelectedGroupId(newGroup.id);
    setNewGroupName("");
    setShowCreateGroupModal(false);
    showToast(`Đã tạo nhóm "${cleanName}" (Mã: ${newGroup.code})`);
  };

  // 3. Join Group by PIN Code
  const handleJoinGroup = async () => {
    const code = joinCodeInput.trim().toUpperCase();
    if (!code || code.length < 4) {
      showToast("Vui lòng nhập mã nhóm hợp lệ (VD: VKU23S)");
      return;
    }
    const existing = groups.find((g) => g.code.toUpperCase() === code);
    if (existing) {
      setSelectedGroupId(existing.id);
      setJoinCodeInput("");
      setShowJoinGroupModal(false);
      showToast(`Đã chuyển tới nhóm ${existing.name}`);
      return;
    }

    let joinedGroup: StudyGroup | null = null;
    try {
      const res = await api.post("/groups/join", {
        code,
        user_id: currentUserId,
        user_name: currentUserName,
        user_email: currentUserEmail,
      });
      if (res.data && res.data.code) {
        joinedGroup = res.data;
      }
    } catch {
      // Fallback if offline
    }

    if (!joinedGroup) {
      joinedGroup = {
        id: `grp_join_${Date.now()}`,
        name: `Nhóm Học Tập (${code})`,
        code,
        isPrivate: true,
        members: [
          {
            id: currentUserId,
            name: currentUserName,
            email: currentUserEmail,
            role: "Thành viên",
            color: "#4F46E5",
          },
        ],
        resources: [],
      };
    }

    knownMemberIdsRef.current[code] = new Set(joinedGroup.members.map((m) => m.id));
    const nextGroups = [joinedGroup, ...groups];
    await persistGroups(nextGroups);
    setSelectedGroupId(joinedGroup.id);
    setJoinCodeInput("");
    setShowJoinGroupModal(false);
    showToast(`🎉 Đã tham gia nhóm "${joinedGroup.name}" (Mã: ${code}) thành công!`);
  };

  // 4. Add Friend / Member to Active Group
  const handleAddMember = async () => {
    if (!activeGroup) return;
    const name = newMemberName.trim();
    const email = newMemberEmail.trim() || `${name.toLowerCase().replace(/\s+/g, "")}@vku.udn.vn`;
    if (!name) {
      showToast("Vui lòng nhập tên bạn học cần thêm!");
      return;
    }

    try {
      const res = await api.post(`/groups/${activeGroup.code}/members`, { name, email });
      if (res.data && Array.isArray(res.data.members)) {
        const updatedGroups = groups.map((g) =>
          g.id === activeGroup.id ? { ...g, members: res.data.members } : g
        );
        await persistGroups(updatedGroups);
        setNewMemberName("");
        setNewMemberEmail("");
        setShowAddMemberModal(false);
        showToast(`Đã thêm ${name} vào nhóm!`);
        return;
      }
    } catch {
      // Fallback local add
    }

    const newMember: GroupMember = {
      id: `mem_${Date.now()}`,
      name,
      email,
      role: "Thành viên",
      color: AVATAR_COLORS[activeGroup.members.length % AVATAR_COLORS.length],
    };
    const updatedGroups = groups.map((g) =>
      g.id === activeGroup.id ? { ...g, members: [...g.members, newMember] } : g
    );
    await persistGroups(updatedGroups);
    setNewMemberName("");
    setNewMemberEmail("");
    setShowAddMemberModal(false);
    showToast(`Đã thêm ${name} vào nhóm!`);
  };

  // 5. Remove Member from Active Group
  const handleRemoveMember = async (memberId: string) => {
    if (!activeGroup) return;
    try {
      await api.delete(`/groups/${activeGroup.code}/members/${memberId}`);
    } catch { }
    const updatedGroups = groups.map((g) =>
      g.id === activeGroup.id
        ? { ...g, members: g.members.filter((m) => m.id !== memberId) }
        : g
    );
    await persistGroups(updatedGroups);
    showToast("Đã xóa thành viên khỏi nhóm.");
  };

  // 5b. Delete (Trưởng nhóm giải tán cho mọi người) hoặc Leave (Thành viên tự rời nhóm)
  const handleDeleteActiveGroup = async () => {
    if (!activeGroup) return;
    const deletedId = activeGroup.id;
    const deletedCode = activeGroup.code;
    const deletedName = activeGroup.name;
    try {
      if (isCurrentUserHost) {
        await api.delete(`/groups/${deletedCode}`);
      } else {
        await api.delete(`/groups/${deletedCode}/members/${currentUserId}`);
      }
    } catch { }
    await unlinkGroupFromAllDocuments(deletedId, deletedCode);
    const remaining = groups.filter((g) => g.id !== deletedId);
    await persistGroups(remaining);
    setSelectedGroupId(remaining[0]?.id || "");
    setShowDeleteGroupModal(false);
    showToast(
      isCurrentUserHost
        ? `Đã giải tán nhóm "${deletedName}" cho toàn bộ thành viên!`
        : `Bạn đã rời khỏi nhóm "${deletedName}".`
    );
  };

  // 6. Save Shared Document for Offline Learning (SSOT Local Cache)
  const handleSaveOffline = async (res: SharedResource) => {
    try {
      const model = new DocumentModel({
        id: res.id,
        title: res.title,
        fileType: res.fileType,
        fileSize: 1024 * 120,
        numPages: res.numPages,
        status: "ready",
        summaryTldr:
          res.summaryTldr ||
          `Tóm tắt tài liệu nhóm "${res.title}" (Chia sẻ bởi ${res.uploadedBy}).`,
        summaryDetailed:
          res.summaryDetailed ||
          `### Tài nguyên học tập chung của nhóm ${activeGroup?.name}\n• Tài liệu: ${res.title}\n• Người đăng: ${res.uploadedBy}\n• Đã lưu ngoại tuyến (Zero-Token Shared Cache).`,
        createdAt: res.createdAt,
        updatedAt: new Date().toISOString(),
        isOfflinePending: false,
      });
      await sl.documentLocalDataSource.upsertCachedDocument(model);
      setOfflineSavedIds((prev) => ({ ...prev, [res.id]: true }));
      showToast(`Đã lưu "${res.title}" về bộ nhớ Offline!`);
    } catch {
      showToast("Không thể lưu ngoại tuyến lúc này.");
    }
  };

  // 7. Share Existing Personal Document into Group (khóa trùng trong CÙNG nhóm, vẫn cho chia sẻ sang nhóm khác)
  const handleSharePersonalDocToGroup = async (doc: any) => {
    if (!activeGroup) return;

    const alreadyInThisGroup =
      isDocumentSharedInGroup(doc.id, activeGroup.id, activeGroup.code) ||
      activeGroup.resources.some((r) => r.id === doc.id);
    if (alreadyInThisGroup) {
      showToast(
        `Tài liệu này đã được chia sẻ vào nhóm ${activeGroup.name} (${activeGroup.code}) rồi!`
      );
      return;
    }

    // Đảm bảo luôn lấy đầy đủ bản tóm tắt (summaryTldr & summaryDetailed) trước khi chia sẻ cho thành viên khác xem
    let fullTldr = doc.summaryTldr;
    let fullDetailed = doc.summaryDetailed;
    if (!fullDetailed || !fullTldr) {
      try {
        const detailEither = await sl.getDocumentDetailUseCase.call(doc.id);
        detailEither.fold(
          () => {},
          (detail) => {
            fullTldr = fullTldr || detail.summaryTldr;
            fullDetailed = fullDetailed || detail.summaryDetailed;
          }
        );
      } catch {}
    }

    const myMember = activeGroup.members.find((m) => m.id === currentUserId);
    const roleLabel = myMember?.role || "Thành viên";
    const newRes: SharedResource = {
      id: doc.id,
      title: doc.title,
      fileType: doc.fileType || "PDF",
      numPages: doc.numPages || 1,
      uploadedBy: `${currentUserName} (${roleLabel})`,
      summaryTldr: fullTldr,
      summaryDetailed: fullDetailed || fullTldr,
      createdAt: doc.createdAt || new Date().toISOString(),
    };
    try {
      await api.post(`/groups/${activeGroup.code}/resources`, {
        id: newRes.id,
        title: newRes.title,
        file_type: newRes.fileType,
        num_pages: newRes.numPages,
        uploaded_by: newRes.uploadedBy,
        summary_tldr: newRes.summaryTldr,
        summary_detailed: newRes.summaryDetailed,
        created_at: newRes.createdAt,
      });
    } catch (err: any) {
      if (err?.response?.status === 409) {
        const msg =
          err?.response?.data?.detail ||
          "Tài liệu này đã được chia sẻ vào nhóm này rồi!";
        await markDocumentSharedInGroup(doc.id, {
          groupId: activeGroup.id,
          groupCode: activeGroup.code,
          groupName: activeGroup.name,
          sharedAt: new Date().toISOString(),
        });
        showToast(msg);
        return;
      }
    }

    const updatedGroups = groups.map((g) =>
      g.id === activeGroup.id ? { ...g, resources: [newRes, ...g.resources] } : g
    );
    await persistGroups(updatedGroups);
    await markDocumentSharedInGroup(doc.id, {
      groupId: activeGroup.id,
      groupCode: activeGroup.code,
      groupName: activeGroup.name,
      sharedAt: new Date().toISOString(),
    });
    setShowShareDocModal(false);
    showToast(`Đã chia sẻ "${doc.title}" vào nhóm ${activeGroup.code}!`);
  };

  // 7b. Remove a single shared document from the active group (giữ nguyên các tài liệu khác & Tủ sách cá nhân)
  const handleConfirmRemoveResource = async () => {
    if (!activeGroup || !resourceToRemove) return;
    const targetRes = resourceToRemove;
    try {
      await api.delete(`/groups/${activeGroup.code}/resources/${targetRes.id}`);
    } catch { }

    const updatedGroups = groups.map((g) =>
      g.id === activeGroup.id
        ? { ...g, resources: g.resources.filter((r) => r.id !== targetRes.id) }
        : g
    );
    await persistGroups(updatedGroups);
    await unlinkDocumentFromGroup(targetRes.id, activeGroup.id, activeGroup.code);
    setResourceToRemove(null);
    showToast(`Đã gỡ "${targetRes.title}" khỏi kho tài nguyên nhóm!`);
  };

  return (
    <View
      style={{ backgroundColor: isDarkMode ? "#0F172A" : "#F8FAFC" }}
      className="flex-1 pt-12"
    >
      {/* Toast Notification Banner */}
      {toastMessage ? (
        <View
          style={{
            position: "absolute",
            top: 52,
            alignSelf: "center",
            zIndex: 50,
            backgroundColor: "#0F172A",
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: 999,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <CheckCircle size={15} color="#10B981" />
          <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "600" }}>
            {toastMessage}
          </Text>
        </View>
      ) : null}

      {/* Header */}
      <View
        style={{ borderBottomColor: isDarkMode ? "#1E293B" : "#E2E8F0" }}
        className="px-4 flex-row items-center justify-between pb-3 border-b"
      >
        <TouchableOpacity
          onPress={() => router.push("/(tabs)")}
          style={{
            backgroundColor: isDarkMode ? "#1E293B" : "#FFFFFF",
            borderColor: isDarkMode ? "#334155" : "#E2E8F0",
          }}
          className="p-1.5 rounded-full border"
        >
          <ArrowLeft size={18} color={isDarkMode ? "#E2E8F0" : "#334155"} />
        </TouchableOpacity>
        <View className="items-center">
          <Text className="text-[10px] text-indigo-500 font-bold uppercase tracking-wider">
            KHÔNG GIAN HỌC CHUNG
          </Text>
          <Text
            style={{ color: isDarkMode ? "#F8FAFC" : "#1E293B" }}
            className="text-base font-bold"
          >
            Nhóm học tập
          </Text>
        </View>
        <View className="flex-row items-center gap-1.5">
          <TouchableOpacity
            onPress={() => setShowJoinGroupModal(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 flex-row items-center"
          >
            <LogIn size={13} color="#4F46E5" />
            <Text className="text-[11px] font-bold text-indigo-600 ml-1">Nhập mã</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowCreateGroupModal(true)}
            className="p-1.5 rounded-lg bg-indigo-600"
          >
            <Plus size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <View className="p-4 pb-12">
          {/* Group Switcher Chips (Khi có nhiều nhóm học) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mb-4"
            contentContainerStyle={{ gap: 8 }}
          >
            {groups.map((grp) => {
              const isSelected = grp.id === activeGroup?.id;
              return (
                <Pressable
                  key={grp.id}
                  onPress={() => setSelectedGroupId(grp.id)}
                  className={`px-3.5 py-2 rounded-xl border flex-row items-center ${isSelected
                      ? "bg-indigo-600 border-indigo-600"
                      : "bg-white border-slate-200"
                    }`}
                >
                  <Users size={13} color={isSelected ? "#FFFFFF" : "#64748B"} />
                  <Text
                    className={`text-xs font-bold ml-1.5 ${isSelected ? "text-white" : "text-slate-700"
                      }`}
                  >
                    {formatGroupTitle(grp.name, grp.code)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {activeGroup ? (
            <>
              {/* Live Real-time Notification Banner khi có thành viên mới vào nhóm */}
              {liveJoinNotice ? (
                <View className="flex-row items-center bg-emerald-50 border border-emerald-300 rounded-2xl p-3.5 mb-3">
                  <View className="p-2 bg-emerald-600 rounded-full mr-2.5">
                    <Bell size={14} color="#FFFFFF" />
                  </View>
                  <View className="flex-1">
                    <Text className="text-[10px] font-extrabold text-emerald-700 uppercase">
                      THÔNG BÁO NHÓM THỜI GIAN THỰC
                    </Text>
                    <Text className="text-xs font-bold text-emerald-900 mt-0.5">
                      {liveJoinNotice}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setLiveJoinNotice("")} className="p-1">
                    <X size={15} color="#059669" />
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Title & Delete Group Button */}
              <View className="flex-row items-start justify-between mb-3">
                <View className="flex-1 mr-3">
                  <Text
                    style={{ color: isDarkMode ? "#F8FAFC" : "#0F172A" }}
                    className="text-2xl font-black"
                  >
                    {formatGroupTitle(activeGroup.name, activeGroup.code)}
                  </Text>
                  <Text className="text-xs font-semibold text-indigo-600 mt-1">
                    👑 Nhóm trưởng:{" "}
                    {activeGroup.members.find((m) => m.role === "Trưởng nhóm")?.name ||
                      activeGroup.members[0]?.name ||
                      currentUserName}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowDeleteGroupModal(true)}
                  className="flex-row items-center bg-red-50 border border-red-200 px-3 py-2 rounded-xl"
                >
                  <Trash2 size={14} color="#EF4444" />
                  <Text className="text-xs font-bold text-red-600 ml-1">
                    {isCurrentUserHost ? "Xóa nhóm" : "Rời nhóm"}
                  </Text>
                </TouchableOpacity>
              </View>

              <View className="flex-row items-center justify-between mb-4">
                <TouchableOpacity
                  onPress={handleCopyGroupCode}
                  className="flex-row items-center bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-200 active:opacity-75"
                >
                  <Text className="text-indigo-700 font-bold text-xs mr-2">
                    Mã nhóm: {activeGroup.code}
                  </Text>
                  <Copy size={14} color="#4F46E5" />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    const updated = groups.map((g) =>
                      g.id === activeGroup.id ? { ...g, isPrivate: !g.isPrivate } : g
                    );
                    persistGroups(updated);
                    showToast(
                      !activeGroup.isPrivate
                        ? "Đã chuyển sang Nhóm riêng tư"
                        : "Đã chuyển sang Nhóm công khai"
                    );
                  }}
                >
                  <Text className="text-xs text-slate-500 font-semibold underline">
                    {activeGroup.isPrivate ? "🔒 Nhóm riêng tư" : "🌐 Nhóm công khai"}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Members Bar */}
              <View className="flex-row items-center justify-between mb-6 bg-white p-3.5 rounded-2xl border border-slate-200">
                <TouchableOpacity
                  onPress={() => setShowMembersListModal(true)}
                  className="flex-row items-center flex-1"
                >
                  <View className="flex-row -space-x-2 mr-3">
                    {activeGroup.members.slice(0, 3).map((mem) => (
                      <View
                        key={mem.id}
                        style={{ backgroundColor: mem.color }}
                        className="w-8 h-8 rounded-full border-2 border-white items-center justify-center"
                      >
                        <Text className="text-white text-xs font-bold">
                          {mem.name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    ))}
                    {activeGroup.members.length > 3 && (
                      <View className="w-8 h-8 rounded-full bg-slate-700 border-2 border-white items-center justify-center">
                        <Text className="text-white text-[10px] font-bold">
                          +{activeGroup.members.length - 3}
                        </Text>
                      </View>
                    )}
                  </View>
                  <View>
                    <Text className="text-xs text-slate-800 font-bold">
                      {activeGroup.members.length} thành viên
                    </Text>
                    <Text className="text-[10px] text-slate-400">
                      Chạm để xem danh sách
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowAddMemberModal(true)}
                  className="flex-row items-center bg-blue-50 px-3 py-2 rounded-xl border border-blue-100"
                >
                  <UserPlus size={14} color="#2563EB" />
                  <Text className="text-xs text-blue-600 font-bold ml-1.5">
                    + Thêm bạn
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Resources Header */}
              <View className="flex-row items-center justify-between mb-2">
                <Text
                  style={{ color: isDarkMode ? "#F8FAFC" : "#1E293B" }}
                  className="text-sm font-bold"
                >
                  Kho tài nguyên chung ({groupResources.length})
                </Text>
                <TouchableOpacity
                  onPress={() => setShowShareDocModal(true)}
                  style={{ backgroundColor: "#4F46E5" }}
                  className="flex-row items-center px-3 py-1.5 rounded-xl"
                >
                  <Share2 size={13} color="#FFFFFF" />
                  <Text className="text-xs font-bold text-white ml-1.5">
                    + Chia sẻ tài liệu của tôi
                  </Text>
                </TouchableOpacity>
              </View>
              <Text className="text-xs text-slate-400 mb-3">
                (Tài liệu chia sẻ sẽ đồng bộ tức thì cho mọi thành viên trong nhóm)
              </Text>

              {/* Shared Resources List */}
              {isLoadingMyDocs ? (
                <ActivityIndicator size="small" color="#4F46E5" className="my-6" />
              ) : groupResources.length === 0 ? (
                <View className="bg-white p-6 rounded-2xl border border-slate-200 items-center mb-6">
                  <FileText size={32} color="#94A3B8" />
                  <Text className="text-sm font-bold text-slate-700 mt-2">
                    Chưa có tài liệu chung trong nhóm
                  </Text>
                  <Text className="text-xs text-slate-400 text-center mt-1 leading-4">
                    Hãy bấm "Tải tài liệu mới lên nhóm" bên dưới để AI tóm tắt và chia sẻ cho cả nhóm cùng học!
                  </Text>
                </View>
              ) : (
                groupResources.map((res) => {
                  const isSavedOffline = Boolean(offlineSavedIds[res.id]);
                  return (
                    <View
                      key={res.id}
                      className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm mb-4"
                    >
                      <View className="flex-row items-center mb-3">
                        <View className="p-2.5 bg-red-50 rounded-xl mr-3">
                          <FileText size={22} color="#EF4444" />
                        </View>
                        <View className="flex-1">
                          <Text
                            className="font-bold text-slate-800 text-sm"
                            numberOfLines={1}
                          >
                            {res.title}
                          </Text>
                          <Text className="text-xs text-slate-400 mt-0.5">
                            {res.uploadedBy} • {res.numPages} trang
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => setResourceToRemove(res)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          className="p-2 bg-red-50 rounded-xl border border-red-200 ml-2"
                        >
                          <Trash2 size={15} color="#EF4444" />
                        </TouchableOpacity>
                      </View>

                      <View className="flex-row items-center bg-emerald-50 p-2 rounded-xl mb-3">
                        <CheckCircle size={14} color="#059669" />
                        <Text className="text-xs text-emerald-700 font-bold ml-1.5">
                          AI Processed - Sẵn sàng cho cả nhóm
                        </Text>
                      </View>

                      {/* Action Buttons: Xem Tóm tắt, Xem Mindmap, Hỏi AI */}
                      <View className="flex-row gap-2 mb-3">
                        <TouchableOpacity
                          onPress={() => {
                            // Lưu đầy đủ nội dung tài liệu nhóm vào bộ nhớ xem tạm (không bị cắt cụt URL và không trộn vào Tủ sách cá nhân)
                            setPreviewResource({
                              id: res.id,
                              title: res.title,
                              fileType: res.fileType,
                              numPages: res.numPages || 1,
                              uploadedBy: res.uploadedBy,
                              summaryTldr: res.summaryTldr,
                              summaryDetailed: res.summaryDetailed,
                            });
                            router.push({
                              pathname: "/document/[id]",
                              params: {
                                id: res.id,
                                fromGroup: activeGroup?.code || "group",
                              },
                            });
                          }}
                          className="flex-1 bg-indigo-50 py-2.5 rounded-xl flex-row items-center justify-center border border-indigo-100"
                        >
                          <Eye size={14} color="#4F46E5" />
                          <Text className="text-indigo-600 font-bold text-xs ml-1.5">
                            Xem Tóm tắt
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => {
                            setPreviewResource({
                              id: res.id,
                              title: res.title,
                              fileType: res.fileType,
                              numPages: res.numPages || 1,
                              uploadedBy: res.uploadedBy,
                              summaryTldr: res.summaryTldr,
                              summaryDetailed: res.summaryDetailed,
                            });
                            router.push({
                              pathname: "/(tabs)/graph",
                              params: { documentId: res.id },
                            });
                          }}
                          className="flex-1 bg-indigo-50 py-2.5 rounded-xl flex-row items-center justify-center border border-indigo-100"
                        >
                          <GitFork size={14} color="#4F46E5" />
                          <Text className="text-indigo-600 font-bold text-xs ml-1.5">
                            Xem Mindmap
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => {
                            setPreviewResource({
                              id: res.id,
                              title: res.title,
                              fileType: res.fileType,
                              numPages: res.numPages || 1,
                              uploadedBy: res.uploadedBy,
                              summaryTldr: res.summaryTldr,
                              summaryDetailed: res.summaryDetailed,
                            });
                            router.push({
                              pathname: "/(tabs)/chat",
                              params: { documentId: res.id },
                            });
                          }}
                          className="px-3 bg-indigo-50 py-2.5 rounded-xl flex-row items-center justify-center border border-indigo-100"
                        >
                          <MessageSquare size={14} color="#4F46E5" />
                        </TouchableOpacity>
                      </View>

                      {/* Offline Save Button */}
                      <TouchableOpacity
                        onPress={() => handleSaveOffline(res)}
                        className={`py-2 rounded-xl items-center flex-row justify-center ${isSavedOffline ? "bg-emerald-50" : "bg-slate-50"
                          }`}
                      >
                        {isSavedOffline ? (
                          <>
                            <CheckCircle size={14} color="#059669" />
                            <Text className="text-xs text-emerald-700 font-bold ml-1.5">
                              Đã lưu về máy học Offline
                            </Text>
                          </>
                        ) : (
                          <>
                            <Download size={14} color="#64748B" />
                            <Text className="text-xs text-slate-600 font-medium ml-1.5">
                              Lưu về máy học offline
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}

              {/* Upload New Document to Group Button */}
              <TouchableOpacity
                onPress={() => router.push("/document/new")}
                className="border-2 border-dashed border-indigo-200 bg-indigo-50/50 p-4 rounded-2xl flex-row items-center justify-center mb-6"
              >
                <Upload size={18} color="#4F46E5" />
                <Text className="text-indigo-600 font-bold text-xs ml-2">
                  Tải tài liệu mới lên nhóm
                </Text>
              </TouchableOpacity>

              {/* Action Battle Room */}
              <TouchableOpacity
                onPress={handleCreateGroupBattle}
                disabled={creatingBattle}
                className={`py-4 rounded-2xl flex-row items-center justify-center shadow-md shadow-indigo-200 mb-3 ${creatingBattle ? "bg-indigo-400" : "bg-indigo-600 active:bg-indigo-700"
                  }`}
              >
                {creatingBattle ? (
                  <>
                    <ActivityIndicator size="small" color="#FFF" />
                    <Text className="text-white font-bold text-sm ml-2">
                      Đang khởi tạo phòng thi đấu...
                    </Text>
                  </>
                ) : (
                  <>
                    <Swords size={20} color="#FFF" />
                    <Text className="text-white font-bold text-sm ml-2">
                      Tạo phòng Đấu trí Trắc nghiệm từ tài liệu nhóm
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Vào Sảnh Đấu trí để nhập mã phòng */}
              <TouchableOpacity
                onPress={() => router.push("/battle" as any)}
                className="bg-slate-100 border border-slate-200 py-3 rounded-2xl flex-row items-center justify-center mb-3"
              >
                <Users size={16} color="#475569" />
                <Text className="text-slate-700 font-semibold text-xs ml-2">
                  Đã có mã phòng? Vào Sảnh Đấu trí nhập mã
                </Text>
              </TouchableOpacity>

              {/* Nút Xóa / Giải tán nhóm học tập */}
              <TouchableOpacity
                onPress={() => setShowDeleteGroupModal(true)}
                className="bg-red-50 border border-red-200 py-3 rounded-2xl flex-row items-center justify-center mb-6"
              >
                <Trash2 size={15} color="#EF4444" />
                <Text className="text-red-600 font-bold text-xs ml-2">
                  Xóa / Rời khỏi nhóm học tập này
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <View className="bg-white p-7 rounded-2xl border border-slate-200 items-center my-6">
              <Users size={36} color="#6366F1" />
              <Text className="text-base font-bold text-slate-800 mt-3">
                Bạn chưa tham gia nhóm học tập nào
              </Text>
              <Text className="text-xs text-slate-500 text-center mt-1 mb-4 leading-5">
                Hãy tạo một nhóm học tập mới hoặc nhập mã PIN 6 ký tự từ bạn bè để cùng chia sẻ tài liệu và thi đấu Quiz!
              </Text>
              <View className="flex-row gap-2.5">
                <TouchableOpacity
                  onPress={() => setShowJoinGroupModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200"
                >
                  <Text className="text-xs font-bold text-indigo-700">Nhập mã nhóm</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setShowCreateGroupModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600"
                >
                  <Text className="text-xs font-bold text-white">+ Tạo nhóm mới</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Modal 1: Thêm thành viên mới vào nhóm */}
      <Modal
        visible={showAddMemberModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddMemberModal(false)}
      >
        <View className="flex-1 bg-slate-900/50 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[380px] rounded-2xl p-5 border border-slate-200">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-slate-900">
                Thêm bạn vào nhóm {activeGroup?.code}
              </Text>
              <TouchableOpacity onPress={() => setShowAddMemberModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text className="text-xs text-slate-500 mb-3">
              Nhập họ tên và email sinh viên để mời vào không gian học chung:
            </Text>
            <TextInput
              placeholder="Họ và tên (VD: Phạm Quốc Bảo)"
              placeholderTextColor="#94A3B8"
              value={newMemberName}
              onChangeText={setNewMemberName}
              className="border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 mb-2.5"
            />
            <TextInput
              placeholder="Email (VD: baopq.23it@vku.udn.vn)"
              placeholderTextColor="#94A3B8"
              keyboardType="email-address"
              autoCapitalize="none"
              value={newMemberEmail}
              onChangeText={setNewMemberEmail}
              className="border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 mb-4"
            />
            <TouchableOpacity
              onPress={handleAddMember}
              className="bg-indigo-600 py-3 rounded-xl items-center"
            >
              <Text className="text-white font-bold text-xs">Xác nhận thêm thành viên</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal 2: Xem danh sách thành viên trong nhóm */}
      <Modal
        visible={showMembersListModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowMembersListModal(false)}
      >
        <View className="flex-1 bg-slate-900/50 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[380px] rounded-2xl p-5 border border-slate-200">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-slate-900">
                Thành viên nhóm ({activeGroup?.members.length || 0})
              </Text>
              <TouchableOpacity onPress={() => setShowMembersListModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {activeGroup?.members.map((mem) => (
                <View
                  key={mem.id}
                  className="flex-row items-center justify-between py-2.5 border-b border-slate-100"
                >
                  <View className="flex-row items-center flex-1 mr-2">
                    <View
                      style={{ backgroundColor: mem.color }}
                      className="w-8 h-8 rounded-full items-center justify-center mr-2.5"
                    >
                      <Text className="text-white text-xs font-bold">
                        {mem.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View className="flex-1">
                      <Text className="text-xs font-bold text-slate-800">{mem.name}</Text>
                      <Text className="text-[11px] text-slate-400">{mem.email}</Text>
                    </View>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <View className="px-2 py-0.5 rounded bg-slate-100">
                      <Text className="text-[10px] font-semibold text-slate-600">
                        {mem.role}
                      </Text>
                    </View>
                    {mem.role !== "Trưởng nhóm" && (
                      <TouchableOpacity onPress={() => handleRemoveMember(mem.id)}>
                        <Trash2 size={14} color="#EF4444" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal 3: Tạo nhóm học tập mới */}
      <Modal
        visible={showCreateGroupModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateGroupModal(false)}
      >
        <View className="flex-1 bg-slate-900/50 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[380px] rounded-2xl p-5 border border-slate-200">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-slate-900">Tạo nhóm học tập mới</Text>
              <TouchableOpacity onPress={() => setShowCreateGroupModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text className="text-xs text-slate-500 mb-3">
              Đặt tên môn học hoặc chủ đề ôn thi. Hệ thống sẽ tự sinh mã PIN để bạn mời bạn bè:
            </Text>
            <TextInput
              placeholder="VD: Đồ án Đa nền tảng - Nhóm K23"
              placeholderTextColor="#94A3B8"
              value={newGroupName}
              onChangeText={setNewGroupName}
              className="border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 mb-4"
            />
            <TouchableOpacity
              onPress={handleCreateGroup}
              className="bg-indigo-600 py-3 rounded-xl items-center"
            >
              <Text className="text-white font-bold text-xs">Tạo nhóm ngay</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal 4: Tham gia nhóm bằng mã PIN */}
      <Modal
        visible={showJoinGroupModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowJoinGroupModal(false)}
      >
        <View className="flex-1 bg-slate-900/50 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[380px] rounded-2xl p-5 border border-slate-200">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-slate-900">Tham gia nhóm bằng mã</Text>
              <TouchableOpacity onPress={() => setShowJoinGroupModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text className="text-xs text-slate-500 mb-3">
              Nhập mã nhóm 6 ký tự do trưởng nhóm cung cấp:
            </Text>
            <TextInput
              placeholder="VD: VKU23S"
              placeholderTextColor="#94A3B8"
              autoCapitalize="characters"
              value={joinCodeInput}
              onChangeText={setJoinCodeInput}
              className="border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 mb-4"
            />
            <TouchableOpacity
              onPress={handleJoinGroup}
              className="bg-indigo-600 py-3 rounded-xl items-center"
            >
              <Text className="text-white font-bold text-xs">Tham gia nhóm</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal 5: Chia sẻ tài liệu từ kho cá nhân vào nhóm */}
      <Modal
        visible={showShareDocModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowShareDocModal(false)}
      >
        <View className="flex-1 bg-slate-900/50 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[380px] rounded-2xl p-5 border border-slate-200">
            <View className="flex-row justify-between items-center mb-3">
              <Text className="text-base font-bold text-slate-900">
                Chia sẻ tài liệu vào nhóm
              </Text>
              <TouchableOpacity onPress={() => setShowShareDocModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {myDocuments.length === 0 ? (
              <View className="py-4 items-center">
                <Text className="text-xs text-slate-500 text-center mb-3">
                  Kho tài liệu cá nhân của bạn đang trống. Hãy tải lên tài liệu mới trước nhé!
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setShowShareDocModal(false);
                    router.push("/document/new");
                  }}
                  className="bg-indigo-600 px-4 py-2.5 rounded-xl"
                >
                  <Text className="text-white font-bold text-xs">+ Tải tài liệu mới</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 280 }}>
                {myDocuments.map((doc) => {
                  const inCurrentGroup = Boolean(
                    activeGroup &&
                      (isDocumentSharedInGroup(doc.id, activeGroup.id, activeGroup.code) ||
                        activeGroup.resources.some((r) => r.id === doc.id))
                  );
                  const otherGroups = (sharedGroupsByDocId[doc.id] || []).filter(
                    (g) =>
                      !activeGroup ||
                      (g.groupId !== activeGroup.id &&
                        g.groupCode.toUpperCase() !== activeGroup.code.toUpperCase())
                  );

                  return (
                    <TouchableOpacity
                      key={doc.id}
                      disabled={inCurrentGroup}
                      onPress={() => handleSharePersonalDocToGroup(doc)}
                      style={{ opacity: inCurrentGroup ? 0.65 : 1 }}
                      className="flex-row items-center justify-between py-3 border-b border-slate-100"
                    >
                      <View className="flex-row items-center flex-1 mr-2">
                        <FileText
                          size={18}
                          color={inCurrentGroup ? "#10B981" : "#4F46E5"}
                        />
                        <View className="ml-2 flex-1">
                          <Text
                            className="text-xs font-semibold text-slate-800"
                            numberOfLines={1}
                          >
                            {doc.title}
                          </Text>
                          {inCurrentGroup ? (
                            <Text className="text-[10px] text-emerald-700 mt-0.5">
                              Đã chia sẻ vào nhóm này ({activeGroup?.code})
                            </Text>
                          ) : otherGroups.length > 0 ? (
                            <Text className="text-[10px] text-slate-400 mt-0.5">
                              Đã chia sẻ ở nhóm khác: {otherGroups.map((g) => g.groupCode).join(", ")}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {inCurrentGroup ? (
                        <View className="flex-row items-center bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                          <CheckCircle size={12} color="#059669" />
                          <Text className="text-[10px] font-bold text-emerald-700 ml-1">
                            Đã chia sẻ
                          </Text>
                        </View>
                      ) : (
                        <View className="bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                          <Text className="text-[11px] font-bold text-indigo-600">
                            Chia sẻ →
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Modal 6: Xác nhận Xóa / Giải tán nhóm học tập */}
      <Modal
        visible={showDeleteGroupModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDeleteGroupModal(false)}
      >
        <View className="flex-1 bg-slate-900/55 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[360px] rounded-2xl p-5 border border-slate-200">
            <Text className="text-base font-bold text-slate-900 mb-2">
              {isCurrentUserHost ? "Giải tán nhóm học tập?" : "Rời khỏi nhóm học tập?"}
            </Text>
            <Text className="text-xs text-slate-500 leading-5 mb-4">
              {isCurrentUserHost ? (
                <>
                  Bạn có chắc chắn muốn giải tán nhóm{" "}
                  <Text className="font-bold text-slate-800">
                    "{activeGroup?.name}"
                  </Text>{" "}
                  (Mã: {activeGroup?.code})? Nhóm sẽ bị xóa trên máy của tất cả thành viên và tự động hủy liên kết tài liệu đã chia sẻ.
                </>
              ) : (
                <>
                  Bạn có chắc chắn muốn rời khỏi nhóm{" "}
                  <Text className="font-bold text-slate-800">
                    "{activeGroup?.name}"
                  </Text>{" "}
                  (Mã: {activeGroup?.code})? Các tài liệu cá nhân trong Tủ sách của bạn vẫn được giữ nguyên.
                </>
              )}
            </Text>
            <View className="flex-row gap-2.5">
              <TouchableOpacity
                onPress={() => setShowDeleteGroupModal(false)}
                className="flex-1 py-3 rounded-xl bg-slate-100 items-center"
              >
                <Text className="text-xs font-bold text-slate-600">Hủy bỏ</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleDeleteActiveGroup}
                className="flex-1 py-3 rounded-xl bg-red-600 items-center"
              >
                <Text className="text-xs font-bold text-white">
                  {isCurrentUserHost ? "Giải tán nhóm" : "Rời nhóm ngay"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {/* Modal 7: Xác nhận Gỡ 1 tài liệu cụ thể khỏi kho tài nguyên chung */}
      <Modal
        visible={Boolean(resourceToRemove)}
        transparent
        animationType="fade"
        onRequestClose={() => setResourceToRemove(null)}
      >
        <View className="flex-1 bg-slate-900/55 justify-center items-center p-5">
          <View className="bg-white w-full max-w-[360px] rounded-2xl p-5 border border-slate-200">
            <Text className="text-base font-bold text-slate-900 mb-2">
              Gỡ tài liệu khỏi nhóm?
            </Text>
            <Text className="text-xs text-slate-500 leading-5 mb-4">
              Bạn muốn gỡ tài liệu{" "}
              <Text className="font-bold text-slate-800">
                "{resourceToRemove?.title}"
              </Text>{" "}
              khỏi kho tài nguyên chung của nhóm{" "}
              <Text className="font-bold text-slate-800">{activeGroup?.code}</Text>? Các tài liệu khác trong nhóm và bản gốc trong Tủ sách cá nhân vẫn được giữ nguyên.
            </Text>
            <View className="flex-row gap-2.5">
              <TouchableOpacity
                onPress={() => setResourceToRemove(null)}
                className="flex-1 py-3 rounded-xl bg-slate-100 items-center"
              >
                <Text className="text-xs font-bold text-slate-600">Hủy bỏ</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmRemoveResource}
                className="flex-1 py-3 rounded-xl bg-red-600 items-center"
              >
                <Text className="text-xs font-bold text-white">Gỡ tài liệu này</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
