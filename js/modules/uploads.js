import { t } from './i18n.js';
import { withRequestTimeout } from '../utils/requestTimeout.js';

const UPLOAD_PREPARE_TIMEOUT_MS = 30000;

// アップロード本体の制限時間。細い回線でも送れるよう、ファイルサイズに応じて伸ばす。
function uploadPartTimeoutMs(file) {
    const size = Number(file?.size) || 0;
    return 60000 + Math.ceil(size / (100 * 1024)) * 1000;
}

export async function uploadFileViaEdgeFunction(file, { asUserId = null, replaceId = null } = {}) {
    const normalizedAsUserId = Number(asUserId);
    let prepareData = null;
    try {
        prepareData = await withRequestTimeout(UPLOAD_PREPARE_TIMEOUT_MS, (signal) =>
            globalThis.NyaitterClientInstance.uploads.prepare({
                fileName: file.name,
                contentType: file.type,
                ...(replaceId ? { replaceId } : {}),
                ...(Number.isInteger(normalizedAsUserId) && normalizedAsUserId > 0
                    ? { asUserId: normalizedAsUserId }
                    : {}),
            }, { signal }),
        );
    } catch (prepareError) {
        if (prepareError?.name === 'AbortError' || prepareError?.name === 'TimeoutError') throw prepareError;
        throw new Error(t('post.upload_prepare_failed', { message: prepareError.message }));
    }

    const uploadId = prepareData?.id || prepareData?.data?.id;
    if (!uploadId) {
        throw new Error(t('post.upload_id_failed'));
    }

    const responseData = await withRequestTimeout(uploadPartTimeoutMs(file), async (signal) => {
        const response = await globalThis.NyaitterClientInstance.uploads.uploadPartResponse(uploadId, file, {
            contentType: file.type || 'application/octet-stream',
            asUserId: normalizedAsUserId,
            signal,
        });
        const data = await response.json().catch((error) => {
            if (signal.aborted) throw signal.reason || error;
            return {};
        });
        if (!response.ok || data.error) {
            throw new Error(t('post.upload_failed', { message: data.error || `HTTP ${response.status}` }));
        }
        return data;
    });
    if (Number.isInteger(responseData.width) && responseData.width > 0
        && Number.isInteger(responseData.height) && responseData.height > 0) {
        file._attachWidth = responseData.width;
        file._attachHeight = responseData.height;
    }
    // 戻り値はファイルの保存先キー。アタッチメントIDとは別に保持する。
    return prepareData?.key || prepareData?.data?.key || uploadId;
}

export async function deleteFilesViaEdgeFunction(fileIds, { asUserId = null } = {}) {
    if (!fileIds || fileIds.length === 0) return;
    const normalizedAsUserId = Number(asUserId);
    try {
        await globalThis.NyaitterClientInstance.uploads.delete({
            fileIds,
            ...(Number.isInteger(normalizedAsUserId) && normalizedAsUserId > 0
                ? { asUserId: normalizedAsUserId }
                : {}),
        });
    } catch (error) {
        console.error('ファイルの削除に失敗しました:', error.message);
    }
}
