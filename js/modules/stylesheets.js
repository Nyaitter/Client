import { clientBase } from '../utils/clientBase.js';
import assets from '../stylesheetAssets.js';

const pending = new Map();

function loadStylesheet(name) {
    if (!assets[name]) return Promise.resolve(null);
    if (!pending.has(name)) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL(`css/${assets[name]}`, clientBase).href;
        const loaded = new Promise((resolve, reject) => {
            link.addEventListener('load', () => resolve(link), { once: true });
            link.addEventListener('error', () => {
                link.remove();
                pending.delete(name);
                reject(new Error(`Stylesheet could not be loaded: ${name}`));
            }, { once: true });
        });
        pending.set(name, loaded);
        document.head.append(link);
    }
    return pending.get(name);
}

export function loadStylesheets(...names) {
    return Promise.all(names.map(loadStylesheet));
}
