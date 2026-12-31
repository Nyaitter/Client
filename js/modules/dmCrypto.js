import { getCurrentUser } from '../state.js';
import '../../dm-key-code-store.js';

// キーコードで包んだ秘密鍵をサーバーに置き、端末ではコードを保持する。
// 会話鍵はチャンネルごとに版を持ち、メンバーごとに包んでサーバーに置く。

// Argon2id は WebCrypto に無く、取り込めるライブラリも無いため高反復の PBKDF2 を使う。
// 導出パラメータは保存物に含めるので、将来の方式へ移せる。
const KDF_PARAMS = { algorithm: 'PBKDF2-HMAC-SHA256', iterations: 1200000 };
const CODE_STORAGE_PREFIX = 'nyaitter_dm_key_code_';

// userId -> { privateKey, publicKey }
const identityKeys = new Map();
// [userId, dmId, version] -> CryptoKey
const conversationKeys = new Map();
const conversationKeyRequests = new Map();
const MAX_CONVERSATION_KEYS = 200;

// 落ちた鍵は次に必要になった時点で取り直す。
function rememberConversationKey(cacheKey, key) {
    conversationKeys.delete(cacheKey);
    conversationKeys.set(cacheKey, key);
    while (conversationKeys.size > MAX_CONVERSATION_KEYS) {
        conversationKeys.delete(conversationKeys.keys().next().value);
    }
}

function cachedConversationKey(cacheKey) {
    const key = conversationKeys.get(cacheKey);
    if (key) rememberConversationKey(cacheKey, key);
    return key;
}

function conversationCacheKey(userId, dmId, version) {
    return JSON.stringify([String(userId), String(dmId), Number(version)]);
}

export function supportsDmE2E() {
    return (
        typeof window.crypto?.subtle?.generateKey === 'function' &&
        typeof window.crypto?.subtle?.deriveKey === 'function' &&
        typeof window.crypto?.subtle?.deriveBits === 'function' &&
        typeof window.crypto?.subtle?.encrypt === 'function' &&
        typeof window.crypto?.subtle?.decrypt === 'function'
    );
}

export function dmE2EBytesToBase64url(bytes) {
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i += 1) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g, '');
}

export function dmE2EBase64urlToBytes(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const pad = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(pad);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function dmApi() {
    return globalThis.NyaitterClientInstance.dm;
}

function blockedError(message) {
    const error = new Error(message);
    error.code = 'dm-key-blocked';
    return error;
}

// AES-GCM の詰め方は iv の後ろに暗号文を置く形で統一する。
async function sealParts(key, plaintext) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintext,
    ));
    return { iv, cipher };
}

async function seal(key, plaintext) {
    const { iv, cipher } = await sealParts(key, plaintext);
    const bytes = new Uint8Array(iv.length + cipher.length);
    bytes.set(iv, 0);
    bytes.set(cipher, iv.length);
    return bytes;
}

async function openParts(key, iv, cipher) {
    return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
}

async function open(key, bytes) {
    return openParts(key, bytes.slice(0, 12), bytes.slice(12));
}

// 同じ対象への進行中リクエストは1つにまとめる。
function dedupeRequest(requests, key, create) {
    let request = requests.get(key);
    if (!request) {
        request = create();
        requests.set(key, request);
        const settle = () => {
            if (requests.get(key) === request) requests.delete(key);
        };
        request.then(settle, settle);
    }
    return request;
}

// userId -> { code, version }。6桁のコードはメモリにだけ置く。
// 以前の版で localStorage へ置いた分は、次に使うときに一度だけ読んで移す。
const memoryCodes = new Map();

function storedCode(userId) {
    const remembered = memoryCodes.get(Number(userId));
    if (remembered && /^[0-9]{6}$/.test(remembered.code || '')) return remembered;
    try {
        const record = JSON.parse(localStorage.getItem(`${CODE_STORAGE_PREFIX}${userId}`) || 'null');
        if (!/^[0-9]{6}$/.test(record?.code || '')) return null;
        return { code: record.code, version: Number(record.version || 0), legacy: true };
    } catch (_) {
        return null;
    }
}

function purgeLegacyCode(userId) {
    try {
        localStorage.removeItem(`${CODE_STORAGE_PREFIX}${userId}`);
    } catch (_) {}
}

// 6桁のコードをメモリに持っているか。導出鍵だけで開いた端末では false。
export function hasStoredDmKeyCode(userId) {
    return Boolean(storedCode(userId));
}

function storeCode(userId, code, version = 0) {
    if (code) {
        memoryCodes.set(Number(userId), { code, version: Number(version || 0) });
    } else {
        memoryCodes.delete(Number(userId));
    }
    // メモリへ移したあとは、以前の版の保存物は残さない。
    purgeLegacyCode(userId);
}

