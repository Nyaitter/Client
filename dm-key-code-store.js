// キーコードと復号用キャッシュの保存先。ページと Service Worker の両方から使う。
// コードはユーザーごとに分け、導出鍵と会話鍵は素材の版が合うときだけ使う。
(function () {
    const DB_NAME = 'nyaitter-dm-key-code';
    const STORES = ['codes', 'derived', 'conversationKeys'];
    let dbPromise = null;

    function openDb() {
        if (!dbPromise) {
            dbPromise = new Promise((resolve, reject) => {
                const request = indexedDB.open(DB_NAME, 1);
                request.onupgradeneeded = () => {
                    for (const name of STORES) {
                        if (!request.result.objectStoreNames.contains(name)) {
                            request.result.createObjectStore(name);
                        }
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
        async saveCode(userId, code, version) {
            if (!/^[0-9]{6}$/.test(code || '')) return;
            const previous = await get('codes', userKey(userId)).catch(() => null);
            await put('codes', userKey(userId), { code, version: Number(version || 0) });
            // コードが変わったら、古いコードで作ったキャッシュは使わない。
            if (previous && (previous.code !== code
                || Number(previous.version || 0) !== Number(version || 0))) {
                await clearCaches(userId);
            }
        },
        async readCode(userId) {
            const record = await get('codes', userKey(userId)).catch(() => null);
            if (!/^[0-9]{6}$/.test(record?.code || '')) return null;
            return { code: record.code, version: Number(record.version || 0) };
        },
        async removeCode(userId) {
            await Promise.all([remove('codes', userKey(userId)), clearCaches(userId)]);
        },
        async saveDerivedKey(userId, version, key) {
            await put('derived', userKey(userId), { version: Number(version || 0), key });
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
    };
})();
