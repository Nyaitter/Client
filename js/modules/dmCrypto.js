import { getCurrentUser } from '../state.js';

// キーコードで包んだ秘密鍵をサーバーに置き、端末ではコードを保持する。
// 会話鍵はチャンネルごとに版を持ち、メンバーごとに包んでサーバーに置く。

// Argon2id は WebCrypto に無く、取り込めるライブラリも無いため高反復の PBKDF2 を使う。
// 導出パラメータは保存物に含めるので、将来の方式へ移せる。
const KDF_PARAMS = { algorithm: 'PBKDF2-HMAC-SHA256', iterations: 1200000 };
const CODE_STORAGE_PREFIX = 'nyaitter_dm_key_code_';

// userId -> { privateKey, publicKey }
const identityKeys = new Map();
// `${dmId}:${version}` -> CryptoKey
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

function storedCode(userId) {
    try {
        const record = JSON.parse(localStorage.getItem(`${CODE_STORAGE_PREFIX}${userId}`) || 'null');
        if (!/^[0-9]{6}$/.test(record?.code || '')) return null;
        return { code: record.code, version: Number(record.version || 0) };
    } catch (_) {
        return null;
    }
}

function storeCode(userId, code, version = 0) {
    try {
        if (code) {
            localStorage.setItem(
                `${CODE_STORAGE_PREFIX}${userId}`,
                JSON.stringify({ code, version: Number(version || 0) }),
            );
        } else {
            localStorage.removeItem(`${CODE_STORAGE_PREFIX}${userId}`);
        }
    } catch (_) {}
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
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        proofKey,
        dmE2EBase64urlToBytes(answer),
    ));
    const bytes = new Uint8Array(iv.length + cipher.length);
    bytes.set(iv, 0);
    bytes.set(cipher, iv.length);
    return dmE2EBytesToBase64url(bytes);
}

async function buildKeyMaterial(keyPair, code, answer) {
    const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
    const { wrapKey, proofKey } = await deriveCodeKeys(code, saltBytes, KDF_PARAMS);
    const pkcs8 = await window.crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const wrapped = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        wrapKey,
        pkcs8,
    ));
    const wrappedBytes = new Uint8Array(iv.length + wrapped.length);
    wrappedBytes.set(iv, 0);
    wrappedBytes.set(wrapped, iv.length);

    return {
        public_key: await exportPublicKey(keyPair.publicKey),
        wrapped_private_key: dmE2EBytesToBase64url(wrappedBytes),
        salt: dmE2EBytesToBase64url(saltBytes),
        challenge: await encryptChallengeAnswer(proofKey, answer),
        kdf_params: KDF_PARAMS,
    };
}

async function unwrapIdentityKey(wrappedPrivateKey, code, salt, kdfParams, derivedWrapKey = null) {
    const wrapKey = derivedWrapKey || (await deriveCodeKeys(
        code,
        dmE2EBase64urlToBytes(salt),
        kdfParams,
    )).wrapKey;
    const wrappedBytes = dmE2EBase64urlToBytes(wrappedPrivateKey);
    const pkcs8 = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: wrappedBytes.slice(0, 12) },
        wrapKey,
        wrappedBytes.slice(12).buffer,
    );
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
    for (let attempt = 0; attempt < 4; attempt += 1) {
        let challenge;
        try {
            challenge = await dmApi().getKeyChallenge();
        } catch (error) {
            if (error?.data?.locked) error.locked = true;
            if (error?.data?.configured === false) error.code = 'not-configured';
            if (error?.data?.code === 'challenge-rotated' && attempt < 3) {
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
            const challengeBytes = dmE2EBase64urlToBytes(challenge.challenge);
            const plain = await window.crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: challengeBytes.slice(0, 12) },
                proofKey,
                challengeBytes.slice(12).buffer,
            );
            answer = dmE2EBytesToBase64url(new Uint8Array(plain));
        } catch (_) {
            // 開けない場合は不正な正解を送り、失敗として数えてもらう
            answer = dmE2EBytesToBase64url(window.crypto.getRandomValues(new Uint8Array(32)));
        }
        let proved;
        try {
            proved = await dmApi().proveKey(answer);
        } catch (error) {
            if (error?.data?.locked) error.locked = true;
            if (error?.data?.code === 'challenge-rotated' && attempt < 3) continue;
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
        const privateKey = await unwrapIdentityKey(
            material.wrapped_private_key,
            code,
            material.salt,
            material.kdf_params,
            sameDerivation ? wrapKey : null,
        );
        rememberIdentity(userId, privateKey, material.public_key, proved?.version ?? material.version);
        storeCode(userId, code, proved?.version ?? material.version);
        return;
    }
    throw new Error('key proof did not settle');
}