// 導出鍵を Service Worker へ渡す。同じ IndexedDB を直接書くのが確実な経路で、
// postMessage は Service Worker への通知を兼ねる。
async function handDerivedKeyToSw(userId, version, wrapKey) {
    const store = globalThis.NyaitterDmKeyCodeStore;
    try {
        await store?.saveDerivedKey(userId, version, wrapKey);
    } catch (_) {}
    try {
        // 未登録の端末では ready が解決されず、会話を開けなくなる。
        const registration = await navigator.serviceWorker?.getRegistration?.();
        registration?.active?.postMessage({
            type: 'nyaitter:dm-derived-key',
            userId: Number(userId),
            version: Number(version || 0),
            key: wrapKey,
        });
    } catch (_) {}
}

// プッシュ通知の宛先照合用に、現アカウントを Service Worker と共有する。
export async function setPushCurrentUser(userId) {
    try {
        await globalThis.NyaitterDmKeyCodeStore?.setCurrentUserId(userId);
    } catch (_) {}
}

// ログアウトしたアカウントのコードと復号用キャッシュを消す。
export async function clearDmKeyCode(userId) {
    identityKeys.delete(Number(userId));
    conversationKeys.clear();
    memoryCodes.delete(Number(userId));
    if (String(userId) === nyeViewerId) clearNyeCaches();
    purgeLegacyCode(userId);
    await globalThis.NyaitterDmKeyCodeStore?.clearCaches(userId).catch(() => {});
}

// アカウント切替で、前の利用者のメモリ内の秘密だけを消す。
// Service Worker の導出鍵は残し、戻ったときの通知復号を保つ。
export function clearDmKeyMemory(userId) {
    const id = Number(userId);
    identityKeys.delete(id);
    memoryCodes.delete(id);
    purgeLegacyCode(userId);
    for (const key of [...conversationKeys.keys()]) {
        try {
            if (Number(JSON.parse(key)[0]) === id) conversationKeys.delete(key);
        } catch (_) {}
    }
    if (String(userId) === nyeViewerId) clearNyeCaches();
}

async function deriveCodeKeys(code, saltBytes, kdfParams) {
    const baseKey = await window.crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(code),
        'PBKDF2',
        false,
        ['deriveBits'],
    );
    if (kdfParams?.algorithm !== 'PBKDF2-HMAC-SHA256'
        || !Number.isInteger(kdfParams.iterations)) {
        throw new Error('unsupported key derivation');
    }
    const bits = new Uint8Array(await window.crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: kdfParams.iterations },
        baseKey,
        512,
    ));
    const wrapKey = await window.crypto.subtle.importKey(
        'raw',
        bits.slice(0, 32),
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    );
    const proofKey = await window.crypto.subtle.importKey(
        'raw',
        bits.slice(32),
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    );
    return { wrapKey, proofKey };
}

async function generateIdentityKeyPair() {
    return window.crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveKey', 'deriveBits'],
    );
}

async function exportPublicKey(publicKey) {
    const spki = await window.crypto.subtle.exportKey('spki', publicKey);
    return dmE2EBytesToBase64url(new Uint8Array(spki));
}

async function importPublicKey(base64url) {
    return window.crypto.subtle.importKey(
        'spki',
        dmE2EBase64urlToBytes(base64url).buffer,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        [],
    );
}

async function encryptChallengeAnswer(proofKey, answer) {
    return dmE2EBytesToBase64url(await seal(proofKey, dmE2EBase64urlToBytes(answer)));
}

async function buildKeyMaterial(keyPair, code, answer) {
    const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
    const { wrapKey, proofKey } = await deriveCodeKeys(code, saltBytes, KDF_PARAMS);
    const pkcs8 = await window.crypto.subtle.exportKey('pkcs8', keyPair.privateKey);

    return {
        public_key: await exportPublicKey(keyPair.publicKey),
        wrapped_private_key: dmE2EBytesToBase64url(await seal(wrapKey, pkcs8)),
        salt: dmE2EBytesToBase64url(saltBytes),
        challenge: await encryptChallengeAnswer(proofKey, answer),
        kdf_params: KDF_PARAMS,
        wrapKey,
    };
}

async function unwrapIdentityKey(wrappedPrivateKey, code, salt, kdfParams, derivedWrapKey = null) {
    const wrapKey = derivedWrapKey || (await deriveCodeKeys(
        code,
        dmE2EBase64urlToBytes(salt),
        kdfParams,
    )).wrapKey;
    const pkcs8 = await open(wrapKey, dmE2EBase64urlToBytes(wrappedPrivateKey));
    return window.crypto.subtle.importKey(
        'pkcs8',
        pkcs8,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveKey', 'deriveBits'],
    );
}

function rememberIdentity(userId, privateKey, publicKey, version = 0) {
    identityKeys.set(Number(userId), { privateKey, publicKey, version: Number(version || 0) });
}

