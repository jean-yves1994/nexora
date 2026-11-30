const DB_NAME = "nexora-offline";
const DB_VERSION = 2;
const ORDER_STORE = "pending-orders";
const CATALOGUE_STORE = "catalogue";
const PAYMENT_STORE = "pending-payments";

export type OfflinePayment = {
  requestId: string;
  orderId: string;
  orderNumber: string;
  method: "cash" | "mtn_momo" | "airtel_money" | "card";
  amount: number;
  reference: string | null;
  createdAt: string;
  syncStatus: "pending" | "failed";
  lastError?: string;
};

export type OfflineOrder = {
  requestId: string;
  createdAt: string;
  customerName: string | null;
  notes: string | null;
  serviceType: "dine_in" | "takeaway" | "delivery" | "counter";
  tableId: string | null;
  items: { product_id: string; quantity: number; name: string; unit_price: number }[];
  total: number;
  printBar: boolean;
  syncStatus: "pending" | "syncing" | "failed";
  lastError?: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ORDER_STORE)) {
        const store = db.createObjectStore(ORDER_STORE, { keyPath: "requestId" });
        store.createIndex("createdAt", "createdAt");
      }
      if (!db.objectStoreNames.contains(PAYMENT_STORE)) {
        const store = db.createObjectStore(PAYMENT_STORE, { keyPath: "requestId" });
        store.createIndex("createdAt", "createdAt");
      }
      if (!db.objectStoreNames.contains(CATALOGUE_STORE)) {
        db.createObjectStore(CATALOGUE_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(storeName: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = run(tx.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => reject(tx.error);
  });
}

export const saveOfflinePayment = (payment: OfflinePayment) =>
  withStore(PAYMENT_STORE, "readwrite", (store) => store.put(payment));

export const listOfflinePayments = () =>
  withStore(PAYMENT_STORE, "readonly", (store) => store.getAll() as IDBRequest<OfflinePayment[]>);

export const removeOfflinePayment = (requestId: string) =>
  withStore(PAYMENT_STORE, "readwrite", (store) => store.delete(requestId));

export const updateOfflinePayment = (payment: OfflinePayment) =>
  withStore(PAYMENT_STORE, "readwrite", (store) => store.put(payment));

export const saveOfflineOrder = (order: OfflineOrder) =>
  withStore(ORDER_STORE, "readwrite", (store) => store.put(order));

export const listOfflineOrders = () =>
  withStore(ORDER_STORE, "readonly", (store) => store.getAll() as IDBRequest<OfflineOrder[]>);

export const removeOfflineOrder = (requestId: string) =>
  withStore(ORDER_STORE, "readwrite", (store) => store.delete(requestId));

export const cacheCatalogue = async (products: unknown, categories: unknown) => {
  await withStore(CATALOGUE_STORE, "readwrite", (store) => store.put({ key: "products", value: products, savedAt: new Date().toISOString() }));
  await withStore(CATALOGUE_STORE, "readwrite", (store) => store.put({ key: "categories", value: categories, savedAt: new Date().toISOString() }));
};

export async function readCatalogue<T>(): Promise<{ products: T[]; categories: {id:string;name:string}[] } | null> {
  const products = await withStore<any>(CATALOGUE_STORE, "readonly", (store) => store.get("products"));
  const categories = await withStore<any>(CATALOGUE_STORE, "readonly", (store) => store.get("categories"));
  if (!products || !categories) return null;
  return { products: products.value as T[], categories: categories.value as {id:string;name:string}[] };
}

export async function pendingOrderCount(): Promise<number> {
  return (await listOfflineOrders()).length;
}
