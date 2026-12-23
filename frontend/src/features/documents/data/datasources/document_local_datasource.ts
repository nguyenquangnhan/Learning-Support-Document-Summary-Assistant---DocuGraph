/**
 * DocuGraph AI – Data Layer: DocumentLocalDataSource
 * Course Alignment:
 *  - Week 9 Slide 16 (LocalDataSource with CacheException)
 *  - Week 10 Slide 5-6 (Offline-First Synchronization, Sync Queue & Last-Write-Wins LWW)
 *
 * Resilience Fix:
 *  - Scoped per-user storage keys so each account preserves its own uploaded documents
 *  - Always hydrates from AsyncStorage BEFORE merging/upserting/removing so app restarts/OTA updates never wipe saved data
 *  - Never lets an empty remote list (e.g. Render Free Tier ephemeral SQLite reset after redeploy) delete locally persisted documents
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuthStore } from "../../../../../stores/authStore";
import { PendingOcrSyncPayload } from "../../domain/entities/document_entity";
import { DocumentModel } from "../models/document_model";

export class CacheException extends Error {
  constructor(message: string = "No offline cached data available") {
    super(message);
    this.name = "CacheException";
  }
}

export interface DocumentLocalDataSource {
  getCachedDocuments(): Promise<DocumentModel[]>;
  getCachedDocumentById(id: string): Promise<DocumentModel>;
  cacheDocuments(docs: DocumentModel[]): Promise<void>;
  upsertCachedDocument(doc: DocumentModel): Promise<void>;
  removeCachedDocument(id: string): Promise<void>;
  enqueueOfflineOcrSync(payload: PendingOcrSyncPayload): Promise<DocumentModel>;
  getOfflineSyncQueue(): Promise<PendingOcrSyncPayload[]>;
  clearSyncedItemFromQueue(id: string): Promise<void>;
}

const LEGACY_CACHE_KEY_DOCS = "@docugraph/cached_documents_v3_clean";
const CACHE_KEY_DOCS_PREFIX = "@docugraph/cached_documents_v4_";
const CACHE_KEY_SYNC_QUEUE_PREFIX = "@docugraph/offline_ocr_sync_queue_v4_";
const CACHE_KEY_DELETED_PREFIX = "@docugraph/deleted_doc_ids_v4_";
const isServer = typeof window === "undefined";

export class DocumentLocalDataSourceImpl implements DocumentLocalDataSource {
  private memoryDocsByUser: Record<string, DocumentModel[]> = {};
  private memorySyncQueueByUser: Record<string, PendingOcrSyncPayload[]> = {};
  private deletedIdsByUser: Record<string, Set<string>> = {};

  private getActiveUserId(): string {
    try {
      return useAuthStore.getState().user?.id || "guest";
    } catch {
      return "guest";
    }
  }

  private getDocsKey(userId: string): string {
    return `${CACHE_KEY_DOCS_PREFIX}${userId}`;
  }

  private getQueueKey(userId: string): string {
    return `${CACHE_KEY_SYNC_QUEUE_PREFIX}${userId}`;
  }

  private getDeletedKey(userId: string): string {
    return `${CACHE_KEY_DELETED_PREFIX}${userId}`;
  }

  private async getDeletedIds(userId: string): Promise<Set<string>> {
    if (!this.deletedIdsByUser[userId]) {
      this.deletedIdsByUser[userId] = new Set<string>();
      if (!isServer) {
        try {
          const raw = await AsyncStorage.getItem(this.getDeletedKey(userId));
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              this.deletedIdsByUser[userId] = new Set(parsed.map(String));
            }
          }
        } catch {
          // ignore
        }
      }
    }
    return this.deletedIdsByUser[userId];
  }

  private async persistDocs(userId: string, docs: DocumentModel[]): Promise<void> {
    this.memoryDocsByUser[userId] = docs;
    if (!isServer) {
      try {
        await AsyncStorage.setItem(
          this.getDocsKey(userId),
          JSON.stringify(docs.map((d) => d.toJson()))
        );
      } catch {
        // Ignore storage quota warning
      }
    }
  }

  public async getCachedDocuments(): Promise<DocumentModel[]> {
    const userId = this.getActiveUserId();
    const deletedIds = await this.getDeletedIds(userId);

    try {
      if (!isServer) {
        const key = this.getDocsKey(userId);
        let raw = await AsyncStorage.getItem(key);

        // Migrate any existing docs from legacy shared cache key once if per-user key is empty
        if (!raw) {
          const legacyRaw = await AsyncStorage.getItem(LEGACY_CACHE_KEY_DOCS);
          if (legacyRaw) {
            raw = legacyRaw;
            await AsyncStorage.setItem(key, legacyRaw).catch(() => {});
          }
        }

        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.memoryDocsByUser[userId] = parsed
              .map((item) => DocumentModel.fromJson(item))
              .filter((d) => d.id && !deletedIds.has(d.id));
          }
        }
      }
    } catch {
      // Fallback to in-memory cache
    }

    return this.memoryDocsByUser[userId] || [];
  }

  public async getCachedDocumentById(id: string): Promise<DocumentModel> {
    const docs = await this.getCachedDocuments();
    const found = docs.find((d) => d.id === id);
    if (!found) {
      throw new CacheException(`Không tìm thấy tài liệu ${id} trong bộ nhớ đệm ngoại tuyến`);
    }
    return found;
  }

  /**
   * Merges incoming remote documents with ALL locally persisted documents using Last-Write-Wins (LWW).
   * Critically: if the remote server (Render Free Tier SQLite) resets and returns [],
   * locally persisted documents remain 100% intact and are NEVER wiped out.
   */
  public async cacheDocuments(remoteDocs: DocumentModel[]): Promise<void> {
    const userId = this.getActiveUserId();
    const deletedIds = await this.getDeletedIds(userId);
    const existingLocalDocs = await this.getCachedDocuments();
    const mergedMap = new Map<string, DocumentModel>();

    // 1. Preserve ALL locally persisted documents unless user explicitly deleted them
    for (const localDoc of existingLocalDocs) {
      if (localDoc.id && !deletedIds.has(localDoc.id)) {
        mergedMap.set(localDoc.id, localDoc);
      }
    }

    // 2. Apply Last-Write-Wins (LWW) merge for remote documents
    for (const remoteDoc of remoteDocs) {
      if (!remoteDoc.id || deletedIds.has(remoteDoc.id)) continue;
      const existing = mergedMap.get(remoteDoc.id);
      if (!existing) {
        mergedMap.set(remoteDoc.id, remoteDoc);
      } else {
        const remoteTime = new Date(remoteDoc.updatedAt).getTime() || 0;
        const localTime = new Date(existing.updatedAt).getTime() || 0;
        if (remoteTime >= localTime) {
          mergedMap.set(remoteDoc.id, remoteDoc);
        }
      }
    }

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0)
    );

    await this.persistDocs(userId, sorted);
  }

  public async upsertCachedDocument(doc: DocumentModel): Promise<void> {
    const userId = this.getActiveUserId();
    const deletedIds = await this.getDeletedIds(userId);
    if (deletedIds.has(doc.id)) {
      deletedIds.delete(doc.id);
      if (!isServer) {
        await AsyncStorage.setItem(
          this.getDeletedKey(userId),
          JSON.stringify(Array.from(deletedIds))
        ).catch(() => {});
      }
    }

    // Always hydrate existing docs from AsyncStorage before upserting
    const currentDocs = [...(await this.getCachedDocuments())];
    const existingIdx = currentDocs.findIndex((d) => d.id === doc.id);
    if (existingIdx >= 0) {
      const existing = currentDocs[existingIdx];
      const newTime = new Date(doc.updatedAt).getTime() || Date.now();
      const oldTime = new Date(existing.updatedAt).getTime() || 0;
      if (newTime >= oldTime) {
        currentDocs[existingIdx] = doc;
      }
    } else {
      currentDocs.unshift(doc);
    }

    await this.persistDocs(userId, currentDocs);
  }

  public async removeCachedDocument(id: string): Promise<void> {
    const userId = this.getActiveUserId();
    const deletedIds = await this.getDeletedIds(userId);
    deletedIds.add(id);

    const currentDocs = await this.getCachedDocuments();
    const filteredDocs = currentDocs.filter((d) => d.id !== id);
    await this.persistDocs(userId, filteredDocs);

    const currentQueue = await this.getOfflineSyncQueue();
    const filteredQueue = currentQueue.filter((item) => item.id !== id);
    this.memorySyncQueueByUser[userId] = filteredQueue;

    if (!isServer) {
      try {
        await AsyncStorage.setItem(
          this.getDeletedKey(userId),
          JSON.stringify(Array.from(deletedIds))
        );
        await AsyncStorage.setItem(this.getQueueKey(userId), JSON.stringify(filteredQueue));
      } catch {
        // Ignore
      }
    }
  }

  public async enqueueOfflineOcrSync(payload: PendingOcrSyncPayload): Promise<DocumentModel> {
    const userId = this.getActiveUserId();
    const paragraphs = payload.extractedText
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 10);

    const tldr =
      paragraphs.length > 0
        ? paragraphs.slice(0, 2).join("\n\n")
        : payload.extractedText.slice(0, 300);

    const detailed =
      "### Bản quét ML Kit OCR (Đã lưu Offline):\n\n" +
      (paragraphs.length > 0
        ? paragraphs.map((p) => `• ${p}`).join("\n\n")
        : payload.extractedText);

    const offlineDoc = new DocumentModel({
      id: payload.id,
      title: payload.title,
      fileType: "OCR_MLKIT",
      fileSize: payload.extractedText.length,
      numPages: Math.max(1, Math.ceil(payload.extractedText.length / 1200)),
      status: "ready",
      summaryTldr: tldr,
      summaryDetailed: detailed,
      createdAt: payload.updatedAt,
      updatedAt: payload.updatedAt,
      isOfflinePending: true,
      ocrLatencyMs: payload.latencyMs,
      ocrConfidence: payload.confidence,
    });

    await this.upsertCachedDocument(offlineDoc);

    const queue = await this.getOfflineSyncQueue();
    const filtered = queue.filter((item) => item.id !== payload.id);
    const nextQueue = [payload, ...filtered];
    this.memorySyncQueueByUser[userId] = nextQueue;

    if (!isServer) {
      try {
        await AsyncStorage.setItem(this.getQueueKey(userId), JSON.stringify(nextQueue));
      } catch {
        // Ignore
      }
    }

    return offlineDoc;
  }

  public async getOfflineSyncQueue(): Promise<PendingOcrSyncPayload[]> {
    const userId = this.getActiveUserId();
    if (!isServer) {
      try {
        const raw = await AsyncStorage.getItem(this.getQueueKey(userId));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.memorySyncQueueByUser[userId] = parsed;
          }
        }
      } catch {
        // Ignore
      }
    }
    return this.memorySyncQueueByUser[userId] || [];
  }

  public async clearSyncedItemFromQueue(id: string): Promise<void> {
    const userId = this.getActiveUserId();
    const currentQueue = await this.getOfflineSyncQueue();
    const nextQueue = currentQueue.filter((item) => item.id !== id);
    this.memorySyncQueueByUser[userId] = nextQueue;

    const currentDocs = await this.getCachedDocuments();
    const nextDocs = currentDocs.filter((doc) => doc.id !== id);
    await this.persistDocs(userId, nextDocs);

    if (!isServer) {
      try {
        await AsyncStorage.setItem(this.getQueueKey(userId), JSON.stringify(nextQueue));
      } catch {
        // Ignore
      }
    }
  }
}