async function proveWithCode(userId, code) {
    const annotate = (error) => {
        if (error?.data?.locked) error.locked = true;
        return error;
    };
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const rotated = (error) => error?.data?.code === 'challenge-rotated' && attempt < 3;
        let challenge;
        try {
            challenge = await dmApi().getKeyChallenge();
        } catch (error) {
            annotate(error);
            if (error?.data?.configured === false) error.code = 'not-configured';
            if (rotated(error)) {
                await new Promise((resolve) => { setTimeout(resolve, 400); });
                continue;
            }
            throw error;
        }
        const { wrapKey, proofKey } = await deriveCodeKeys(
            code,
            dmE2EBase64urlToBytes(challenge.salt),
            challenge.kdf_params,
        );
        let answer;
        try {
            const plain = await open(proofKey, dmE2EBase64urlToBytes(challenge.challenge));
            answer = dmE2EBytesToBase64url(new Uint8Array(plain));
        } catch (_) {
            // 開けない場合は不正な正解を送り、失敗として数えてもらう
            answer = dmE2EBytesToBase64url(window.crypto.getRandomValues(new Uint8Array(32)));
        }
        let proved;
        try {
            proved = await dmApi().proveKey(answer);
        } catch (error) {
            annotate(error);
            if (rotated(error)) continue;
            throw error;
        }
        // 新しい正解を包んで差し替える
        const nextChallenge = await encryptChallengeAnswer(proofKey, proved.answer);
        await dmApi().rotateKeyChallenge(nextChallenge);
        const material = await dmApi().getKeyMaterial();
        // 塩と導出条件が同じなら、証明で導いた鍵をそのまま秘密鍵の開封にも使う。
        const sameDerivation = material.salt === challenge.salt
            && material.kdf_params?.algorithm === challenge.kdf_params?.algorithm
            && material.kdf_params?.iterations === challenge.kdf_params?.iterations;
        const version = Number(proved?.version ?? material.version ?? 0);
        const wrapKeyForSw = sameDerivation ? wrapKey : (await deriveCodeKeys(
            code,
            dmE2EBase64urlToBytes(material.salt),
            material.kdf_params,
        )).wrapKey;
        const privateKey = await unwrapIdentityKey(
            material.wrapped_private_key,
            code,
            material.salt,
            material.kdf_params,
            wrapKeyForSw,
        );
        rememberIdentity(userId, privateKey, material.public_key, version);
        storeCode(userId, code, version);
        await handDerivedKeyToSw(userId, version, wrapKeyForSw);
        return;
    }
    throw new Error('key proof did not settle');
}

// 'ready' | 'setup' | 'unlock' | 'locked' | 'unavailable'
// 例外は投げない。無効化中と証明の対象外のトークンは 'unavailable'、
// それ以外の失敗は記録して入力画面へ倒す。
export async function getDmKeyState(userId) {
    if (!supportsDmE2E() || userId == null) return 'unavailable';
    try {
        return await dmKeyState(userId);
    } catch (error) {
        if (error?.status === 410 || error?.status === 403) return 'unavailable';
        console.error('dm key state check failed', error);
        return 'unlock';
    }
}

async function dmKeyState(userId) {
    if (typeof dmApi()?.getKeyMaterial !== 'function') {
        throw new Error('dm key api is not available');
    }
    const material = await dmApi().getKeyMaterial();
    const version = Number(material?.version || 0);
    if (!material?.configured) {
        identityKeys.delete(Number(userId));
        return 'setup';
    }
    // 証明はセッション単位のため、毎回サーバーの状態と突き合わせる。
    const identity = identityKeys.get(Number(userId));
    if (identity && identity.version !== version) {
        identityKeys.delete(Number(userId));
    }
    const stored = storedCode(userId);
    if (stored && stored.version !== version) {
        // 別の端末で変更された保存コードは使わず、失敗にも数えない
        storeCode(userId, null);
    }
    if (material.proved) {
        if (identityKeys.has(Number(userId))) return 'ready';
        if (stored && stored.version === version && material.wrapped_private_key) {
            try {
                const privateKey = await unwrapIdentityKey(
                    material.wrapped_private_key,
                    stored.code,
                    material.salt,
                    material.kdf_params,
                );
                rememberIdentity(userId, privateKey, material.public_key, version);
                storeCode(userId, stored.code, version);
                const { wrapKey } = await deriveCodeKeys(
                    stored.code,
                    dmE2EBase64urlToBytes(material.salt),
                    material.kdf_params,
                );
                await handDerivedKeyToSw(userId, version, wrapKey);
                return 'ready';
            } catch (_) {
                storeCode(userId, null);
            }
        }
        // 入力済みのセッションでは、端末に残した導出鍵で秘密鍵を開き直す。
        if (material.wrapped_private_key) {
            try {
                const derivedWrapKey = await globalThis.NyaitterDmKeyCodeStore
                    ?.readDerivedKey(userId, version);
                if (derivedWrapKey) {
                    const privateKey = await unwrapIdentityKey(
                        material.wrapped_private_key,
                        null,
                        material.salt,
                        material.kdf_params,
                        derivedWrapKey,
                    );
                    rememberIdentity(userId, privateKey, material.public_key, version);
                    return 'ready';
                }
            } catch (_) {}
        }
        return 'unlock';
    }
    if (stored && stored.version === version) {
        try {
            await proveWithCode(userId, stored.code);
            return 'ready';
        } catch (error) {
            if (error?.locked) return 'locked';
            storeCode(userId, null);
        }
    }
    try {
        await dmApi().getKeyChallenge();
    } catch (error) {
        if (error?.data?.locked) return 'locked';
    }
    return 'unlock';
}

