/** NyaitterConnect のインスタンスを操作します。 */
export declare class ConnectAPI {
    _client: import("../NyaitterClient.cjs").NyaitterClient;
    /** @param {import('../NyaitterClient.cjs').NyaitterClient} client */
    constructor(client: import('../NyaitterClient.cjs').NyaitterClient);
    /** P2P接続用の接続設定を取得します。 */
    getIceServers(): Promise<any>;
    /** @param {{query?: string, ref?: string, tag?: string, limit?: number, offset?: number}} [options] - 自分が参加できるインスタンスだけが返ります */
    list({ query, ref, tag, limit, offset }?: {
        query?: string;
        ref?: string;
        tag?: string;
        limit?: number;
        offset?: number;
    }): Promise<any>;
    /** @param {{limit?: number, offset?: number}} [options] */
    getMine({ limit, offset }?: {
        limit?: number;
        offset?: number;
    }): Promise<any>;
    /** @param {{name: string, ref?: string, type?: 'public'|'follower'|'friend'|'invite'|'group', groupId?: string, tags?: string[], memory?: string, maxParticipants?: number}} options - group 種類の場合は groupId も必要です */
    create({ name, ref, type, groupId, tags, memory, maxParticipants }?: {
        name: string;
        ref?: string;
        type?: 'public' | 'follower' | 'friend' | 'invite' | 'group';
        groupId?: string;
        tags?: string[];
        memory?: string;
        maxParticipants?: number;
    }): Promise<any>;
    /** @param {string} instanceId */
    get(instanceId: string): Promise<any>;
    /**
     * @param {string} instanceId
     * @param {{name?: string, ref?: string, type?: 'public'|'follower'|'friend'|'invite'|'group', groupId?: string, tags?: string[], maxParticipants?: number}} [options]
     */
    update(instanceId: string, { name, ref, type, groupId, tags, maxParticipants }?: {
        name?: string;
        ref?: string;
        type?: 'public' | 'follower' | 'friend' | 'invite' | 'group';
        groupId?: string;
        tags?: string[];
        maxParticipants?: number;
    }): Promise<any>;
    /** @param {string} instanceId */
    getMemory(instanceId: string): Promise<any>;
    /**
     * @param {string} instanceId
     * @param {string|null} memory
     */
    setMemory(instanceId: string, memory: string | null): Promise<any>;
    /** @param {string} instanceId */
    end(instanceId: string): Promise<any>;
    /** @param {string} instanceId */
    join(instanceId: string): Promise<any>;
    /** @param {string} instanceId */
    leave(instanceId: string): Promise<any>;
    /**
     * @param {string} instanceId
     * @param {number|string} userId
     */
    removeParticipant(instanceId: string, userId: number | string): Promise<any>;
    /**
     * 招待制のインスタンスへユーザーを招待します。
     * @param {string} instanceId
     * @param {Array<number|string>} userIds
     */
    invite(instanceId: string, userIds: Array<number | string>): Promise<any>;
    /**
     * @param {string} instanceId
     * @param {number|string} userId
     */
    removeInvite(instanceId: string, userId: number | string): Promise<any>;
}
