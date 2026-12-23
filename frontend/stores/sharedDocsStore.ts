import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

const SHARED_DOCS_STORAGE_KEY = "@docugraph/shared_docs_v2";
const LEGACY_SHARED_DOCS_KEY = "@docugraph/shared_docs_v1";
const isServer = typeof window === "undefined";

export interface SharedDocMeta {
  groupId: string;
  groupCode: string;
  groupName: string;
  sharedAt: string;
}

export interface SharedResourcePreview {
  id: string;
  title: string;
  fileType?: string;
  numPages: number;
  uploadedBy?: string;
  summaryTldr?: string;
  summaryDetailed?: string;
}

interface SharedDocsState {
  /** Maps documentId -> list of study groups this document is currently shared in */
  sharedGroupsByDocId: Record<string, SharedDocMeta[]>;
  /** In-memory cache of shared group resources for instant full-text viewing without URL param truncation */
  previewResourceById: Record<string, SharedResourcePreview>;
  initializeSharedDocs: () => Promise<void>;
  setPreviewResource: (res: SharedResourcePreview) => void;
  markDocumentSharedInGroup: (docId: string, meta: SharedDocMeta) => Promise<void>;
  isDocumentSharedInGroup: (docId: string, groupId?: string, groupCode?: string) => boolean;
  unlinkDocumentFromGroup: (docId: string, groupId?: string, groupCode?: string) => Promise<void>;
  unlinkGroupFromAllDocuments: (groupId?: string, groupCode?: string) => Promise<void>;
  unmarkDocumentShared: (docId: string) => Promise<void>;
}

const normalizeCode = (c?: string) => (c || "").trim().toUpperCase();

export const useSharedDocsStore = create<SharedDocsState>((set, get) => ({
  sharedGroupsByDocId: {},
  previewResourceById: {},

  setPreviewResource: (res) => {
    if (!res?.id) return;
    set({
      previewResourceById: {
        ...get().previewResourceById,
        [res.id]: res,
      },
    });
  },

  initializeSharedDocs: async () => {
    try {
      if (!isServer) {
        let raw = await AsyncStorage.getItem(SHARED_DOCS_STORAGE_KEY);
        if (!raw) {
          // Migrate legacy v1 (Record<docId, single SharedDocMeta>) -> v2 array format
          const legacyRaw = await AsyncStorage.getItem(LEGACY_SHARED_DOCS_KEY);
          if (legacyRaw) {
            const legacyParsed = JSON.parse(legacyRaw);
            if (legacyParsed && typeof legacyParsed === "object") {
              const migrated: Record<string, SharedDocMeta[]> = {};
              for (const [docId, val] of Object.entries(legacyParsed)) {
                if (Array.isArray(val)) {
                  migrated[docId] = val as SharedDocMeta[];
                } else if (val && typeof val === "object") {
                  migrated[docId] = [val as SharedDocMeta];
                }
              }
              set({ sharedGroupsByDocId: migrated });
              await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(migrated)).catch(
                () => {}
              );
              return;
            }
          }
          return;
        }

        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          set({ sharedGroupsByDocId: parsed });
        }
      }
    } catch {
      // ignore storage error
    }
  },

  markDocumentSharedInGroup: async (docId, meta) => {
    if (!docId || !meta?.groupCode) return;
    const currentList = get().sharedGroupsByDocId[docId] || [];
    const targetCode = normalizeCode(meta.groupCode);
    const alreadyInGroup = currentList.some(
      (g) => g.groupId === meta.groupId || normalizeCode(g.groupCode) === targetCode
    );
    if (alreadyInGroup) return;

    const next = {
      ...get().sharedGroupsByDocId,
      [docId]: [...currentList, { ...meta, groupCode: targetCode }],
    };
    set({ sharedGroupsByDocId: next });
    if (!isServer) {
      await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    }
  },

  isDocumentSharedInGroup: (docId, groupId, groupCode) => {
    if (!docId) return false;
    const list = get().sharedGroupsByDocId[docId] || [];
    const targetCode = normalizeCode(groupCode);
    return list.some(
      (g) =>
        (Boolean(groupId) && g.groupId === groupId) ||
        (Boolean(targetCode) && normalizeCode(g.groupCode) === targetCode)
    );
  },

  unlinkDocumentFromGroup: async (docId, groupId, groupCode) => {
    const targetCode = normalizeCode(groupCode);
    if (!docId || (!groupId && !targetCode)) return;

    const current = get().sharedGroupsByDocId;
    const list = current[docId];
    if (!list || list.length === 0) return;

    const remaining = list.filter(
      (g) =>
        !(
          (Boolean(groupId) && g.groupId === groupId) ||
          (Boolean(targetCode) && normalizeCode(g.groupCode) === targetCode)
        )
    );
    if (remaining.length === list.length) return;

    const next = { ...current };
    if (remaining.length > 0) {
      next[docId] = remaining;
    } else {
      delete next[docId];
    }

    set({ sharedGroupsByDocId: next });
    if (!isServer) {
      await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    }
  },

  unlinkGroupFromAllDocuments: async (groupId, groupCode) => {
    const targetCode = normalizeCode(groupCode);
    if (!groupId && !targetCode) return;

    const current = get().sharedGroupsByDocId;
    const next: Record<string, SharedDocMeta[]> = {};
    let changed = false;

    for (const [docId, list] of Object.entries(current)) {
      const remaining = (list || []).filter(
        (g) =>
          !(
            (Boolean(groupId) && g.groupId === groupId) ||
            (Boolean(targetCode) && normalizeCode(g.groupCode) === targetCode)
          )
      );
      if (remaining.length !== (list || []).length) {
        changed = true;
      }
      if (remaining.length > 0) {
        next[docId] = remaining;
      }
    }

    if (changed) {
      set({ sharedGroupsByDocId: next });
      if (!isServer) {
        await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      }
    }
  },

  unmarkDocumentShared: async (docId) => {
    if (!docId || !get().sharedGroupsByDocId[docId]) return;
    const next = { ...get().sharedGroupsByDocId };
    delete next[docId];
    set({ sharedGroupsByDocId: next });
    if (!isServer) {
      await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    }
  },
}));