export async function setupDmKeyCode(userId, code) {
    const keyPair = await generateIdentityKeyPair();
    const { answer } = await dmApi().issueKeyAnswer();
    const material = await buildKeyMaterial(keyPair, code, answer);
    const { wrapKey, ...keyMaterial } = material;
    const result = await dmApi().setupKey(keyMaterial);
    rememberIdentity(userId, keyPair.privateKey, material.public_key, result?.version);
    storeCode(userId, code, result?.version);
    await handDerivedKeyToSw(userId, result?.version, wrapKey);
}

export async function unlockDmKeyCode(userId, code) {
    await proveWithCode(userId, code);
}

export async function changeDmKeyCode(userId, newCode) {
    const identity = identityKeys.get(Number(userId));
    if (!identity || !storedCode(userId)) {
        throw new Error('key code is not entered on this device');
    }
    const { answer } = await dmApi().issueKeyAnswer();
    const material = await buildKeyMaterial(
        { privateKey: identity.privateKey, publicKey: await importPublicKey(identity.publicKey) },
        newCode,
        answer,
    );
    const result = await dmApi().changeKey({
        wrapped_private_key: material.wrapped_private_key,
        salt: material.salt,
        challenge: material.challenge,
        kdf_params: material.kdf_params,
    });
    identity.version = Number(result?.version || 0);
    storeCode(userId, newCode, result?.version);
    await handDerivedKeyToSw(userId, result?.version, material.wrapKey);
}

export async function resetDmKeyCode(userId, code) {
    const keyPair = await generateIdentityKeyPair();
    const { answer } = await dmApi().issueKeyAnswer();
    const material = await buildKeyMaterial(keyPair, code, answer);
    const { wrapKey, ...keyMaterial } = material;
    const result = await dmApi().resetKey(keyMaterial);
    rememberIdentity(userId, keyPair.privateKey, material.public_key, result?.version);
    storeCode(userId, code, result?.version);
    await handDerivedKeyToSw(userId, result?.version, wrapKey);
    conversationKeys.clear();
    conversationKeyRequests.clear();
}

// 取得の失敗は未設定と区別する。失敗を未設定として扱うと平文へ倒れてしまう
async function fetchPublicKeys(memberIds) {
    const result = new Map();
    let data;
    try {
        data = await dmApi().getKeys(memberIds);
    } catch (_) {
        throw blockedError('public keys are not available');
    }
    for (const userId of memberIds) {
        const value = data?.keys?.[String(userId)];
        if (!value) {
            result.set(Number(userId), null);
            continue;
        }
        const key = await importPublicKey(value).catch(() => null);
        if (!key) throw blockedError('public keys are not available');
        result.set(Number(userId), { key, raw: value });
    }
    return result;
}

async function deriveWrapKey(privateKey, peerPublicKey) {
    return window.crypto.subtle.deriveKey(
        { name: 'ECDH', public: peerPublicKey },
        privateKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    );
}

async function wrapConversationKey(rawKey, memberIds, publicKeys, identity) {
    const entries = [];
    for (const userId of memberIds) {
        const peer = publicKeys.get(Number(userId));
        if (!peer) continue;
        const wrapKey = await deriveWrapKey(identity.privateKey, peer.key);
        entries.push({
            user_id: Number(userId),
            wrapped_key: dmE2EBytesToBase64url(await seal(wrapKey, rawKey)),
            wrapper_public_key: identity.publicKey,
            recipient_public_key: peer.raw,
        });
    }
    return entries;
}

async function unwrapConversationKey(entry, identity) {
    const wrapperPublicKey = await importPublicKey(entry.wrapper_public_key);
    const wrapKey = await deriveWrapKey(identity.privateKey, wrapperPublicKey);
    return open(wrapKey, dmE2EBase64urlToBytes(entry.wrapped_key));
}

async function importConversationKey(rawKey) {
    return window.crypto.subtle.importKey(
        'raw',
        rawKey,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt'],
    );
}