// 'ready' | 'setup' | 'unlock' | 'locked' | 'unavailable'
export async function getDmKeyState(userId) {
    if (!supportsDmE2E() || userId == null) return 'unavailable';
    if (typeof dmApi()?.getKeyMaterial !== 'function') {
        throw new Error('dm key api is not available');
    }
    let material;
    try {
        material = await dmApi().getKeyMaterial();
    } catch (error) {
        // 無効化中と、証明の対象外のトークンでは通常の画面へ進む
        if (error?.status === 410 || error?.status === 403) return 'unavailable';
        throw error;
    }
    const version = Number(material?.version || 0);
    if (!material?.configured) {
        identityKeys.delete(Number(userId));
        return 'setup';
    }
    // 証明はセッション単位で、別端末での変更や再ログインで無効になる。
    // 手元の鍵だけでは使える状態とみなさず、毎回サーバーの状態と突き合わせる。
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
                return 'ready';
            } catch (_) {
                storeCode(userId, null);
            }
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
    const result = await dmApi().setupKey(material);
    rememberIdentity(userId, keyPair.privateKey, material.public_key, result?.version);
    storeCode(userId, code, result?.version);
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
}

export async function resetDmKeyCode(userId, code) {
    const keyPair = await generateIdentityKeyPair();
    const { answer } = await dmApi().issueKeyAnswer();
    const material = await buildKeyMaterial(keyPair, code, answer);
    const result = await dmApi().resetKey(material);
    rememberIdentity(userId, keyPair.privateKey, material.public_key, result?.version);
    storeCode(userId, code, result?.version);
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
        const error = new Error('public keys are not available');
        error.code = 'dm-key-blocked';
        throw error;
    }
    for (const userId of memberIds) {
        const value = data?.keys?.[String(userId)];
        if (!value) {
            result.set(Number(userId), null);
            continue;
        }
        const key = await importPublicKey(value).catch(() => null);
        if (!key) {
            const error = new Error('public keys are not available');
            error.code = 'dm-key-blocked';
            throw error;
        }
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
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const wrapped = new Uint8Array(await window.crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            wrapKey,
            rawKey,
        ));
        const bytes = new Uint8Array(iv.length + wrapped.length);
        bytes.set(iv, 0);
        bytes.set(wrapped, iv.length);
        entries.push({
            user_id: Number(userId),
            wrapped_key: dmE2EBytesToBase64url(bytes),
            wrapper_public_key: identity.publicKey,
            recipient_public_key: peer.raw,
        });
    }
    return entries;
}

