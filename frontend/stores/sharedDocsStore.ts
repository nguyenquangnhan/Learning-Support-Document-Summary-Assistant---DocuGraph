import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

const SHARED_DOCS_STORAGE_KEY = "@docugraph/shared_docs_v1";
const isServer = typeof window === "undefined";

export interface SharedDocMeta {
  groupId: string;
  groupCode: string;
  groupName: string;
  sharedAt: string;
}

interface SharedDocsState {
  sharedByDocId: Record<string, SharedDocMeta>;
  initializeSharedDocs: () => Promise<void>;
  markDocumentShared: (docId: string, meta: SharedDocMeta) => Promise<void>;
  unmarkDocumentShared: (docId: string) => Promise<void>;
  isDocumentShared: (docId: string) => boolean;
}

export const useSharedDocsStore = create<SharedDocsState>((set, get) => ({
  sharedByDocId: {},

  initializeSharedDocs: async () => {
    try {
      if (!isServer) {
        const raw = await AsyncStorage.getItem(SHARED_DOCS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            set({ sharedByDocId: parsed });
          }
        }
      }
    } catch {
      // ignore storage error
    }
  },

  markDocumentShared: async (docId, meta) => {
    if (!docId) return;
    const next = {
      ...get().sharedByDocId,
      [docId]: meta,
    };
    set({ sharedByDocId: next });
    if (!isServer) {
      await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    }
  },

  unmarkDocumentShared: async (docId) => {
    if (!docId || !get().sharedByDocId[docId]) return;
    const next = { ...get().sharedByDocId };
    delete next[docId];
    set({ sharedByDocId: next });
    if (!isServer) {
      await AsyncStorage.setItem(SHARED_DOCS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    }
  },

  isDocumentShared: (docId) => Boolean(get().sharedByDocId[docId]),
}));
