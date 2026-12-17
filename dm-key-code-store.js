// DM 復号用キャッシュの保存先。ページと Service Worker の両方から使う。
// 残すのは非抽出可能の導出鍵と会話鍵だけ。6桁のコードはここに置かない。
// プッシュ通知の宛先照合に使う現アカウントの記録も同じ DB に置く。
(function () {
    const DB_NAME = 'nyaitter-dm-key-code';
    const DB_VERSION = 2;
    const STORES = ['derived', 'conversationKeys', 'meta'];
    let dbPromise = null;

    function openDb() {
        if (!dbPromise) {
            dbPromise = new Promise((resolve, reject) => {
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = () => {
                    for (const name of STORES) {
                        if (!request.result.objectStoreNames.contains(name)) {
                            request.result.createObjectStore(name);
                        }
                    }
                    if (request.result.objectStoreNames.contains('codes')) {
                        request.result.deleteObjectStore('codes');
                    }
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            dbPromise.catch(() => { dbPromise = null; });
        }
        return dbPromise;
    }

    async function transact(storeName, mode, run) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, mode);
            const request = run(tx.objectStore(storeName));
            tx.oncomplete = () => resolve(request?.result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    const get = (storeName, key) => transact(storeName, 'readonly', (store) => store.get(key));
    const put = (storeName, key, value) => transact(storeName, 'readwrite', (store) => store.put(value, key));
    const remove = (storeName, key) => transact(storeName, 'readwrite', (store) => store.delete(key));

    async function removeByPrefix(storeName, prefix) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const request = tx.objectStore(storeName).openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) return;
                if (String(cursor.key).startsWith(prefix)) cursor.delete();
                cursor.continue();
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    const userKey = (userId) => String(Number(userId));

    async function clearCaches(userId) {
        await Promise.all([
            remove('derived', userKey(userId)),
            removeByPrefix('conversationKeys', `${userKey(userId)}:`),
        ]);
    }

    globalThis.NyaitterDmKeyCodeStore = {
        async saveDerivedKey(userId, version, key) {
            const previous = await get('derived', userKey(userId)).catch(() => null);
            await put('derived', userKey(userId), { version: Number(version || 0), key });
            // 版が変わったら、古い版で作った会話鍵は使わない。
            if (previous && Number(previous.version || 0) !== Number(version || 0)) {
                await removeByPrefix('conversationKeys', `${userKey(userId)}:`).catch(() => {});
            }
        },
        async readDerivedKey(userId, version) {
            const record = await get('derived', userKey(userId)).catch(() => null);
            return record && Number(record.version || 0) === Number(version || 0)
                ? record.key
                : null;
        },
        async saveConversationKey(userId, version, dmId, kv, key) {
            await put('conversationKeys', `${userKey(userId)}:${dmId}:${kv}`, {
                version: Number(version || 0),
                key,
            });
        },
        async readConversationKey(userId, version, dmId, kv) {
            const record = await get(
                'conversationKeys',
                `${userKey(userId)}:${dmId}:${kv}`,
            ).catch(() => null);
            return record && Number(record.version || 0) === Number(version || 0)
                ? record.key
                : null;
        },
        clearCaches,
        // プッシュ通知の宛先照合用の現アカウント。未記録は undefined、
        // ログアウト済みは null、利用中は利用者 ID を返す。
        async setCurrentUserId(userId) {
            await put('meta', 'currentUserId', {
                value: userId == null ? null : Number(userId),
            });
        },
        async getCurrentUserId() {
            const record = await get('meta', 'currentUserId').catch(() => null);
            if (!record || !Object.hasOwn(record, 'value')) return undefined;
            return record.value;
        },
        // 表示しなかったプッシュ通知の直近1件。照合の結果だけを残す。
        async recordDroppedPush(entry) {
            await put('meta', 'lastDroppedPush', {
                reason: String(entry?.reason || 'unknown'),
                userId: entry?.userId == null ? null : Number(entry.userId),
                at: Date.now(),
            });
        },
        async getLastDroppedPush() {
            return get('meta', 'lastDroppedPush').catch(() => null);
        },
    };
})();
