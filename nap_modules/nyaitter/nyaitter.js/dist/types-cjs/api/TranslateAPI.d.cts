/**
 * 翻訳API
 * テキストを指定した言語へ翻訳します。
 */
export declare class TranslateAPI {
    _client: import("../NyaitterClient.cjs").NyaitterClient;
    /** @param {import('../NyaitterClient.cjs').NyaitterClient} client */
    constructor(client: import('../NyaitterClient.cjs').NyaitterClient);
    /**
     * テキストを翻訳します。
     *
     * @param {object} params
     * @param {string} params.text - 翻訳するテキスト
     * @param {string} params.targetLanguage - 翻訳先の言語コード
     * @param {string} [params.sourceLanguage] - 翻訳元の言語コード。省略時は自動で判定されます
     * @returns {Promise<{ translated_text: string, source_language: string|null, target_language: string, cached: boolean }>}
     */
    translate({ text, targetLanguage, sourceLanguage }?: {
        text: string;
        targetLanguage: string;
        sourceLanguage?: string;
    }): Promise<{
        translated_text: string;
        source_language: string | null;
        target_language: string;
        cached: boolean;
    }>;
    /**
     * 複数のテキストをまとめて翻訳します。
     *
     * @param {object} params
     * @param {string[]} params.texts - 翻訳するテキストの配列
     * @param {string} params.targetLanguage - 翻訳先の言語コード
     * @param {string} [params.sourceLanguage] - 翻訳元の言語コード。省略時は自動で判定されます
     * @returns {Promise<{ translations: object[] }>}
     */
    translateMany({ texts, targetLanguage, sourceLanguage }?: {
        texts: string[];
        targetLanguage: string;
        sourceLanguage?: string;
    }): Promise<{
        translations: object[];
    }>;
}
