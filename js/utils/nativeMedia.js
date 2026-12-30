// Native media controls own their pointer and touch gestures, not the timeline.
export function isNativeMediaControlTarget(target) {
    return Boolean(target?.closest?.('video[controls], audio[controls], [data-media-control]'));
}
