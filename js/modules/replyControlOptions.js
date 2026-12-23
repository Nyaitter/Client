import { t } from './i18n.js';
import { ICONS } from '../icons.js';
import '../iconsExtra.js';

export const REPLY_CONTROL_OPTIONS = [
    {
        id: 'everyone',
        title: t('post.reply_all_title'),
        description: t('post.reply_all_desc'),
        icon: ICONS.globe,
        buttonTitle: t('composer.reply_control.everyone'),
    },
    {
        id: 'following',
        title: t('post.reply_follow_mention_title'),
        description: t('post.reply_follow_mention_desc'),
        icon: ICONS.user_check,
        buttonTitle: t('post.reply_follow_mention_button'),
    },
    {
        id: 'mentioned',
        title: t('post.reply_mention_title'),
        description: t('post.reply_mention_desc'),
        icon: ICONS.mention,
        buttonTitle: t('post.reply_mention_button'),
    },
];

