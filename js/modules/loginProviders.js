import { createIconElement } from '../icons.js';
import { t } from './i18n.js';

const providerIcons = new Map([
    ['scratch', 'code'], ['passkey', 'key'], ['github', 'external_link'],
    ['atten', 'mention'], ['device', 'client'], ['email', 'dm'],
    ['nyaitter', 'hub'], ['whatsapp', 'reply'], ['telegram', 'send'],
]);

export function renderLoginProviders(modal, providers, select) {
    const buttons = modal.querySelector('#login-provider-buttons');
    buttons.replaceChildren();
    for (const provider of providers) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'login-provider-btn';
        if (modal.hasAttribute('data-guest-landing')) {
            const icon = document.createElement('span');
            icon.className = 'login-provider-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.append(createIconElement(providerIcons.get(String(provider.name).toLowerCase()) || 'profile_outline'));
            button.append(icon);
        }
        const label = document.createElement('span');
        label.textContent = t('login.provider_button', { name: provider.displayName || provider.name });
        button.append(label);
        button.addEventListener('click', () => select(provider));
        buttons.append(button);
    }
}

export function showLoginProviders(modal) {
    const guestHome = modal.hasAttribute('data-guest-landing')
        && document.documentElement.dataset.guestAccess === 'blocked';
    modal.querySelector('#auth-provider-select').classList.remove('hidden');
    modal.querySelector('#login-back-btn')?.classList.add('hidden');
    modal.querySelector('#login-title').textContent = guestHome ? 'Welcome to Nyaitter!' : t('login.title.select');
    if (!guestHome) return;

    if (!modal.hasAttribute('data-guest-intro') && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
        modal.setAttribute('data-guest-intro', '');
    }
    if (document.documentElement.dataset.stageGuestAllowed !== 'true' || modal.querySelector('#guest-stage-entry')) return;
    const link = document.createElement('a');
    link.id = 'guest-stage-entry';
    link.className = 'login-provider-btn';
    link.href = '#stages';
    link.textContent = t('stage.guest_entry_button');
    modal.querySelector('#login-provider-buttons').append(link);
}
