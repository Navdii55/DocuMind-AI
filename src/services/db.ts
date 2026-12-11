import type {
  AnalyticsEvent,
  AppSettings,
  Conversation,
  DocumentChunk,
  DocumentRecord,
  GeneratedReport,
  Workspace,
} from '../types/documind';

const DB_NAME = 'documind_ai_db';
const DB_VERSION = 1;

const STORES = {
  workspaces: 'workspaces',
  documents: 'documents',
  chunks: 'chunks',
  conversations: 'conversations',
  reports: 'reports',
  analytics: 'analytics',
  meta: 'meta',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  model: 'gemini-4-hydrogen',
  chunkSize: 900,
  chunkOverlap: 180,
  topK: 6,
  hybridRetrieval: true,
  ocrEnabled: true,
  saveHistory: true,
  needsReindex: false,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.workspaces)) {
        db.createObjectStore(STORES.workspaces, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.documents)) {
        const docStore = db.createObjectStore(STORES.documents, { keyPath: 'id' });
        docStore.createIndex('workspaceId', 'workspaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.chunks)) {
        const chunkStore = db.createObjectStore(STORES.chunks, { keyPath: 'chunkId' });
        chunkStore.createIndex('workspaceId', 'workspaceId', { unique: false });
        chunkStore.createIndex('documentId', 'documentId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.conversations)) {
        const convStore = db.createObjectStore(STORES.conversations, { keyPath: 'id' });
        convStore.createIndex('workspaceId', 'workspaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.reports)) {
        const repStore = db.createObjectStore(STORES.reports, { keyPath: 'id' });
        repStore.createIndex('workspaceId', 'workspaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.analytics)) {
        const anaStore = db.createObjectStore(STORES.analytics, { keyPath: 'id' });
        anaStore.createIndex('workspaceId', 'workspaceId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result ?? []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function getByIndex<T>(storeName: string, indexName: string, key: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const index = store.index(indexName);
    const req = index.getAll(key);
    req.onsuccess = () => resolve((req.result ?? []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putItem<T>(storeName: string, item: T): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function putMany<T>(storeName: string, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteItem(storeName: string, key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteByIndex(storeName: string, indexName: string, key: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const index = store.index(indexName);
    const req = index.openCursor(IDBKeyRange.only(key));
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const dbService = {
  // Workspaces
  async getWorkspaces(): Promise<Workspace[]> {
    const list = await getAllFromStore<Workspace>(STORES.workspaces);
    if (list.length === 0) {
      const defaultWs: Workspace = {
        id: 'ws-default',
        name: 'Primary Intelligence Workspace',
        description: 'Default document knowledge base',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await putItem(STORES.workspaces, defaultWs);
      return [defaultWs];
    }
    return list.sort((a, b) => a.createdAt - b.createdAt);
  },

  async saveWorkspace(ws: Workspace): Promise<void> {
    await putItem(STORES.workspaces, ws);
  },

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await Promise.all([
      deleteItem(STORES.workspaces, workspaceId),
      deleteByIndex(STORES.documents, 'workspaceId', workspaceId),
      deleteByIndex(STORES.chunks, 'workspaceId', workspaceId),
      deleteByIndex(STORES.conversations, 'workspaceId', workspaceId),
      deleteByIndex(STORES.reports, 'workspaceId', workspaceId),
      deleteByIndex(STORES.analytics, 'workspaceId', workspaceId),
    ]);
  },

  // Documents
  async getDocuments(workspaceId: string): Promise<DocumentRecord[]> {
    const docs = await getByIndex<DocumentRecord>(STORES.documents, 'workspaceId', workspaceId);
    return docs.sort((a, b) => b.createdAt - a.createdAt);
  },

  async saveDocument(doc: DocumentRecord): Promise<void> {
    await putItem(STORES.documents, doc);
  },

  async deleteDocument(documentId: string): Promise<void> {
    await Promise.all([
      deleteItem(STORES.documents, documentId),
      deleteByIndex(STORES.chunks, 'documentId', documentId),
    ]);
  },

  // Chunks
  async getChunksByWorkspace(workspaceId: string): Promise<DocumentChunk[]> {
    return getByIndex<DocumentChunk>(STORES.chunks, 'workspaceId', workspaceId);
  },

  async getChunksByDocument(documentId: string): Promise<DocumentChunk[]> {
    return getByIndex<DocumentChunk>(STORES.chunks, 'documentId', documentId);
  },

  async saveChunks(chunks: DocumentChunk[]): Promise<void> {
    await putMany(STORES.chunks, chunks);
  },

  async deleteChunksByDocument(documentId: string): Promise<void> {
    await deleteByIndex(STORES.chunks, 'documentId', documentId);
  },

  // Conversations
  async getConversations(workspaceId: string): Promise<Conversation[]> {
    const convs = await getByIndex<Conversation>(STORES.conversations, 'workspaceId', workspaceId);
    return convs.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async saveConversation(conv: Conversation): Promise<void> {
    await putItem(STORES.conversations, conv);
  },

  async deleteConversation(id: string): Promise<void> {
    await deleteItem(STORES.conversations, id);
  },

  // Reports
  async getReports(workspaceId: string): Promise<GeneratedReport[]> {
    const reps = await getByIndex<GeneratedReport>(STORES.reports, 'workspaceId', workspaceId);
    return reps.sort((a, b) => b.createdAt - a.createdAt);
  },

  async saveReport(report: GeneratedReport): Promise<void> {
    await putItem(STORES.reports, report);
  },

  async deleteReport(id: string): Promise<void> {
    await deleteItem(STORES.reports, id);
  },

  // Analytics
  async getAnalytics(workspaceId: string): Promise<AnalyticsEvent[]> {
    const events = await getByIndex<AnalyticsEvent>(STORES.analytics, 'workspaceId', workspaceId);
    return events.sort((a, b) => a.createdAt - b.createdAt);
  },

  async logAnalyticsEvent(event: AnalyticsEvent): Promise<void> {
    await putItem(STORES.analytics, event);
  },

  // Settings & Active Workspace
  async getSettings(): Promise<AppSettings> {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORES.meta, 'readonly');
      const req = tx.objectStore(STORES.meta).get('settings');
      req.onsuccess = () => {
        const val = req.result?.value;
        resolve(val ? { ...DEFAULT_SETTINGS, ...val } : DEFAULT_SETTINGS);
      };
      req.onerror = () => resolve(DEFAULT_SETTINGS);
    });
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    await putItem(STORES.meta, { key: 'settings', value: settings });
  },

  async getActiveWorkspaceId(): Promise<string | null> {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORES.meta, 'readonly');
      const req = tx.objectStore(STORES.meta).get('activeWorkspaceId');
      req.onsuccess = () => resolve(req.result?.value ?? null);
      req.onerror = () => resolve(null);
    });
  },

  async saveActiveWorkspaceId(id: string): Promise<void> {
    await putItem(STORES.meta, { key: 'activeWorkspaceId', value: id });
  },

  async clearAllLocalData(): Promise<void> {
    const db = await openDatabase();
    const storeNames = Object.values(STORES);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