async function rotateConversationKey(dmId, version, members, publicKeys, identity) {
    const rawKey = window.crypto.getRandomValues(new Uint8Array(32));
    const entries = await wrapConversationKey(rawKey, members, publicKeys, identity);
    await dmApi().setConversationKeys(dmId, { version, entries });
}

// 加入したメンバーへ、過去の版も含めて包んで渡す。
// 鍵をリセットしたメンバーへは過去の版を渡さない。
async function backfillConversationKeys(dmId, state, versions, currentVersion, members, publicKeys, identity, currentUserId) {
    const resetUserIds = new Set();
    for (const versionEntry of versions) {
        for (const member of versionEntry.members || []) {
            const userId = Number(member.user_id);
            if (members.includes(userId)
                && member.recipient_public_key !== publicKeys.get(userId)?.raw) {
                resetUserIds.add(userId);
            }
        }
    }
    let backfilled = false;
    for (const versionEntry of versions) {
        const have = new Set((versionEntry.members || []).map((member) => Number(member.user_id)));
        const missing = members.filter(
            (userId) => !have.has(userId) && !resetUserIds.has(userId),
        );
        if (missing.length === 0) continue;
        if (!have.has(Number(currentUserId))) continue;
        const mine = versionEntry.version === currentVersion
            ? state.mine
            : await dmApi().getConversationKey(dmId, versionEntry.version).catch(() => null);
        if (!mine) continue;
        const rawKey = await unwrapConversationKey(mine, identity).catch(() => null);
        if (!rawKey) continue;
        const entries = await wrapConversationKey(
            new Uint8Array(rawKey),
            missing,
            publicKeys,
            identity,
        );
        if (entries.length === 0) continue;
        await dmApi().setConversationKeys(dmId, { version: versionEntry.version, entries });
        backfilled = true;
    }
    return backfilled;
}

// 会話鍵を用意する。暗号化できない場合は null、自分の分が無くて送れない場合は { blocked: true }
export async function ensureConversationKey(dmId, memberIds) {
    const currentUser = getCurrentUser();
    if (!currentUser || !supportsDmE2E()) return null;
    const identity = identityKeys.get(Number(currentUser.id));
    if (!identity) return null;
    const members = [...new Set(memberIds.map(Number))];
    const publicKeys = await fetchPublicKeys(members);
    if (members.some((userId) => !publicKeys.get(userId))) return null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
        const state = await dmApi().getConversationKeys(dmId);
        const currentVersion = Number(state?.current_version || 0);
        const versions = Array.isArray(state?.versions) ? state.versions : [];

        if (currentVersion === 0) {
            await rotateConversationKey(dmId, 1, members, publicKeys, identity);
            continue;
        }

        const current = versions.find((entry) => entry.version === currentVersion);
        const currentMembers = current?.members || [];
        const departed = currentMembers.some(
            (member) => !members.includes(Number(member.user_id)),
        );
        // 鍵をリセットしたメンバー向けの分は古い公開鍵宛てになる。回転して新しい分を渡す
        const stale = currentMembers.some((member) => {
            const userId = Number(member.user_id);
            return members.includes(userId)
                && member.recipient_public_key !== publicKeys.get(userId)?.raw;
        });
        if (departed || stale) {
            await rotateConversationKey(dmId, currentVersion + 1, members, publicKeys, identity);
            continue;
        }

        const backfilled = await backfillConversationKeys(
            dmId, state, versions, currentVersion, members, publicKeys, identity, currentUser.id,
        );
        if (backfilled) continue;

        if (!state.mine) return { blocked: true };
        const cacheKey = conversationCacheKey(currentUser.id, dmId, currentVersion);
        let key = cachedConversationKey(cacheKey);
        if (!key) {
            const rawKey = await unwrapConversationKey(state.mine, identity).catch(() => null);
            if (!rawKey) return { blocked: true };
            key = await importConversationKey(rawKey);
            rememberConversationKey(cacheKey, key);
        }
        return { version: currentVersion, key };
    }
    return { blocked: true };
}

export async function dmE2EEncryptContent(dmId, plaintext, memberIds, ensured = null) {
    const conversationKey = ensured || await ensureConversationKey(dmId, memberIds);
    if (!conversationKey) return null;
    if (conversationKey.blocked) throw blockedError('conversation key is not available');
    const { iv, cipher } = await sealParts(
        conversationKey.key,
        new TextEncoder().encode(plaintext),
    );
    return {
        v: 2,
        kv: conversationKey.version,
        iv: dmE2EBytesToBase64url(iv),
        data: dmE2EBytesToBase64url(cipher),
    };
}

