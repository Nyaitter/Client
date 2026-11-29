/**
 * @typedef {'Trusted'|'Reliable'|'Credible'|'Neutral'|'Questionable'|'Suspicious'|'Banned'} TrustRank
 * @typedef {{trust: TrustRank}} DisplayRanks
 * @typedef {{trust?: TrustRank|null}} DisplayRankOverrides
 * @typedef {{show_ranks?: boolean, display_ranks?: DisplayRankOverrides, [key: string]: any}} UserSettings
 * @typedef {{id: number, display_ranks?: DisplayRanks|null, settings?: UserSettings, [key: string]: any}} User
 */
export type TrustRank = 'Trusted' | 'Reliable' | 'Credible' | 'Neutral' | 'Questionable' | 'Suspicious' | 'Banned';
export type DisplayRanks = {
    trust: TrustRank;
};
export type DisplayRankOverrides = {
    trust?: TrustRank | null;
};
export type UserSettings = {
    show_ranks?: boolean;
    display_ranks?: DisplayRankOverrides;
    [key: string]: any;
};
export type User = {
    id: number;
    display_ranks?: DisplayRanks | null;
    settings?: UserSettings;
    [key: string]: any;
};
export type RankInfo<T extends string | number> = {
    rank: T;
    label: string;
    description: string;
    requirements: string[];
    benefits: string[];
    restrictions: string[];
};
export type UserStatus = {
    trust: RankInfo<TrustRank> & {
        ranks: RankInfo<TrustRank>[];
    };
    display_ranks: DisplayRanks;
    display_rank_options: {
        trust: TrustRank[];
    };
    display_settings: {
        show_ranks: boolean;
        display_ranks: {
            trust: TrustRank | null;
        };
    };
};
export type NoteRatingSummary = {
    helpfulCount: number;
    totalRatingCount: number;
    myRating: boolean | null;
};
export type NoteReasonSide = 'create' | 'positive' | 'negative';
export type NoteReasonTag = {
    code: string;
    side: NoteReasonSide;
    label: string;
    description: string | null;
    sortOrder: number;
};
export type CommunityNote = {
    id: number;
    postId: number;
    userId: number;
    content: string;
    sources: {
        url: string;
        title?: string;
    }[];
    status: 'limited' | 'review' | 'public' | 'rejected';
    stage: number;
    publishedAt: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    helpfulCount: number;
    totalRatingCount: number;
    myRating: boolean | null;
    reasons: {
        side: NoteReasonSide;
        code: string;
    }[];
    eligible?: boolean;
};
export type ServerStatus = {
    server: string;
    timestamp: string;
    database: string;
    identity: object;
    client_config: {
        api_endpoint: string;
        user_file_endpoint: string;
        share_url: string;
        post_share_url: string;
        turnstile_site_key: string;
        push: {
            enabled: boolean;
            vapid_public_key: string;
        };
        resource_links: object[];
        widget_links: object[];
        ui: object;
    };
    auth_methods: string[];
    turnstile: {
        enabled: boolean;
    };
    client_limits: object;
};
/**
 * @template {string|number} T
 * @typedef {{rank: T, label: string, description: string, requirements: string[], benefits: string[], restrictions: string[]}} RankInfo
 */
/**
 * 実ランクは trust、表示用は display_ranks を参照します。実スコアは含みません。
 * @typedef {object} UserStatus
 * @property {RankInfo<TrustRank> & {ranks: RankInfo<TrustRank>[]}} trust
 * @property {DisplayRanks} display_ranks
 * @property {{trust: TrustRank[]}} display_rank_options
 * @property {{show_ranks: boolean, display_ranks: {trust: TrustRank|null}}} display_settings
 */
/**
 * @typedef {{helpfulCount: number, totalRatingCount: number, myRating: boolean|null}} NoteRatingSummary
 * @typedef {'create'|'positive'|'negative'} NoteReasonSide
 * @typedef {{code: string, side: NoteReasonSide, label: string, description: string|null, sortOrder: number}} NoteReasonTag
 * @typedef {object} CommunityNote
 * @property {number} id
 * @property {number} postId
 * @property {number} userId
 * @property {string} content
 * @property {{url: string, title?: string}[]} sources
 * @property {'limited'|'review'|'public'|'rejected'} status
 * @property {number} stage
 * @property {string|null} publishedAt
 * @property {string|null} createdAt
 * @property {string|null} updatedAt
 * @property {number} helpfulCount
 * @property {number} totalRatingCount
 * @property {boolean|null} myRating
 * @property {{side: NoteReasonSide, code: string}[]} reasons
 * @property {boolean} [eligible]
 */
/**
 * @typedef {object} ServerStatus
 * @property {string} server
 * @property {string} timestamp
 * @property {string} database
 * @property {object} identity
 * @property {{api_endpoint: string, user_file_endpoint: string, share_url: string, post_share_url: string, turnstile_site_key: string, push: {enabled: boolean, vapid_public_key: string}, resource_links: object[], widget_links: object[], ui: object}} client_config
 * @property {string[]} auth_methods
 * @property {{enabled: boolean}} turnstile
 * @property {object} client_limits
 */
export {};
