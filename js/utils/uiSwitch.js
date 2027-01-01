import { toggleTrack } from './uiControls.js';

export function attachSwitch(label, input) {
    label.classList.add('nui-toggle');
    input.classList.add('nui-toggle-input');
    input.setAttribute('role', 'switch');
    label.append(input);
    input.insertAdjacentHTML('afterend', toggleTrack);
}
