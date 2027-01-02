// Recover only the previously chosen, non-sensitive accent (including offline startup).
try {
    const accent = localStorage.getItem('nyaitter-boot-accent');
    if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty('--primary-color', accent);
} catch {}
document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.target.closest('a[data-boot-reload]')) {
        event.preventDefault();
        location.reload();
    }
});