async function unwrapConversationKey(entry, identity) {
    const wrapperPublicKey = await importPublicKey(entry.wrapper_public_key);
    const wrapKey = await deriveWrapKey(identity.privateKey, wrapperPublicKey);
    const bytes = dmE2EBase64urlToBytes(entry.wrapped_key);
    const rawKey = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        wrapKey,
        bytes.slice(12).buffer,
    );
    return rawKey;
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
            const rawKey = window.crypto.getRandomValues(new Uint8Array(32));
            const entries = await wrapConversationKey(rawKey, members, publicKeys, identity);
            await dmApi().setConversationKeys(dmId, { version: 1, entries });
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
            const rawKey = window.crypto.getRandomValues(new Uint8Array(32));
            const entries = await wrapConversationKey(rawKey, members, publicKeys, identity);
            await dmApi().setConversationKeys(dmId, { version: currentVersion + 1, entries });
            continue;
        }

        // 加入したメンバーへ、過去の版も含めて包んで渡す。
        // 鍵をリセットしたメンバーへは過去の版を渡さない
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
            if (!have.has(Number(currentUser.id))) continue;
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
        if (backfilled) continue;

        if (!state.mine) return { blocked: true };
        const cacheKey = `${dmId}:${currentVersion}`;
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
    if (conversationKey.blocked) {
        const error = new Error('conversation key is not available');
        error.code = 'dm-key-blocked';
        throw error;
    }
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        conversationKey.key,
        new TextEncoder().encode(plaintext),
    );
    return {
        v: 2,
        kv: conversationKey.version,
        iv: dmE2EBytesToBase64url(iv),
        data: dmE2EBytesToBase64url(new Uint8Array(ciphertext)),
    };
}

async function conversationKeyByVersion(dmId, version) {
    const currentUser = getCurrentUser();
    const identity = currentUser ? identityKeys.get(Number(currentUser.id)) : null;
    if (!identity || dmId == null) return null;
    const cacheKey = `${dmId}:${version}`;
    const cached = cachedConversationKey(cacheKey);
    if (cached) return cached;
    // 同じ版のメッセージをまとめて開くとき、鍵の取得は1回にまとめる。
    let request = conversationKeyRequests.get(cacheKey);
    if (!request) {
        request = (async () => {
            const entry = await dmApi().getConversationKey(dmId, version);
            const rawKey = await unwrapConversationKey(entry, identity);
            const key = await importConversationKey(rawKey);
            rememberConversationKey(cacheKey, key);
            return key;
        })();
        conversationKeyRequests.set(cacheKey, request);
        const settle = () => {
            if (conversationKeyRequests.get(cacheKey) === request) {
                conversationKeyRequests.delete(cacheKey);
            }
        };
        request.then(settle, settle);
    }
    return request;
}

export async function dmE2EDecryptMessage(dmId, message, currentUserId) {
    if (!supportsDmE2E() || !message || typeof message !== 'object') return null;
    const e2e = message.e2e;
    if (!e2e || typeof e2e !== 'object' || e2e.v !== 2) return null;
    if (!identityKeys.has(Number(currentUserId)) || dmId == null) return null;
    try {
        const key = await conversationKeyByVersion(dmId, e2e.kv);
        if (!key) return null;
        const plaintext = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: dmE2EBase64urlToBytes(e2e.iv) },
            key,
            dmE2EBase64urlToBytes(e2e.data).buffer,
        );
        return new TextDecoder().decode(plaintext);
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// 暗号化添付 (.nye)
// 先頭に版と会話鍵の版、続いて会話鍵で暗号化したメタデータ、
// 会話鍵で包んだファイル鍵、ファイル鍵で暗号化した内容を置く。
// メタデータだけを先に開けてファイル名を表示し、内容は表示・
// ダウンロード時に開ける。
// ---------------------------------------------------------------------------

