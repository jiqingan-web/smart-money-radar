// IndexedDB 键值存储：数据只保存在客户自己的浏览器里
const DB = 'smr-v1', ST = 'kv';
let dbp;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
export async function get(k, d) {
  try {
    const s = (await db()).transaction(ST).objectStore(ST);
    const v = await new Promise((res, rej) => { const q = s.get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    return v === undefined ? d : v;
  } catch (e) { console.warn('store.get', k, e); return d; }
}
export async function set(k, v) {
  try {
    const s = (await db()).transaction(ST, 'readwrite').objectStore(ST);
    await new Promise((res, rej) => { const q = s.put(v, k); q.onsuccess = res; q.onerror = () => rej(q.error); });
  } catch (e) { console.warn('store.set', k, e); }
}
export async function del(k) {
  try { (await db()).transaction(ST, 'readwrite').objectStore(ST).delete(k); } catch (e) { }
}