async function conversationKeyByVersion(dmId, version) {
    const currentUser = getCurrentUser();
    const identity = currentUser ? identityKeys.get(Number(currentUser.id)) : null;
    if (!identity || dmId == null) return null;
    const cacheKey = conversationCacheKey(currentUser.id, dmId, version);
    const cached = cachedConversationKey(cacheKey);
    if (cached) return cached;
    return dedupeRequest(conversationKeyRequests, cacheKey, async () => {
        const entry = await dmApi().getConversationKey(dmId, version);
        const rawKey = await unwrapConversationKey(entry, identity);
        const key = await importConversationKey(rawKey);
        rememberConversationKey(cacheKey, key);
        return key;
    });
}

// A live draft may use only an existing conversation key, never create/rotate one.
export async function prepareDmTypingEncryption(dmId) {
    const owner = getCurrentUser()?.id;
    const instance = globalThis.NyaitterClientInstance;
    const current = () => owner != null && getCurrentUser()?.id === owner && globalThis.NyaitterClientInstance === instance;
    if (!current() || !supportsDmE2E()) return null;
    const state = await dmApi().getConversationKeys(dmId);
    const version = Number(state?.current_version);
    if (!current() || !Number.isInteger(version) || version < 1 || !state?.mine) return null;
    const key = await conversationKeyByVersion(dmId, version);
    return current() && key ? { version, key } : null;
}

export async function dmE2EDecryptMessage(dmId, message, currentUserId) {
    if (!supportsDmE2E() || !message || typeof message !== 'object') return null;
    const e2e = message.e2e;
    if (!e2e || typeof e2e !== 'object' || e2e.v !== 2) return null;
    if (!identityKeys.has(Number(currentUserId)) || dmId == null) return null;
    try {
        const key = await conversationKeyByVersion(dmId, e2e.kv);
        if (!key) return null;
        const plaintext = await openParts(
            key,
            dmE2EBase64urlToBytes(e2e.iv),
            dmE2EBase64urlToBytes(e2e.data),
        );
        return new TextDecoder().decode(plaintext);
    } catch (_) {
        return null;
    }
}

// 暗号化添付 (.nye): ヘッダ、メタデータ、包んだファイル鍵、内容の順に置く。

const NYE_VERSION = 1;
const NYE_HEAD_BYTES = 8192;
const nyeMetaCache = new Map();
const nyeBlobCache = new Map();
const nyeMetaRequests = new Map();
const nyeBlobRequests = new Map();
const MAX_NYE_META_ENTRIES = 200;
const MAX_NYE_BLOB_ENTRIES = 30;
const MAX_NYE_BUFFER_BYTES = 32 * 1024 * 1024;
const MAX_NYE_BLOB_BYTES = 64 * 1024 * 1024;
let nyeViewerId = String(getCurrentUser()?.id ?? '');
let nyeController = new AbortController();

function clearNyeCaches() {
    nyeController.abort();
    nyeController = new AbortController();
    for (const entry of nyeBlobCache.values()) URL.revokeObjectURL(entry.url);
    nyeMetaCache.clear();
    nyeBlobCache.clear();
    nyeMetaRequests.clear();
    nyeBlobRequests.clear();
}

globalThis.document?.addEventListener('current-user-change', () => {
    const viewer = String(getCurrentUser()?.id ?? '');
    if (nyeViewerId === viewer) return;
    nyeViewerId = viewer;
    clearNyeCaches();
});

function nyeCacheKey(dmId, attachment) {
    if (!nyeViewerId || dmId == null || !attachment?.id || !attachment.e2e) return null;
    return JSON.stringify([String(dmId), String(attachment.id), Number(attachment.e2e.kv)]);
}

function attachmentKind(mime) {
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return 'file';
}

async function imageDimensions(file) {
    try {
        const bitmap = await createImageBitmap(file);
        const dimensions = { width: bitmap.width, height: bitmap.height };
        bitmap.close?.();
        return dimensions;
    } catch (_) {
        return {};
    }
}

function randomHex(bytes) {
    return [...window.crypto.getRandomValues(new Uint8Array(bytes))]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}

export async function encryptDmAttachment(file, ensured) {
    const mime = file.type || 'application/octet-stream';
    const meta = {
        name: String(file.name || 'file').slice(0, 255),
        mime,
        size: file.size,
        kind: attachmentKind(mime),
        ...(mime.startsWith('image/') ? await imageDimensions(file) : {}),
    };
    const fileKey = await window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt'],
    );
    const rawFileKey = await window.crypto.subtle.exportKey('raw', fileKey);
    const metaSealed = await sealParts(
        ensured.key,
        new TextEncoder().encode(JSON.stringify(meta)),
    );
    const fileKeySealed = await sealParts(ensured.key, rawFileKey);
    const contentSealed = await sealParts(fileKey, await file.arrayBuffer());

    const header = new Uint8Array(24);
    header.set(new TextEncoder().encode('NYE'), 0);
    header[3] = NYE_VERSION;
    new DataView(header.buffer).setUint32(4, ensured.version);
    header.set(metaSealed.iv, 8);
    new DataView(header.buffer).setUint32(20, metaSealed.cipher.length);

    const container = new Blob(
        [header, metaSealed.cipher, fileKeySealed.iv, fileKeySealed.cipher,
            contentSealed.iv, contentSealed.cipher],
        { type: 'application/octet-stream' },
    );
    return {
        file: new File([container], `${randomHex(16)}.nye`, { type: 'application/octet-stream' }),
        meta,
    };
}