const NYE_VERSION = 1;
const NYE_HEAD_BYTES = 8192;
// attachment.id -> { meta, buffer }
const nyeMetaCache = new Map();
// attachment.id -> { blob, meta, url }
const nyeBlobCache = new Map();
const nyeMetaRequests = new Map();
const nyeBlobRequests = new Map();
const MAX_NYE_META_ENTRIES = 200;
const MAX_NYE_BLOB_ENTRIES = 30;
const MAX_NYE_BUFFER_BYTES = 32 * 1024 * 1024;
const MAX_NYE_BLOB_BYTES = 64 * 1024 * 1024;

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
    const metaIv = window.crypto.getRandomValues(new Uint8Array(12));
    const metaCipher = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: metaIv },
        ensured.key,
        new TextEncoder().encode(JSON.stringify(meta)),
    ));
    const wrapIv = window.crypto.getRandomValues(new Uint8Array(12));
    const wrappedFileKey = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: wrapIv },
        ensured.key,
        rawFileKey,
    ));
    const contentIv = window.crypto.getRandomValues(new Uint8Array(12));
    const contentCipher = new Uint8Array(await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: contentIv },
        fileKey,
        await file.arrayBuffer(),
    ));

    const header = new Uint8Array(24);
    header.set(new TextEncoder().encode('NYE'), 0);
    header[3] = NYE_VERSION;
    new DataView(header.buffer).setUint32(4, ensured.version);
    header.set(metaIv, 8);
    new DataView(header.buffer).setUint32(20, metaCipher.length);

    const container = new Blob(
        [header, metaCipher, wrapIv, wrappedFileKey, contentIv, contentCipher],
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

async function fetchNyeRange(attachmentId, end) {
    const url = globalThis.NyaitterClientConfig?.userFileUrl?.(attachmentId);
    if (!url) return null;
    try {
        const response = await fetch(url, { headers: { Range: `bytes=0-${end}` } });
        if (response.status !== 206 && response.status !== 200) return null;
        return {
            bytes: new Uint8Array(await response.arrayBuffer()),
            partial: response.status === 206,
        };
    } catch (_) {
        return null;
    }
}

async function fetchNyeFull(attachmentId) {
    const cached = nyeMetaCache.get(attachmentId);
    if (cached?.buffer) return cached.buffer;
    const downloadUrl = globalThis.NyaitterClientConfig?.userFileDownloadUrl?.(attachmentId);
    const fileUrl = globalThis.NyaitterClientConfig?.userFileUrl?.(attachmentId);
    for (const url of [downloadUrl, fileUrl]) {
        if (!url) continue;
        try {
            const response = await fetch(url);
            if (!response.ok) continue;
            const bytes = new Uint8Array(await response.arrayBuffer());
            storeNyeBuffer(attachmentId, bytes);
            return bytes;
        } catch (_) {}
    }
    return null;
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

function storeNyeBuffer(attachmentId, bytes) {
    const entry = nyeMetaCache.get(attachmentId) || {};
    entry.buffer = bytes;
    nyeMetaCache.delete(attachmentId);
    nyeMetaCache.set(attachmentId, entry);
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

export function seedDmAttachment(attachmentId, meta, originalFile) {
    if (!attachmentId) return;
    const cleanMeta = sanitizeAttachmentMeta(meta);
    nyeMetaCache.delete(attachmentId);
    nyeMetaCache.set(attachmentId, { meta: cleanMeta });
    if (originalFile) {
        const replaced = nyeBlobCache.get(attachmentId);
        if (replaced?.url) URL.revokeObjectURL(replaced.url);
        nyeBlobCache.delete(attachmentId);
        nyeBlobCache.set(attachmentId, {
            blob: originalFile,
            meta: cleanMeta,
            url: URL.createObjectURL(originalFile),
        });
    }
    trimNyeCaches();
}

async function decryptDmAttachmentMetaOnce(dmId, attachment) {
    const attachmentId = attachment?.id;
    if (!attachmentId || !attachment.e2e) return null;
    const cached = nyeMetaCache.get(attachmentId);
    if (cached?.meta) return cached.meta;
    try {
        let fetched = await fetchNyeRange(attachmentId, NYE_HEAD_BYTES - 1);
        if (fetched && !fetched.partial) storeNyeBuffer(attachmentId, fetched.bytes);
        let bytes = fetched?.bytes || await fetchNyeFull(attachmentId);
        if (!bytes) return null;
        let header = parseNyeHeader(bytes);
        if (!header) return null;
        if (bytes.length < header.metaEnd) {
            fetched = await fetchNyeRange(attachmentId, header.metaEnd - 1);
            bytes = fetched && fetched.bytes.length >= header.metaEnd
                ? fetched.bytes
                : await fetchNyeFull(attachmentId);
            if (!bytes) return null;
            header = parseNyeHeader(bytes);
            if (!header || bytes.length < header.metaEnd) return null;
        }
        if (header.kv !== attachment.e2e.kv) return null;
        const conversationKey = await conversationKeyByVersion(dmId, header.kv);
        if (!conversationKey) return null;
        const plain = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: header.metaIv },
            conversationKey,
            header.metaCipher.buffer.slice(
                header.metaCipher.byteOffset,
                header.metaCipher.byteOffset + header.metaCipher.byteLength,
            ),
        );
        const meta = sanitizeAttachmentMeta(JSON.parse(new TextDecoder().decode(plain)));
        if (!meta) return null;
        const entry = nyeMetaCache.get(attachmentId) || {};
        entry.meta = meta;
        nyeMetaCache.set(attachmentId, entry);
        trimNyeCaches();
        return meta;
    } catch (_) {
        return null;
    }
}

export async function decryptDmAttachmentMeta(dmId, attachment) {
    const attachmentId = attachment?.id;
    if (!attachmentId || !attachment.e2e) return null;
    const cached = nyeMetaCache.get(attachmentId);
    if (cached?.meta) return cached.meta;
    let request = nyeMetaRequests.get(attachmentId);
    if (!request) {
        request = decryptDmAttachmentMetaOnce(dmId, attachment);
        nyeMetaRequests.set(attachmentId, request);
        const settle = () => {
            if (nyeMetaRequests.get(attachmentId) === request) {
                nyeMetaRequests.delete(attachmentId);
            }
        };
        request.then(settle, settle);
    }
    return request;
}

async function decryptDmAttachmentOnce(dmId, attachment) {
    const attachmentId = attachment?.id;
    if (!attachmentId || !attachment.e2e) return null;
    const cached = nyeBlobCache.get(attachmentId);
    if (cached) return cached;
    try {
        const bytes = await fetchNyeFull(attachmentId);
        if (!bytes) return null;
        const header = parseNyeHeader(bytes);
        if (!header || header.kv !== attachment.e2e.kv) return null;
        if (bytes.length < header.contentStart + 16) return null;
        const meta = await decryptDmAttachmentMeta(dmId, attachment);
        if (!meta) return null;
        const conversationKey = await conversationKeyByVersion(dmId, header.kv);
        if (!conversationKey) return null;
        const wrapIv = bytes.slice(header.metaEnd, header.metaEnd + 12);
        const wrappedFileKey = bytes.slice(header.metaEnd + 12, header.metaEnd + 60);
        const rawFileKey = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: wrapIv },
            conversationKey,
            wrappedFileKey.buffer.slice(
                wrappedFileKey.byteOffset,
                wrappedFileKey.byteOffset + wrappedFileKey.byteLength,
            ),
        );
        const fileKey = await window.crypto.subtle.importKey(
            'raw',
            rawFileKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['decrypt'],
        );
        const contentIv = bytes.slice(header.metaEnd + 60, header.metaEnd + 72);
        const contentCipher = bytes.slice(header.contentStart);
        const plain = await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: contentIv },
            fileKey,
            contentCipher.buffer.slice(
                contentCipher.byteOffset,
                contentCipher.byteOffset + contentCipher.byteLength,
            ),
        );
        const blob = new Blob([plain], { type: meta.mime });
        const result = { blob, meta, url: URL.createObjectURL(blob) };
        nyeBlobCache.delete(attachmentId);
        nyeBlobCache.set(attachmentId, result);
        // 開けた内容を持つので、暗号化したままの控えは残さない。
        const metaEntry = nyeMetaCache.get(attachmentId);
        if (metaEntry) delete metaEntry.buffer;
        trimNyeCaches();
        return result;
    } catch (_) {
        return null;
    }
}

export async function decryptDmAttachment(dmId, attachment) {
    const attachmentId = attachment?.id;
    if (!attachmentId || !attachment.e2e) return null;
    const cached = nyeBlobCache.get(attachmentId);
    if (cached) return cached;
    let request = nyeBlobRequests.get(attachmentId);
    if (!request) {
        request = decryptDmAttachmentOnce(dmId, attachment);
        nyeBlobRequests.set(attachmentId, request);
        const settle = () => {
            if (nyeBlobRequests.get(attachmentId) === request) {
                nyeBlobRequests.delete(attachmentId);
            }
        };
        request.then(settle, settle);
    }
    return request;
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
