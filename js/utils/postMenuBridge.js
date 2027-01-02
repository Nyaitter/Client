// Every post-menu producer loads the same controller before exposing its menu.
let controller;
export function registerPostMenuController(value) { controller = value; }
export function togglePostMenu(...args) { controller?.toggle(...args); }
export function closePostMenu(menu) { controller?.close(menu); }
export function closePostMenus() { return controller?.closeAll() || false; }
