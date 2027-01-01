document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.target.closest('a[data-boot-reload]')) {
        event.preventDefault();
        location.reload();
    }
});
