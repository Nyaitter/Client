// Runs in the trusted external boot-globals bundle, even under HTTP script-src 'self'.
(() => {
    const key = 'nyaitter-boot-theme';
    try {
        const theme = localStorage.getItem(key);
        if (theme === 'dark' || theme === 'light') Object.assign(document.documentElement.dataset, {theme, nuiTheme: theme});
    } catch {}
    let last, pending = Promise.resolve();
    window.nuiBootTheme = preference => {
        if (!['light', 'dark', 'auto'].includes(preference)) preference = 'auto';
        if (preference === last) return;
        last = preference;
        try { localStorage.setItem(key, preference); } catch {}
        // The SW can recover this non-sensitive preference without running page scripts.
        pending = pending.then(async () => {
            const cache = await caches.open(key);
            await cache.put('https://version.record/theme', new Response(preference));
        }).catch(() => { if (last === preference) last = undefined; });
    };
    window.nuiBootCheck = () => {
        const root = document.documentElement;
        if (document.getElementById('shell-styles') && getComputedStyle(root).getPropertyValue('--nyaitter-shell-ready').trim() !== '1') {
            root.dataset.bootShellMissing = '1';
            throw new Error('Client shell stylesheet unavailable');
        }
    };
})();