function parseNyeHeader(bytes) {
    if (bytes.length < 24) return null;
    if (new TextDecoder().decode(bytes.slice(0, 3)) !== 'NYE') return null;
    if (bytes[3] !== NYE_VERSION) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const kv = view.getUint32(4);
    const metaLen = view.getUint32(20);
    if (!Number.isInteger(kv) || kv < 1 || metaLen < 17 || metaLen > 65536) return null;
    const metaEnd = 24 + metaLen;
    return {
        kv,
        metaIv: bytes.slice(8, 20),
        metaCipher: bytes.slice(24, metaEnd),
        metaEnd,
        contentStart: metaEnd + 72,
    };
}

function fetchNyeFile(attachmentId, signal, headers) {
    const url = globalThis.NyaitterClientConfig?.attachmentFileUrl?.(attachmentId);
    if (!url) return null;
    return fetch(url, { headers, signal, credentials: 'include', cache: 'no-store' });
}

async function fetchNyeRange(attachmentId, end, signal) {
    const response = await fetchNyeFile(attachmentId, signal, { Range: `bytes=0-${end}` });
    if (!response || response.status === 416) return null;
    if (response.status !== 206 && response.status !== 200) throw new Error('Encrypted attachment unavailable');
    return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        partial: response.status === 206,
    };
}

async function fetchNyeFull(attachmentId, cacheKey, signal) {
    const cached = nyeMetaCache.get(cacheKey);
    if (cached?.buffer) return cached.buffer;
    const response = await fetchNyeFile(attachmentId, signal);
    if (response?.status !== 200) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (signal.aborted) return null;
    storeNyeBuffer(cacheKey, bytes);
    return bytes;
}

// 件数だけでなく保持するバイト数にも上限を置く。落ちた分は必要時に取り直す。
function trimNyeCaches() {
    let bufferBytes = 0;
    for (const entry of nyeMetaCache.values()) bufferBytes += entry.buffer?.byteLength || 0;
    for (const entry of nyeMetaCache.values()) {
        if (bufferBytes <= MAX_NYE_BUFFER_BYTES) break;
        if (!entry.buffer) continue;
        bufferBytes -= entry.buffer.byteLength;
        delete entry.buffer;
    }
    while (nyeMetaCache.size > MAX_NYE_META_ENTRIES) {
        nyeMetaCache.delete(nyeMetaCache.keys().next().value);
    }
    let blobBytes = 0;
    for (const entry of nyeBlobCache.values()) blobBytes += entry.blob?.size || 0;
    while (nyeBlobCache.size > 1
        && (nyeBlobCache.size > MAX_NYE_BLOB_ENTRIES || blobBytes > MAX_NYE_BLOB_BYTES)) {
        const oldest = nyeBlobCache.keys().next().value;
        const entry = nyeBlobCache.get(oldest);
        nyeBlobCache.delete(oldest);
        blobBytes -= entry?.blob?.size || 0;
        if (entry?.url) URL.revokeObjectURL(entry.url);
    }
}

function storeNyeBuffer(cacheKey, bytes) {
    const entry = nyeMetaCache.get(cacheKey) || {};
    entry.buffer = bytes;
    nyeMetaCache.delete(cacheKey);
    nyeMetaCache.set(cacheKey, entry);
    trimNyeCaches();
}

function sanitizeAttachmentMeta(meta) {
    if (!meta || typeof meta !== 'object') return null;
    const mime = typeof meta.mime === 'string' ? meta.mime.slice(0, 128) : 'application/octet-stream';
    return {
        name: String(meta.name || 'file').slice(0, 255),
        mime,
        size: Number.isFinite(meta.size) ? meta.size : 0,
        kind: ['image', 'video', 'audio', 'file'].includes(meta.kind) ? meta.kind : attachmentKind(mime),
        ...(Number.isInteger(meta.width) && meta.width > 0 ? { width: meta.width } : {}),
        ...(Number.isInteger(meta.height) && meta.height > 0 ? { height: meta.height } : {}),
    };
}

export function seedDmAttachment(dmId, attachment, meta, originalFile) {
    const cacheKey = nyeCacheKey(dmId, attachment);
    if (!cacheKey) return;
    const cleanMeta = sanitizeAttachmentMeta(meta);
    nyeMetaCache.delete(cacheKey);
    nyeMetaCache.set(cacheKey, { meta: cleanMeta });
    if (originalFile) {
        const replaced = nyeBlobCache.get(cacheKey);
        if (replaced?.url) URL.revokeObjectURL(replaced.url);
        nyeBlobCache.delete(cacheKey);
        nyeBlobCache.set(cacheKey, {
            blob: originalFile,
            meta: cleanMeta,
            url: URL.createObjectURL(originalFile),
        });
    }
    trimNyeCaches();
}

