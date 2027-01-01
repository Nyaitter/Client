// Only fixed-version recovery needs this independent early entry.
async function restore() {
    if (!document.getElementById('client-version-bridge')?.hasAttribute('data-default')
        || localStorage.getItem('nyaitter-always-latest') !== '0'
        || window !== window.top || !('caches' in globalThis)) return;
    if (!globalThis.NyaitterClientConfig) {
        // Load the original config if versioned globals failed.
        await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = new URL('./config.js', import.meta.url).href;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }
    await import('./client-version-policy.js');
}
void restore().catch(error => globalThis.NyaitterErrorFeedback?.report(error, 'chunk'));
