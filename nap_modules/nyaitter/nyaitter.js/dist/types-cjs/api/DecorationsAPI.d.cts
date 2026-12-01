/**
 * 装飾API
 * 本文を、指定した方向に合わせて装飾します。
 */
export declare class DecorationsAPI {
    _client: import("../NyaitterClient.cjs").NyaitterClient;
    /** @param {import('../NyaitterClient.cjs').NyaitterClient} client */
    constructor(client: import('../NyaitterClient.cjs').NyaitterClient);
    /**
     * 本文を装飾します。
     *
     * @param {object} params
     * @param {string} params.text - 装飾する本文
     * @param {string} params.direction - 調整方向
     * @param {{ name: string, format: string }[]} params.decorations - 使える装飾の一覧
     * @returns {Promise<{ text: string }>}
     */
    decorate({ text, direction, decorations }?: {
        text: string;
        direction: string;
        decorations: {
            name: string;
            format: string;
        }[];
    }): Promise<{
        text: string;
    }>;
}
