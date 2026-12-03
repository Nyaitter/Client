import { t } from './i18n.js';


const SVG_NS = "http://www.w3.org/2000/svg";
const instances = new WeakMap();
let nextId = 0;

// 点の状態色（CSS の .presence-dot[data-state] と同じ値）。
const STATUS_COLORS = Object.freeze({
    online: '#3ba55d',
    afk: '#eab308',
    offline: '#80848e',
    private: '#80848e',
    dnd: '#ed4245',
});

function portalScale(element) {
    if (typeof element.currentCSSZoom === "number") return element.currentCSSZoom || 1;
    let scale = 1;
    for (let node = element; node; node = node.parentElement) {
        const zoom = element.ownerDocument.defaultView.getComputedStyle(node).zoom;
        const value = parseFloat(zoom);
        if (Number.isFinite(value) && value > 0) scale *= zoom.endsWith("%") ? value / 100 : value;
    }
    return scale;
}

// ランク取得や本人判定は呼出元で行い、公開してよいIDだけを渡す。
export function attachRankAvatar(image, options = {}) {
    if (!image || image.tagName !== "IMG") throw new TypeError(t('rankavatar.image_required'));
    const previous = instances.get(image);
    if (previous) {
        previous.update(options);
        return previous;
    }

    const document = image.ownerDocument;
    const window = document.defaultView;
    let settings = { enabled: false, isSelf: true, ranks: null, focusTarget: null, ...options };
    let overlay = null;
    let host = null;
    let hostMode = null;
    let frame = null;
    let positionedEl = null;
    let wrapStyles = null;
    let savedImageStyle;
    let bar = null;
    let barBadge = null;
    let barText = null;
    let barSource = null;
    let barView = null;
    let barTouch = false;
    let lastPointerType = "mouse";
    let lastTouchAt = 0;
    let swallowClick = false;
    let controller = null;
    let popupController = null;
    let barTimer = 0;
    let barCloseTimer = 0;
    let destroyed = false;
    let entries = [];
    let paths = [];
    const id = "rank-avatar-" + (++nextId);

    const focusImage = () => {
        const target = settings.focusTarget || image.closest("a[href], button, [tabindex]") || image;
        if (!target?.isConnected || typeof target.focus !== "function") return;
        const temporary = !target.hasAttribute("tabindex") && target.tabIndex < 0;
        if (temporary) target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
        if (temporary) target.removeAttribute("tabindex");
    };

    const hideBar = () => {
        window.clearTimeout(barTimer);
        barSource = null;
        barView = null;
        barTouch = false;
        swallowClick = false;
        if (dotEl) dotEl.style.background = "";
        if (ringSvg && entries[0]) ringSvg.style.color = entries[0].color;
        for (const path of paths) path.removeAttribute("aria-describedby");
        untrackPopups();
        if (!bar || bar.hidden) return;
        // 閉じるときも点へ縮むアニメーションを挟んでから隠す。
        bar.classList.remove("bar-grow");
        bar.classList.add("bar-shrink");
        window.clearTimeout(barCloseTimer);
        barCloseTimer = window.setTimeout(() => {
            if (bar) {
                bar.hidden = true;
                bar.classList.remove("bar-shrink");
            }
        }, 160);
    };

    const deferHideBar = () => {
        window.clearTimeout(barTimer);
        barTimer = window.setTimeout(() => {
            // タッチで開いたバーは、外側の押下や切替まで開いたままにする。
            if (barTouch) return;
            // バーが被さった側へポインタが移った場合は、離脱の遅延で閉じない。
            if (bar && !bar.hidden && (bar.matches(":hover") || paths.some(path => path.matches(":hover")))) return;
            hideBar();
        }, 150);
    };

    // ポップアップは body 直下に置くため、画像が属する重なり文脈へ z-index を合わせる。
    const contextZ = () => {
        for (let parent = image.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            const style = window.getComputedStyle(parent);
            const z = Number.parseInt(style.zIndex, 10);
            if (Number.isFinite(z) || ["fixed", "sticky"].includes(style.position) ||
                style.transform !== "none" || style.filter !== "none" ||
                style.isolation === "isolate" || Number(style.opacity) < 1 ||
                /paint|layout|strict|content/.test(style.contain)) return Number.isFinite(z) ? z : 0;
        }
        return null;
    };

    // バーは body 直下に置き、アイコン部分をインジケータへ重ねて右へ伸ばす。
    // 画面端でも反転や寄せはせず、点の位置からそのまま出す。
    const positionBar = () => {
        if (!bar || bar.hidden || !overlay) return;
        const ind = overlay.querySelector(".presence-indicator");
        if (!ind) return;
        const rect = ind.getBoundingClientRect();
        const scale = portalScale(bar);
        bar.style.zIndex = String(Math.max(2100, (contextZ() ?? 0) + 1));
        barBadge.style.width = (rect.width / scale) + "px";
        barBadge.style.height = (rect.height / scale) + "px";
        bar.style.left = "0px";
        bar.style.top = "0px";
        const badgeRect = barBadge.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const dx = rect.left - badgeRect.left;
        const dy = (rect.top + rect.height / 2) - (badgeRect.top + badgeRect.height / 2);
        bar.style.left = ((barRect.left + dx) / scale) + "px";
        bar.style.top = ((barRect.top + dy) / scale) + "px";
        // 伸びるアニメーションの起点は、バー内のアイコン（点）の中心にする。
        bar.style.transformOrigin = `${(badgeRect.left + badgeRect.width / 2 - barRect.left) / scale}px 50%`;
    };

    const repositionBar = () => {
        if (!image.isConnected) {
            hideBar();
            return;
        }
        positionBar();
    };

    // バー表示中だけ、スクロールへの追従を行う。
    const trackPopups = () => {
        if (popupController) return;
        popupController = new window.AbortController();
        const signal = popupController.signal;
        window.addEventListener("scroll", repositionBar, { capture: true, passive: true, signal });
        window.addEventListener("resize", repositionBar, { passive: true, signal });
        if (window.visualViewport) {
            window.visualViewport.addEventListener("resize", repositionBar, { passive: true, signal });
            window.visualViewport.addEventListener("scroll", repositionBar, { passive: true, signal });
        }
    };

    const untrackPopups = () => {
        popupController?.abort();
        popupController = null;
    };

    const fillBadge = () => {
        barBadge.replaceChildren();
        const ind = overlay?.querySelector(".presence-indicator");
        if (!ind) return;
        const clone = ind.cloneNode(true);
        clone.setAttribute("aria-hidden", "true");
        for (const el of clone.querySelectorAll("[tabindex], [aria-describedby]")) {
            el.removeAttribute("tabindex");
            el.removeAttribute("aria-describedby");
        }
        barBadge.append(clone);
    };

    // バーの表示内容はステータスとランクの2面で、表示中の面の色が点に、
    // もう一方の色がサークルに移る。
    const applyBarView = () => {
        const entry = entries[0] || null;
        barText.textContent = barView === "rank" && entry ? entry.label : presenceLines().join(" ");
        if (dotEl) dotEl.style.background = barView === "rank" && entry ? entry.color : "";
        if (ringSvg && entry) {
            const statusColor = STATUS_COLORS[settings.presence?.state];
            ringSvg.style.color = barView === "rank" && statusColor ? statusColor : entry.color;
        }
        fillBadge();
    };

    const showBar = (anchor, view, viaTouch = false) => {
        if (!bar || !overlay || overlay.style.display === "none") return;
        window.clearTimeout(barTimer);
        window.clearTimeout(barCloseTimer);
        const wasHidden = bar.hidden;
        barSource = anchor;
        barTouch = viaTouch;
        barView = view;
        applyBarView();
        bar.hidden = false;
        bar.classList.remove("bar-shrink");
        for (const path of paths) path.removeAttribute("aria-describedby");
        anchor.setAttribute("aria-describedby", bar.id);
        trackPopups();
        positionBar();
        if (wasHidden) {
            // 開くときだけ、点から右へ伸びるアニメーションを張る。
            bar.classList.remove("bar-grow");
            void bar.offsetWidth;
            bar.classList.add("bar-grow");
        }
    };

    // 押下時の扱い: 開いていれば面を切り替え、面が1つだけなら閉じる。
    // 閉じていれば開き、初期面はタッチではステータス、マウスでは押した側。
    const activateBar = (anchor, ownView, pointerType) => {
        const views = [];
        if (settings.presence) views.push("status");
        if (entries.length) views.push("rank");
        if (!views.length) return;
        if (bar && !bar.hidden) {
            if (views.length === 2) showBar(anchor, barView === "rank" ? "status" : "rank", pointerType === "touch");
            else hideBar();
            return;
        }
        showBar(anchor, pointerType === "touch" ? "status" : ownView, pointerType === "touch");
    };

    const refreshBar = () => {
        if (!bar || bar.hidden || !barSource) return;
        applyBarView();
        positionBar();
    };

    const presenceStateName = () => {
        const state = settings.presence?.state;
        return state ? t('presence.' + state) : '';
    };

    const presenceLines = () => {
        const lines = [presenceStateName()];
        if (settings.presence?.text) lines.push(settings.presence.text);
        return lines.filter(Boolean);
    };

    const restoreImageStyle = () => {
        if (savedImageStyle === undefined) return;
        if (savedImageStyle === null) image.removeAttribute("style");
        else image.setAttribute("style", savedImageStyle);
        savedImageStyle = undefined;
    };

    const syncOverframe = () => {
        if (hostMode !== "overframe" || !frame || !overlay) return;
        overlay.style.left = frame.offsetLeft + "px";
        overlay.style.top = frame.offsetTop + "px";
        overlay.style.width = frame.offsetWidth + "px";
        overlay.style.height = frame.offsetHeight + "px";
    };

    const unwrapHost = () => {
        if (positionedEl) {
            positionedEl.style.position = "";
            positionedEl = null;
        }
        if (hostMode === "wrap" && host) {
            const parent = host.parentElement;
            if (parent && image.parentElement === host) parent.insertBefore(image, host);
            host.remove();
        }
        restoreImageStyle();
        host = null;
        hostMode = null;
        frame = null;
        wrapStyles = null;
    };

    // 親が flex / grid の場合、画像が受けていたアイテム配置をラッパーへ引き継ぐ。
    const adoptItemPlacement = (wrap, parentStyle, imageStyle) => {
        const applied = [];
        const set = (prop, value) => {
            wrap.style[prop] = value;
            applied.push([prop, value]);
        };
        if (parentStyle.display.includes("grid")) {
            set("gridColumnStart", imageStyle.gridColumnStart);
            set("gridColumnEnd", imageStyle.gridColumnEnd);
            set("gridRowStart", imageStyle.gridRowStart);
            set("gridRowEnd", imageStyle.gridRowEnd);
        }
        if (parentStyle.display.includes("flex") || parentStyle.display.includes("grid")) {
            set("flexGrow", imageStyle.flexGrow);
            set("flexShrink", imageStyle.flexShrink);
            set("flexBasis", imageStyle.flexBasis);
            set("alignSelf", imageStyle.alignSelf);
            set("justifySelf", imageStyle.justifySelf);
            set("order", imageStyle.order);
        }
        if (imageStyle.marginTop !== "0px" || imageStyle.marginRight !== "0px" ||
            imageStyle.marginBottom !== "0px" || imageStyle.marginLeft !== "0px") {
            set("margin", imageStyle.marginTop + " " + imageStyle.marginRight + " " + imageStyle.marginBottom + " " + imageStyle.marginLeft);
            savedImageStyle = image.getAttribute("style");
            image.style.margin = "0px";
        }
        if (imageStyle.position === "absolute" || imageStyle.position === "fixed") {
            // 重ねアイコン等の絶対配置は、配置ごとラッパーへ移して画像と一緒に動かす。
            if (savedImageStyle === undefined) savedImageStyle = image.getAttribute("style");
            set("position", imageStyle.position);
            set("top", imageStyle.top);
            set("right", imageStyle.right);
            set("bottom", imageStyle.bottom);
            set("left", imageStyle.left);
            set("width", image.offsetWidth + "px");
            set("height", image.offsetHeight + "px");
            set("boxSizing", "border-box");
            if (imageStyle.zIndex !== "auto") set("zIndex", imageStyle.zIndex);
            // 変形も配置の一部としてラッパーへ移す。記録には残さず、以降の変形は
            // 画像の所有側がラッパーへ書き続ける形にする。
            if (imageStyle.transform !== "none") wrap.style.transform = imageStyle.transform;
            image.style.position = "static";
            image.style.width = "100%";
            image.style.height = "100%";
            image.style.boxSizing = "border-box";
            image.style.transform = "";
        }
        return applied;
    };

    const buildHost = () => {
        const parent = image.parentElement;
        if (!parent || !overlay) return;
        const imageStyle = window.getComputedStyle(image);
        const parentStyle = window.getComputedStyle(parent);
        const ir = image.getBoundingClientRect();
        const pr = parent.getBoundingClientRect();
        const fills = ir.width > 0 && ir.height > 0 &&
            Math.abs(pr.width - ir.width) <= 1.5 && Math.abs(pr.height - ir.height) <= 1.5 &&
            Math.abs(pr.left - ir.left) <= 1.5 && Math.abs(pr.top - ir.top) <= 1.5;
        const inFlow = imageStyle.position !== "absolute" && imageStyle.position !== "fixed";
        if (fills && inFlow && parent.childElementCount === 1 && parent.tagName !== "A" && parent.tagName !== "BUTTON") {
            const clips = /(hidden|clip)/.test(parentStyle.overflowX) || /(hidden|clip)/.test(parentStyle.overflowY);
            const hiddenRoot = parent.closest("[aria-hidden=\"true\"]");
            const grand = parent.parentElement;
            // 切り抜くフレームと aria-hidden なフレームでは、リングをフレームの外（親側）へ出す。
            if ((clips || hiddenRoot === parent) && grand && !grand.closest("[aria-hidden=\"true\"]")) {
                host = grand;
                hostMode = "overframe";
                frame = parent;
                if (window.getComputedStyle(grand).position === "static") {
                    grand.style.position = "relative";
                    positionedEl = grand;
                }
                overlay.style.inset = "auto";
                grand.append(overlay);
                syncOverframe();
                return;
            }
            if (!clips) {
                host = parent;
                hostMode = "frame";
                if (parentStyle.position === "static") {
                    parent.style.position = "relative";
                    positionedEl = parent;
                }
                parent.append(overlay);
                return;
            }
        }
        const wrap = document.createElement("span");
        wrap.className = "rank-avatar-wrap";
        wrapStyles = adoptItemPlacement(wrap, parentStyle, imageStyle);
        parent.insertBefore(wrap, image);
        wrap.append(image, overlay);
        host = wrap;
        hostMode = "wrap";
    };

    const refresh = () => {
        if (!overlay) return;
        if (!overlay.isConnected || (host && !host.contains(image))) {
            // 画像だけが外部から移動された場合は、ホストを作り直して追随する。
            overlay.remove();
            unwrapHost();
            buildHost();
        }
        if (hostMode === "wrap" && host && wrapStyles) {
            for (const [prop, value] of wrapStyles) {
                if (host.style[prop] !== value) host.style[prop] = value;
            }
        }
        if (hostMode === "overframe") syncOverframe();
        const style = window.getComputedStyle(image);
        const gone = !image.isConnected || !image.getClientRects().length || style.display === "none";
        overlay.style.display = gone ? "none" : "";
        overlay.style.visibility = style.visibility !== "visible" ? "hidden" : "";
        if (gone) hideBar();
        else repositionBar();
    };

    const clear = () => {
        const focused = overlay?.contains(document.activeElement);
        controller?.abort();
        controller = null;
        untrackPopups();
        window.clearTimeout(barTimer);
        window.clearTimeout(barCloseTimer);
        bar?.remove();
        bar = null;
        barBadge = null;
        barText = null;
        barSource = null;
        barView = null;
        overlay?.remove();
        overlay = null;
        unwrapHost();
        paths = [];
        if (focused) focusImage();
    };

    let dotEl = null;
    let ringSvg = null;

    const updateDot = () => {
        if (!dotEl) return;
        const presence = settings.presence;
        if (!presence) return;
        dotEl.dataset.state = presence.state;
        dotEl.setAttribute("aria-label", presenceStateName() + t('rankavatar.open_status_suffix'));
        refreshBar();
    };

    const render = () => {
        clear();
        dotEl = null;
        ringSvg = null;
        entries = settings.enabled === true && settings.isSelf === false
            ? [getRankAppearance("trust", settings.ranks?.trust)].filter(Boolean)
            : [];
        if (!entries.length && !settings.presence) return;
        controller = new window.AbortController();
        const listen = (target, event, callback, extra = {}) => target.addEventListener(event, callback, { ...extra, signal: controller.signal });
        overlay = document.createElement("span");
        overlay.className = "rank-avatar-layer";
        overlay.setAttribute("role", "group");
        overlay.setAttribute("aria-label", typeof settings.label === "string" ? settings.label : t('rankavatar.display_rank'));
        const indicator = document.createElement("span");
        indicator.className = "presence-indicator";
        if (settings.presence) indicator.classList.add("has-dot");
        const wireHit = (el, ownView) => {
            const index = paths.length;
            el.setAttribute("tabindex", index === 0 ? "0" : "-1");
            listen(el, "pointerdown", event => {
                lastPointerType = event.pointerType || "mouse";
                swallowClick = false;
                if (lastPointerType === "touch") {
                    // タッチでは click がバー出現で別要素へ移るため、押下時点で切り替える。
                    lastTouchAt = performance.now();
                    swallowClick = true;
                    activateBar(el, ownView, "touch");
                }
            });
            listen(el, "click", event => {
                event.preventDefault();
                event.stopPropagation();
                if (swallowClick) { swallowClick = false; return; }
                activateBar(el, ownView, lastPointerType);
            });
            listen(el, "pointerenter", event => {
                if (event.pointerType !== "touch") showBar(el, ownView);
            });
            listen(el, "pointerleave", event => {
                if (event.pointerType === "touch") return;
                if (document.activeElement !== el) deferHideBar();
            });
            listen(el, "focus", () => {
                paths.forEach(path => path.setAttribute("tabindex", path === el ? "0" : "-1"));
                // タッチ直後のフォーカスは押下側の表示を上書きしない。
                if (performance.now() - lastTouchAt < 500) return;
                showBar(el, ownView);
            });
            listen(el, "blur", deferHideBar);
            listen(el, "keydown", event => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    activateBar(el, ownView, "mouse");
                    return;
                }
                let next;
                if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (paths.indexOf(el) + 1) % paths.length;
                else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (paths.indexOf(el) + paths.length - 1) % paths.length;
                else if (event.key === "Home") next = 0;
                else if (event.key === "End") next = paths.length - 1;
                else return;
                event.preventDefault();
                event.stopPropagation();
                paths[next].focus();
            });
            paths.push(el);
        };
        if (entries.length) {
            const entry = entries[0];
            const svg = document.createElementNS(SVG_NS, "svg");
            svg.setAttribute("viewBox", "0 0 36 36");
            svg.setAttribute("class", "presence-ring");
            svg.style.color = entry.color;
            ringSvg = svg;
            const line = document.createElementNS(SVG_NS, "circle");
            line.setAttribute("cx", "18");
            line.setAttribute("cy", "18");
            line.setAttribute("r", "15");
            line.setAttribute("class", "presence-ring-line");
            line.setAttribute("aria-hidden", "true");
            const hit = document.createElementNS(SVG_NS, "circle");
            hit.setAttribute("cx", "18");
            hit.setAttribute("cy", "18");
            hit.setAttribute("r", "16");
            hit.setAttribute("class", "presence-ring-hit");
            hit.dataset.rankType = entry.type;
            hit.setAttribute("role", "button");
            hit.setAttribute("aria-label", entry.label + t('rankavatar.open_info_suffix'));
            wireHit(hit, "rank");
            svg.append(line, hit);
            indicator.append(svg);
        }
        if (settings.presence) {
            dotEl = document.createElement("span");
            dotEl.className = "presence-dot";
            dotEl.setAttribute("role", "button");
            updateDot();
            wireHit(dotEl, "status");
            indicator.append(dotEl);
        }
        overlay.append(indicator);
        bar = document.createElement("div");
        bar.id = id + "-bar";
        bar.className = "presence-bar";
        bar.setAttribute("role", "tooltip");
        bar.hidden = true;
        barBadge = document.createElement("span");
        barBadge.className = "presence-bar-badge";
        barText = document.createElement("span");
        barText.className = "presence-bar-text";
        bar.append(barBadge, barText);
        listen(bar, "pointerenter", () => window.clearTimeout(barTimer));
        listen(bar, "pointerleave", event => {
            if (event.pointerType !== "touch") deferHideBar();
        });
        listen(bar, "pointerdown", event => {
            lastPointerType = event.pointerType || "mouse";
            swallowClick = false;
            if (lastPointerType === "touch") {
                lastTouchAt = performance.now();
                swallowClick = true;
                if (barSource) activateBar(barSource, barSource === dotEl ? "status" : "rank", "touch");
            }
        });
        listen(bar, "click", event => {
            event.preventDefault();
            event.stopPropagation();
            if (swallowClick) { swallowClick = false; return; }
            if (barSource) activateBar(barSource, barSource === dotEl ? "status" : "rank", lastPointerType);
        });
        document.body.append(bar);
        buildHost();
        listen(document, "pointerdown", event => {
            if (!overlay?.contains(event.target) && !bar?.contains(event.target)) hideBar();
        }, { capture: true });
        listen(document, "keydown", event => {
            if (event.key === "Escape" && bar && !bar.hidden) {
                event.preventDefault();
                event.stopPropagation();
                hideBar();
            }
        });
        listen(document, "focusin", event => {
            if (bar && !bar.hidden && !overlay?.contains(event.target) && !bar.contains(event.target)) hideBar();
        });
        refresh();
    };

    const handle = {
        update(next = {}) {
            if (destroyed) return;
            settings = { ...settings, ...next };
            render();
        },
        setPresence(presence) {
            if (destroyed) return;
            settings.presence = presence ?? null;
            if (!overlay) render();
            else if (!settings.presence) render();
            else if (dotEl) updateDot();
            else render();
        },
        refresh,
        destroy() {
            if (destroyed) return;
            clear();
            destroyed = true;
            instances.delete(image);
        },
    };
    instances.set(image, handle);
    render();
    return handle;
}

export const TRUST_COLORS = Object.freeze({
    Trusted: '#6416ff',
    Reliable: '#80b3ff',
    Credible: '#c2ffb3',
    Neutral: '#cccccc',
    Nuisance: '#d97706',
    Banned: '#660000',
    Unknown: '#808080',
});

export const RANK_TYPES = Object.freeze(['trust']);
const TRUST_IDS = Object.freeze({
    T: 'Trusted', R: 'Reliable', C: 'Credible', N: 'Neutral',
    B: 'Banned', U: 'Unknown',
});
export function getRankAppearance(type, rankId) {
    if (!RANK_TYPES.includes(type)) return null;
    if (typeof rankId !== 'string') return null;
    const name = Object.hasOwn(TRUST_IDS, rankId) ? TRUST_IDS[rankId] : rankId;
    if (!Object.hasOwn(TRUST_COLORS, name)) return null;
    return { type, id: rankId, color: TRUST_COLORS[name], label: `${name} User` };
}
