import { getLanguage, t } from '../modules/i18n.js';

export function createDetailedTimestampFormatter() {
    const language = getLanguage();
    let time;
    let day;
    return value => {
        const date = value ? new Date(value) : null;
        if (!date || Number.isNaN(date.getTime())) return t('settings.common.unknown_date');
        time ??= new Intl.DateTimeFormat(language, {
            hour: 'numeric', minute: '2-digit', hour12: true,
        });
        day ??= new Intl.DateTimeFormat(language, {
            year: 'numeric', month: 'short', day: 'numeric',
        });
        return `${time.format(date)} · ${day.format(date)}`;
    };
}
