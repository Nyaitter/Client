// Keep the outgoing scene at its painted viewport coordinates while the new
// screen lays out and restores its own document scroll. No cloned post DOM.
let active;
export function interruptDetailHandoff() {
    if (!active) return null;
    const { detail, finish } = active;
    const visual = { detail, opacity: Number(getComputedStyle(detail).opacity) };
    finish();
    return visual;
}

export function prepareDetailHandoff({ from, to, rect, tabs, tabsTop, origin, opening, interrupted, reduced }) {
    const detail = opening ? to : from;
    const underlay = opening ? from : to;
    let animation, deadline, presented = false, finished = false;
    const initialOpacity = interrupted?.detail === detail ? interrupted.opacity : (opening ? 0 : 1);
    const targetOpacity = opening ? 1 : 0;
    const scale = origin ? Math.min(.95, Math.max(.6, origin.width / (rect.width || 1))) : .9;
    const transform = opacity => `scale(${scale + (1-scale)*opacity})`;
    const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        animation?.cancel();
        from.classList.add('hidden');
        from.inert = false;
        for (const el of [detail, underlay]) {
            delete el.dataset.detailLayer;
            for (const prop of ['top','left','width','tabs','opacity','origin','scale']) el.style.removeProperty('--detail-scene-'+prop);
        }
        delete document.body.dataset.detailHandoff;
        active = null;
    };
    document.body.dataset.detailHandoff = opening ? 'opening' : 'closing';
    from.inert = true;
    from.style.setProperty('--detail-scene-top', rect.top+'px');
    from.style.setProperty('--detail-scene-left', rect.left+'px');
    from.style.setProperty('--detail-scene-width', rect.width+'px');
    from.dataset.detailLayer = opening ? 'underlay-fixed' : 'detail-fixed';
    if (opening && tabs && Number.isFinite(tabsTop)) {
        // Its normal position can include a profile hero. Measure that
        // position in the fixed outgoing scene, then recover the painted top.
        from.style.setProperty('--detail-scene-tabs', (tabsTop - tabs.getBoundingClientRect().top)+'px');
    }
    to.dataset.detailLayer = opening ? 'detail-flow' : 'underlay-flow';
    const setOrigin = () => {
        if (!origin) return;
        const r = detail.getBoundingClientRect();
        detail.style.setProperty('--detail-scene-origin',
            (origin.left+origin.width/2-r.left)+'px '+(origin.top+origin.height/2-r.top)+'px');
    };
    setOrigin();
    detail.style.setProperty('--detail-scene-opacity',String(initialOpacity));
    detail.style.setProperty('--detail-scene-scale',transform(initialOpacity));
    active = {detail,finish};
    function present() {
        if (finished || presented) return;
        presented = true;
        clearTimeout(deadline);
        if (reduced || initialOpacity === targetOpacity) return finish();
        // Resolve the opening origin after focus-post scroll is set, using the
        // untransformed screen bounds, without painting an intermediate state.
        detail.style.setProperty('--detail-scene-scale','none');
        setOrigin();
        animation = detail.animate([
            { opacity:initialOpacity, transform:transform(initialOpacity) },
            { opacity:targetOpacity, transform:transform(targetOpacity) },
        ], {duration:300*Math.abs(targetOpacity-initialOpacity), easing:'cubic-bezier(0.05,0.7,0.1,1)', fill:'both'});
        animation.onfinish = finish;
    }
    if (!opening && initialOpacity===1) {
        underlay.dataset.detailLayer='underlay-pending';
    }
    function ready() {
        if (finished || presented) return;
        if (!opening) underlay.dataset.detailLayer='underlay-flow';
        present();
    }
    deadline=setTimeout(ready,opening?350:120);
    return ready;
}
