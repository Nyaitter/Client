import { fileURLToPath } from 'node:url';
import { SOUNDS_BASE_URL, SOUNDS_MANIFEST_URL } from '../../js/modules/mcs/sound/pack.js';

const silentWav = fileURLToPath(new URL('../fixtures/silence.wav', import.meta.url));
const tracks = ['mist', 'ripple', 'dawn', 'dusk'].map(id => ({ id, name: id, file: id + '.wav' }));

export async function routeSoundPack(context) {
    await context.route(SOUNDS_BASE_URL + '**', route => {
        const url = route.request().url();
        const headers = { 'access-control-allow-origin': '*' };
        if (url === SOUNDS_MANIFEST_URL) return route.fulfill({ headers, json: { version: 1, tracks } });
        if (tracks.some(track => url === new URL(track.file, SOUNDS_BASE_URL).href)) {
            return route.fulfill({ headers, contentType: 'audio/wav', path: silentWav });
        }
        return route.fulfill({ headers, status: 404, body: '' });
    });
}