async function decryptDmAttachmentMetaOnce(dmId, attachment, cacheKey, signal) {
    const attachmentId = attachment.id;
    try {
        let bytes = nyeMetaCache.get(cacheKey)?.buffer;
        if (!bytes) {
            const fetched = await fetchNyeRange(attachmentId, NYE_HEAD_BYTES - 1, signal);
            if (signal.aborted) return null;
            if (fetched && !fetched.partial) storeNyeBuffer(cacheKey, fetched.bytes);
            bytes = fetched?.bytes || await fetchNyeFull(attachmentId, cacheKey, signal);
        }
        if (!bytes || signal.aborted) return null;
        let header = parseNyeHeader(bytes);
        if (!header) return null;
        if (bytes.length < header.metaEnd) {
            const fetched = await fetchNyeRange(attachmentId, header.metaEnd - 1, signal);
            bytes = fetched && fetched.bytes.length >= header.metaEnd
                ? fetched.bytes
                : await fetchNyeFull(attachmentId, cacheKey, signal);
            if (!bytes) return null;
            header = parseNyeHeader(bytes);
            if (!header || bytes.length < header.metaEnd) return null;
        }
        if (header.kv !== attachment.e2e.kv || signal.aborted) return null;
        const conversationKey = await conversationKeyByVersion(dmId, header.kv);
        if (!conversationKey) return null;
        const plain = await openParts(conversationKey, header.metaIv, header.metaCipher);
        const meta = sanitizeAttachmentMeta(JSON.parse(new TextDecoder().decode(plain)));
        if (!meta || signal.aborted) return null;
        const entry = nyeMetaCache.get(cacheKey) || {};
        entry.meta = meta;
        nyeMetaCache.set(cacheKey, entry);
        trimNyeCaches();
        return meta;
    } catch (_) {
        return null;
    }
}

export async function decryptDmAttachmentMeta(dmId, attachment) {
    const cacheKey = nyeCacheKey(dmId, attachment);
    if (!cacheKey) return null;
    const cached = nyeMetaCache.get(cacheKey);
    if (cached?.meta) return cached.meta;
    const signal = nyeController.signal;
    return dedupeRequest(
        nyeMetaRequests,
        cacheKey,
        () => decryptDmAttachmentMetaOnce(dmId, attachment, cacheKey, signal),
    );
}

async function decryptDmAttachmentOnce(dmId, attachment, cacheKey, signal) {
    try {
        const bytes = await fetchNyeFull(attachment.id, cacheKey, signal);
        if (!bytes || signal.aborted) return null;
        const header = parseNyeHeader(bytes);
        if (!header || header.kv !== attachment.e2e.kv) return null;
        if (bytes.length < header.contentStart + 16) return null;
        const meta = await decryptDmAttachmentMeta(dmId, attachment);
        if (!meta || signal.aborted) return null;
        const conversationKey = await conversationKeyByVersion(dmId, header.kv);
        if (!conversationKey) return null;
        const rawFileKey = await open(
            conversationKey,
            bytes.slice(header.metaEnd, header.metaEnd + 60),
        );
        const fileKey = await window.crypto.subtle.importKey(
            'raw',
            rawFileKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt'],
        );
        const plain = await open(fileKey, bytes.slice(header.metaEnd + 60));
        if (signal.aborted) return null;
        const blob = new Blob([plain], { type: meta.mime });
        const result = { blob, meta, url: URL.createObjectURL(blob) };
        nyeBlobCache.delete(cacheKey);
        nyeBlobCache.set(cacheKey, result);
        // 開けた内容を持つので、暗号化したままの控えは残さない。
        const metaEntry = nyeMetaCache.get(cacheKey);
        if (metaEntry) delete metaEntry.buffer;
        trimNyeCaches();
        return result;
    } catch (_) {
        return null;
    }
}

export async function decryptDmAttachment(dmId, attachment) {
    const cacheKey = nyeCacheKey(dmId, attachment);
    if (!cacheKey) return null;
    const cached = nyeBlobCache.get(cacheKey);
    if (cached) return cached;
    const signal = nyeController.signal;
    return dedupeRequest(
        nyeBlobRequests,
        cacheKey,
        () => decryptDmAttachmentOnce(dmId, attachment, cacheKey, signal),
    );
}

export async function downloadDmEncryptedAttachment(dmId, attachment) {
    const decrypted = await decryptDmAttachment(dmId, attachment);
    if (!decrypted) return false;
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = decrypted.url;
    a.download = decrypted.meta.name || 'file';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
}
