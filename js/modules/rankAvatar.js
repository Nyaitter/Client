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

// ランク取得は呼出元で行い、公開してよいIDだけを渡す。
export function attachRankAvatar(image, options = {}) {
    if (!image || image.tagName !== "IMG") throw new TypeError(t('rankavatar.image_required'));
    const previous = instances.get(image);
    if (previous) {
        previous.update(options);
        return previous;
    }

    const document = image.ownerDocument;
    const window = document.defaultView;
    let settings = { enabled: false, ranks: null, focusTarget: null, ...options };
    let overlay = null;
    let host = null;
    let hostMode = null;
    let frame = null;
    let positionedEl = null;
    let wrapStyles = null;
    let savedImageStyle;
    let indicatorEl = null;
    let headEl = null;
    let textEl = null;
    let ringHitEl = null;
    let expanded = false;
    let expandSource = null;
    let expandView = null;
    let expandTouch = false;
    let expandFlipped = false;
    let baseGeom = null;
    let followPin = null;
    let lastPointerType = "mouse";
    let lastTouchAt = 0;
    let swallowClick = false;
    let controller = null;
    let hideTimer = 0;
    let hideDueAt = 0;
    let collapseTimer = 0;
    let closing = false;
    let hoverArmed = true;
    let closePointerInside = false;
    let switchTimer = 0;
    let faceSwitchPending = false;
    let carryWidth = null;
    let expandedHost = null;
    let expandedImgW = 0;
    let expandedImgH = 0;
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

    const armHideTimer = () => {
        window.clearTimeout(hideTimer);
        if (!hideDueAt) return;
        hideTimer = window.setTimeout(() => {
            hideDueAt = 0;
            // タッチで開いた拡張は、外側の押下や切替まで開いたままにする。
            if (expandTouch) return;
            // ポインタがまだインジケータ上にある場合は、離脱の遅延で閉じない。
            if (indicatorEl && indicatorEl.matches(":hover")) return;
            collapse();
        }, Math.max(0, hideDueAt - Date.now()));
    };

    const collapse = (instant = false, force = false) => {
        // 常時拡張のインジケータは閉じない（作り直しのときだけ force で畳む）。
        if (settings.alwaysExpanded && !force) return;
        // 閉じるアニメーションの最中に別の閉じる要求が来ても、即時終了させず
        // 進行中の遷移を最後まで見せる（即時クローズの要求だけは割り込む）。
        if (closing && !instant) return;
        window.clearTimeout(hideTimer);
        hideDueAt = 0;
        window.clearTimeout(collapseTimer);
        window.clearTimeout(switchTimer);
        faceSwitchPending = false;
        expandSource = null;
        expandView = null;
        expandTouch = false;
        followPin = null;
        swallowClick = false;
        if (dotEl) dotEl.style.background = "";
        if (ringSvg && entries[0]) ringSvg.style.color = entries[0].color;
        for (const path of paths) path.removeAttribute("aria-describedby");
        if (!indicatorEl || !indicatorEl.classList.contains("expanded")) {
            expanded = false;
            return;
        }
        const finish = () => {
            if (!indicatorEl) return;
            closing = false;
            // ポインタが乗ったまま閉じた場合は、ポインタが離れるまでホバーで
            // 開き直さない（閉じる際の形の変化で enter が発火して再展開するため）。
            if (closePointerInside) hoverArmed = false;
            closePointerInside = false;
            // 遷移を止めてから形を戻す。遷移が有効なまま戻すと、戻した形への
            // 遷移が新たに走り、閉じる途中で形が伸びて見える。
            indicatorEl.classList.add("no-anim");
            indicatorEl.classList.remove("expanded", "flipped", "switching");
            for (const prop of ["width", "height", "left", "right", "top", "pointerEvents"]) indicatorEl.style[prop] = "";
            void indicatorEl.offsetWidth;
            indicatorEl.classList.remove("no-anim");
            for (const el of [dotEl, ringHitEl, textEl]) {
                if (el) el.style.pointerEvents = "";
            }
            expandFlipped = false;
            baseGeom = null;
            expandedHost = null;
            if (textEl) textEl.hidden = true;
        };
        if (instant || !expanded || !baseGeom) {
            expanded = false;
            finish();
            return;
        }
        expanded = false;
        // 閉じ始める時点でポインタが乗っているかを記録する（閉じる間は
        // pointer-events を切るため、終了時には :hover で判定できない）。
        closePointerInside = indicatorEl.matches(":hover");
        // 閉じる間は下の要素へ押下を通す（点とサークルの当たり要素も含める）。
        for (const el of [indicatorEl, dotEl, ringHitEl, textEl]) {
            if (el) el.style.pointerEvents = "none";
        }
        // 幅だけを元の大きさへ戻し、点とサークルの大きさと位置は保つ。
        indicatorEl.style.width = baseGeom.w + "px";
        closing = true;
        collapseTimer = window.setTimeout(finish, 200);
    };

    const deferCollapse = () => {
        hideDueAt = Date.now() + 150;
        armHideTimer();
    };

    // 拡張後の幅を測る。表示中の要素の遷移を止めずに測るため、画面外の複製で測る。
    // 複製はインジケータのレイヤー内に置く（統合側の監視が無視する範囲のため、測定が再同期を起こさない）。
    const measureFullWidth = () => {
        const probe = indicatorEl.cloneNode(true);
        probe.style.position = "fixed";
        probe.style.left = "-9999px";
        probe.style.top = "0";
        probe.style.visibility = "hidden";
        probe.style.transition = "none";
        probe.style.width = "max-content";
        (indicatorEl.parentElement || document.body).append(probe);
        // 端数の切り捨てでテキストが省略されないよう、幅に少し余裕を持たせる。
        const layout = probe.offsetWidth + 2;
        const rect = probe.getBoundingClientRect().width;
        probe.remove();
        return { layout, rect };
    };

    // 右へ広げると大半が画面外に出て、左へ広げれば収まる場合だけ反転する。
    const decideFlip = (baseRect, fullRectW) => {
        const vp = window.visualViewport;
        const vpLeft = vp?.offsetLeft || 0;
        const vpRight = vpLeft + (vp?.width || window.innerWidth);
        if ((baseRect.left + fullRectW) - vpRight <= fullRectW / 2) return false;
        return baseRect.right - fullRectW >= vpLeft;
    };

    // 拡張の表示内容はステータスとランクの2面で、表示中の面の色が点に、
    // もう一方の色がサークルに移る。
    const applyView = () => {
        if (!textEl) return;
        const entry = entries[0] || null;
        textEl.textContent = expandView === "rank" && entry ? entry.label : presenceLines().join(" ");
        if (dotEl) dotEl.style.background = expandView === "rank" && entry ? entry.color : "";
        if (ringSvg && entry) {
            const statusColor = STATUS_COLORS[settings.presence?.state];
            ringSvg.style.color = expandView === "rank" && statusColor ? statusColor : entry.color;
        }
    };

    // 表示面の切替では、文字は即座に入れ替わり、幅だけが遷移で追随する。
    // 遷移の間は文字を切り取らず、ピルの幅より外でも全文が見える状態にする。
    const setExpandedWidth = () => {
        if (!indicatorEl) return;
        indicatorEl.classList.add("switching");
        indicatorEl.style.width = measureFullWidth().layout + "px";
        window.clearTimeout(switchTimer);
        switchTimer = window.setTimeout(() => indicatorEl?.classList.remove("switching"), 220);
    };

    // インジケータ自体がバー状に広がる。左端（反転時は右端）と点の位置は元のまま、
    // 縦の形状（高さと上下位置）は折りたたみ時から変えない。
    const expand = (anchor, view, viaTouch = false, instant = false, startWidth = null) => {
        if (!indicatorEl || !overlay || overlay.style.display === "none") return;
        window.clearTimeout(hideTimer);
        hideDueAt = 0;
        window.clearTimeout(collapseTimer);
        closing = false;
        closePointerInside = false;
        const wasExpanded = expanded;
        expandSource = anchor;
        expandView = view;
        expandTouch = viaTouch;
        // 常時拡張の面切替は、縮み切った時点で面を入れ替えるため適用を遅らせる。
        const deferView = wasExpanded && settings.alwaysExpanded;
        faceSwitchPending = deferView;
        if (!deferView) applyView();
        textEl.hidden = false;
        if (instant) indicatorEl.classList.add("no-anim");
        if (!wasExpanded) {
            indicatorEl.style.pointerEvents = "";
            for (const el of [dotEl, ringHitEl, textEl]) {
                if (el) el.style.pointerEvents = "";
            }
            indicatorEl.classList.remove("switching");
            if (!baseGeom) {
                baseGeom = {
                    w: indicatorEl.offsetWidth,
                    h: indicatorEl.offsetHeight,
                    left: indicatorEl.offsetLeft,
                    top: indicatorEl.offsetTop,
                    right: indicatorEl.offsetParent ? indicatorEl.offsetParent.offsetWidth - indicatorEl.offsetLeft - indicatorEl.offsetWidth : -2,
                };
            }
            const baseRect = indicatorEl.getBoundingClientRect();
            // 点とサークルの大きさと位置が折りたたみ時と一致するよう、拡張後の
            // 大きさと位置を先に固定し、遷移させるのは幅と背景・枠の色だけにする。
            if (!instant) indicatorEl.style.transition = "background-color 0.18s ease-out, border-color 0.18s ease-out";
            indicatorEl.style.width = (startWidth ?? baseGeom.w) + "px";
            indicatorEl.style.height = baseGeom.h + "px";
            indicatorEl.classList.add("expanded");
            const full = measureFullWidth();
            expandFlipped = decideFlip(baseRect, full.rect);
            indicatorEl.classList.toggle("flipped", expandFlipped);
            if (!expandFlipped) {
                indicatorEl.style.left = (baseGeom.left - 3) + "px";
                indicatorEl.style.right = "auto";
            } else {
                indicatorEl.style.right = (baseGeom.right - 3) + "px";
            }
            indicatorEl.style.top = baseGeom.top + "px";
            void indicatorEl.offsetWidth;
            if (!instant) indicatorEl.style.transition = "";
            indicatorEl.style.width = full.layout + "px";
            expanded = true;
            expandedHost = host;
            expandedImgW = image.offsetWidth;
            expandedImgH = image.offsetHeight;
        } else if (settings.alwaysExpanded) {
            // 常時拡張の面切替は、一度ヘッドの幅まで縮めてから面を入れ替え、
            // 新しい面の幅へ広げ直す。2面の幅が近いと差分の遷移では動きが
            // 見えないため、他所の展開と同じ動きを通す。
            window.clearTimeout(switchTimer);
            indicatorEl.classList.remove("switching");
            indicatorEl.style.width = baseGeom.w + "px";
            switchTimer = window.setTimeout(() => {
                faceSwitchPending = false;
                if (!expanded) return;
                applyView();
                setExpandedWidth();
            }, 190);
        } else {
            // 表示面の切替では、幅の差分だけを遷移させる。
            setExpandedWidth();
        }
        if (instant) {
            void indicatorEl.offsetWidth;
            indicatorEl.classList.remove("no-anim");
        }
        for (const path of paths) path.removeAttribute("aria-describedby");
        anchor.setAttribute("aria-describedby", textEl.id);
    };

    // ホバーで開いている間は、ポインタのある側の面へ追随する。
    // クリックで切り替えた直後は、ポインタが反対側へ移るまで追随を抑える。
    // 常時拡張では追随せず、クリックだけで切り替える。
    const followTo = (side, anchor) => {
        if (settings.alwaysExpanded) return;
        if (!expanded || expandTouch) return;
        if (followPin) {
            if (side === followPin.side) return;
            followPin = null;
        }
        if (side !== expandView) expand(anchor, side, false);
    };

    // 押下時の扱い: 開いていれば面を切り替え、面が1つだけなら閉じる。
    // 閉じていれば開き、初期面はタッチではステータス、マウスでは押した側。
    const activate = (anchor, ownView, pointerType) => {
        const views = [];
        if (settings.presence) views.push("status");
        if (entries.length) views.push("rank");
        if (!views.length) return;
        if (expanded) {
            if (views.length === 2) {
                expand(anchor, expandView === "rank" ? "status" : "rank", pointerType === "touch");
                if (pointerType !== "touch") {
                    // クリック直後は、ポインタが反対側へ移るまで位置追随を抑える。
                    followPin = { side: anchor === dotEl ? "status" : "rank" };
                }
            } else collapse();
            return;
        }
        followPin = null;
        expand(anchor, pointerType === "touch" ? "status" : ownView, pointerType === "touch");
    };

    const refreshExpanded = () => {
        if (!expanded || !expandSource) return;
        // 面切替の縮小中は、面と幅への追随を入れ替えの完了まで待つ。
        if (faceSwitchPending) return;
        applyView();
        setExpandedWidth();
    };

    // ホスト側の変化で基準形状が変わった場合は、拡張を作り直して追随させる。
    // 作り直しは現在の幅から広げ直し、広がりかけの動きを途切れさせない。
    // 遅延クローズの期限は作り直しをまたいで保持する。
    const resyncExpanded = () => {
        if (!expanded) return;
        // 面切替の縮小中は作り直さない（完了後の追随で形状は揃う）。
        if (faceSwitchPending) return;
        const source = expandSource;
        const view = expandView;
        const touch = expandTouch;
        const pin = followPin;
        const swallow = swallowClick;
        const hideDue = hideDueAt;
        const width = indicatorEl?.offsetWidth ?? null;
        collapse(true, true);
        followPin = pin;
        swallowClick = swallow;
        if (source && view) expand(source, view, touch, false, width);
        if (hideDue) {
            hideDueAt = hideDue;
            armHideTimer();
        }
    };

    const presenceStateName = () => {
        const state = settings.presence?.state;
        return state ? t('presence.' + state) : '';
    };

    // ステータスメッセージがある場合は、状態名ではなくメッセージを表示する。
    const presenceLines = () => {
        if (settings.presence?.text) return [settings.presence.text];
        return [presenceStateName()].filter(Boolean);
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
        if (gone) collapse();
        else if (settings.alwaysExpanded && !expanded) {
            // 常時拡張は、表示された時点でステータス面（無ければランク面）で開く。
            // 初回表示はアニメーションなしで出し、作り直しの直後だけ直前の幅を
            // 引き継いで、切替中の動きが途切れないようにする。
            const anchor = dotEl || ringHitEl;
            if (anchor) {
                if (carryWidth != null) expand(anchor, settings.presence ? "status" : "rank", false, false, carryWidth);
                else expand(anchor, settings.presence ? "status" : "rank", false, true);
            }
            carryWidth = null;
        }
        else if (expanded && host === expandedHost && image.offsetWidth === expandedImgW && image.offsetHeight === expandedImgH) refreshExpanded();
        else resyncExpanded();
    };

    const clear = () => {
        // 作り直しで広がりかけの表示が途切れないよう、現在の幅を引き継ぐ。
        if (indicatorEl && expanded) carryWidth = indicatorEl.offsetWidth;
        const focused = overlay?.contains(document.activeElement);
        controller?.abort();
        controller = null;
        window.clearTimeout(hideTimer);
        window.clearTimeout(collapseTimer);
        window.clearTimeout(switchTimer);
        faceSwitchPending = false;
        hideDueAt = 0;
        indicatorEl = null;
        headEl = null;
        textEl = null;
        ringHitEl = null;
        expanded = false;
        expandSource = null;
        expandView = null;
        expandTouch = false;
        expandFlipped = false;
        baseGeom = null;
        followPin = null;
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
        refreshExpanded();
    };

    const render = () => {
        clear();
        dotEl = null;
        ringSvg = null;
        entries = settings.enabled === true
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
        indicatorEl = indicator;
        const head = document.createElement("span");
        head.className = "presence-indicator-head";
        headEl = head;
        indicator.append(head);
        textEl = document.createElement("span");
        textEl.id = id + "-bar";
        textEl.className = "presence-indicator-text";
        textEl.setAttribute("role", "tooltip");
        textEl.hidden = true;
        indicator.append(textEl);
        // ホバー中はポインタのある側へ表示を追随させる。
        listen(indicator, "pointermove", event => {
            if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
            const side = event.target === dotEl ? "status" : event.target === ringHitEl ? "rank" : null;
            if (side) followTo(side, side === "rank" ? ringHitEl : dotEl);
        });
        listen(indicator, "pointerleave", () => {
            followPin = null;
            hoverArmed = true;
            deferCollapse();
        });
        // 拡張部分（テキスト側）の押下は、開いた側の操作として面を切り替える。
        listen(indicator, "pointerdown", event => {
            if (!expanded) return;
            if (event.target === dotEl || event.target === ringHitEl) return;
            lastPointerType = event.pointerType || "mouse";
            swallowClick = false;
            if (lastPointerType === "touch") {
                lastTouchAt = performance.now();
                swallowClick = true;
                if (expandSource) activate(expandSource, expandSource === dotEl ? "status" : "rank", "touch");
            }
        });
        listen(indicator, "click", event => {
            if (!expanded) return;
            if (event.target === dotEl || event.target === ringHitEl) return;
            event.preventDefault();
            event.stopPropagation();
            if (swallowClick) { swallowClick = false; return; }
            if (expandSource) activate(expandSource, expandSource === dotEl ? "status" : "rank", lastPointerType);
        });
        const wireHit = (el, ownView) => {
            const index = paths.length;
            el.setAttribute("tabindex", index === 0 ? "0" : "-1");
            listen(el, "pointerdown", event => {
                hoverArmed = true;
                lastPointerType = event.pointerType || "mouse";
                swallowClick = false;
                if (lastPointerType === "touch") {
                    // タッチでは click が拡張で別要素へ移るため、押下時点で切り替える。
                    lastTouchAt = performance.now();
                    swallowClick = true;
                    activate(el, ownView, "touch");
                }
            });
            listen(el, "click", event => {
                event.preventDefault();
                event.stopPropagation();
                if (swallowClick) { swallowClick = false; return; }
                activate(el, ownView, lastPointerType);
            });
            listen(el, "pointerenter", event => {
                if (event.pointerType === "touch") return;
                if (expanded) followTo(ownView, el);
                else if (!closing && hoverArmed) expand(el, ownView, false);
            });
            listen(el, "pointerleave", event => {
                hoverArmed = true;
                if (event.pointerType === "touch") return;
                if (document.activeElement !== el) deferCollapse();
            });
            listen(el, "focus", () => {
                paths.forEach(path => path.setAttribute("tabindex", path === el ? "0" : "-1"));
                // タッチ直後のフォーカスは押下側の表示を上書きしない。
                if (performance.now() - lastTouchAt < 500) return;
                if (expanded) followTo(ownView, el);
                else expand(el, ownView, false);
            });
            listen(el, "blur", deferCollapse);
            listen(el, "keydown", event => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    activate(el, ownView, "mouse");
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
            ringHitEl = hit;
            wireHit(hit, "rank");
            svg.append(line, hit);
            head.append(svg);
        }
        if (settings.presence) {
            dotEl = document.createElement("span");
            dotEl.className = "presence-dot";
            dotEl.setAttribute("role", "button");
            updateDot();
            wireHit(dotEl, "status");
            head.append(dotEl);
        }
        overlay.append(indicator);
        buildHost();
        listen(document, "pointerdown", event => {
            if (!overlay?.contains(event.target)) collapse();
        }, { capture: true });
        listen(document, "keydown", event => {
            if (event.key === "Escape" && expanded) {
                event.preventDefault();
                event.stopPropagation();
                collapse();
            }
        });
        listen(document, "focusin", event => {
            if (expanded && !overlay?.contains(event.target)) collapse();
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
