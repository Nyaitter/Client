import { t } from '../../modules/i18n.js';

export const ALL_HOME_TABS = Object.freeze([
    Object.freeze({ key: 'all', name: t('timeline.tab.all'), description: t('hometabs.desc_all') }),
    Object.freeze({ key: 'foryou', name: t('timeline.tab.foryou'), description: t('hometabs.desc_foryou') }),
    Object.freeze({ key: 'following', name: t('timeline.tab.following'), description: t('hometabs.desc_following') }),
    Object.freeze({ key: 'announce', name: t('timeline.tab.announce_info'), description: t('hometabs.desc_announce') }),
    Object.freeze({ key: 'groups', name: t('nav.groups'), description: t('hometabs.desc_groups') }),
]);

