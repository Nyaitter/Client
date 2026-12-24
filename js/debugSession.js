// 診断用には文字列やオブジェクトを保持しない。起動時の失敗も残すため最初に実行する。
(() => {
    'use strict';
    if (window.NyaitterDebugSession) return;
    const base = new URL('../', document.currentScript.src).href;
    // ページ URL、追加されたスクリプトや sourceURL の任意文字列をログに含めない。
    const scripts = new Set(['bootstrap.js', 'config.js', 'i18n.js', 'login.js', 'emoji.js']);
    function registerScripts(directory, names) {
        for (const name of names.trim().split(/\s+/)) scripts.add(directory + '/' + name + '.js');
    }
    registerScripts('js', `
        app appShell appShellLogin appShellModals dom events icons iconsExtra main routeTable router
        screenManager screenRegistry state
    `);
    registerScripts('js/modules', `
        accountActions advancedTheme advancedThemeEditor advertising appWindow attachDragState auth authModals
        auxiliaryCaches cache cacheIndex callMembership callView calls callsCore clientVersion codeLanguage
        codeLanguageDetect composer composerAttach composerDrafts composerFiles composerMenus composerSubmit debugExport dm
        dmCrypto dmDock dmKeyCode dmModals dmPaging dmRooms dmText dmUnread dockGestures dockKeyboard editPost
        editor emojiPicker exploreTrendsState format hashtagSuggest hub hubEmoji i18n imageModal
        imageModalTransition joinedGroups markdownEditorShim mentionText modalAnimate modalHistory modernGlass
        networkUsage notifications nyarkdown nyarkdownSpecial pagination pollModal pollView postActions
        postAttachments postMenu postModal postTranslation posts presence profilePageCache pullToRefresh pwa
        qrcode rankAvatar rankAvatarAttributes rankAvatarIntegration rankAvatarRuntime rankTypes realtime
        realtimeClient recommendedUsers replyControlOptions safeUrl scroll share sidebar sidebarDeferred
        sidebarMobile stageManage svgEmoji tabSwipe tabbedView tabs theme translate translateText uploads urlCard
        userInvite userPagination viewTransition
    `);
    registerScripts('js/screens/admin', `
        view
    `);
    registerScripts('js/screens', `
        adminScreen callScreen clientVersionsScreen dmList dmScreen docDetailScreen docsApiScreen
        docsPortalScreen exploreScreen groupScreen hubScreen likesStarsScreen notificationsScreen
        nyaitterAuthScreen postActivityScreen postDetailScreen profileScreen ruleScreen searchScreen
        settingsScreen stagesScreen timelineScreen
    `);
    registerScripts('js/screens/docs', `
        detailController detailView header
    `);
    registerScripts('js/screens/explore', `
        controller
    `);
    registerScripts('js/screens/rule', `
        controller
    `);
    registerScripts('js/screens/settings', `
        config displayRanks formModel homeTabDefinitions homeTabs profileEditor redesign status
    `);
    registerScripts('js/screens/timeline', `
        tabMenu view
    `);
    registerScripts('js/utils', `
        anchorPosition appFeedback badgeTip clipboard debugScreenshot deferredHelpers helpers imageFile inputLimits
        requestTimeout rewardBadgeIcons searchIme userBadges viewport zip
    `);

    const limit = 16384;
    const log = [];
    let count = 0;
    const skipped = [];
    let failed = 0;
    const labels = new Set([
        '[debug] setup failed', '[nyaitter-ui]', '[nyarkdown]', '[startup] status request failed:',
        '[startup] app initialization failed:', '[tabbedView] load more failed:',
        '[tabbedView] error rendering tab:', '[emoji] Custom emoji list could not be loaded:',
        '[calls] media adaptation stats unavailable:', '[calls] device capture failed',
        '[calls] ICE candidate error', '[calls] guest session cleanup failed',
        '[advertising] script load failed:', 'Service Worker registration failed:',
        'Failed to load push notification state:', 'Failed to toggle push notifications:',
        'Session check failed:', 'renderCommunityNoteCard error:', 'dm key state check failed',
        'DMの読み込みに失敗:', 'DM開始エラー:', 'DM送信エラー:', 'DM更新エラー:', 'DM削除エラー:',
        'ポストの読み込みに失敗:', 'ファイル処理エラー:', 'アタッチメントの挿入に失敗しました:',
        'Script error.', 'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications.',
    ]);
    const errors = new Map([Error, TypeError, SyntaxError, RangeError, ReferenceError,
        EvalError, URIError, DOMException].map(type => [type.prototype, type.name]));

    function kind(arg) {
        if (arg === null) return 'null';
        if (typeof arg !== 'object') return typeof arg;
        if (Error.isError?.(arg)) return errors.get(Object.getPrototypeOf(arg)) || 'Error';
        return 'object';
    }

    function source(url, line, column) {
        if (!url?.startsWith(base)) return;
        const file = url.slice(base.length).split(/[?#]/, 1)[0];
        if (!scripts.has(file)) return;
        return { file, line: Number(line), column: Number(column) };
    }

    function callSite() {
        for (const frame of (new Error().stack || '').split('\n', 10)) {
            const match = /(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/.exec(frame);
            if (!match) continue;
            const result = source(match[1], match[2], match[3]);
            if (result) return result;
        }
    }

    function record(level, args, site) {
        const entry = {
            number: count + 1, ms: Math.round(performance.now()), level,
            label: labels.has(args[0]) ? args[0] : undefined,
            argc: args.length, types: args.slice(0, 12).map(kind), site,
        };
        log[count % limit] = JSON.stringify(entry);
        count++;
    }
    for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'dirxml',
        'table', 'assert', 'group', 'groupCollapsed', 'groupEnd', 'time', 'timeLog', 'timeEnd',
        'timeStamp', 'count', 'countReset', 'clear', 'profile', 'profileEnd']) {
        const original = console[name];
        if (typeof original !== 'function') continue;
        try {
            console[name] = function (...args) {
                try {
                    if (name !== 'assert' || !args[0]) record(name, args, callSite());
                } catch { failed++; }
                return Reflect.apply(original, console, args);
            };
        } catch {
            skipped.push(name);
        }
    }
    window.addEventListener('error', event => {
        if (event instanceof ErrorEvent) {
            record('window.error', [event.message, event.error], source(event.filename, event.lineno, event.colno));
        } else if (event.target instanceof Element) {
            const tag = event.target.localName;
            const site = tag === 'script' ? source(event.target.src, 0, 0) : undefined;
            record('resource.' + (['script', 'link', 'img', 'video', 'audio'].includes(tag) ? tag : 'other'), [], site);
        }
    }, true);
    window.addEventListener('unhandledrejection', event => record('unhandledrejection', [event.reason]));
    for (const name of ['online', 'offline', 'pageshow', 'pagehide', 'nyaitter-bootstrap-error']) {
        window.addEventListener(name, () => record(name, []));
    }
    Object.defineProperty(window, 'NyaitterDebugSession', {
        value() {
            const start = count > limit ? count % limit : 0;
            return {
                total: count, failed, limit, dropped: count - log.length, skipped: [...skipped],
                entries: log.slice(start).concat(log.slice(0, start)).map(value => JSON.parse(value)),
            };
        },
    });
})();

(() => {
    'use strict';
    const logos = '#nav-logo .nav-logo-img, .mobile-sidebar-logo .nav-logo-img, #page-header .home-header-logo';
    let press;
    let suppress;
    let suppressUntil = 0;

    function request() {
        if (document.getElementById('debug-export')) return;
        if (!window.dispatchEvent(new Event('nyaitter:debug-export', { cancelable: true }))) return;
        // 起動に失敗して書き出しモジュールに届かない場合も、ログは取り出せるようにする。
        const label = window.NyaitterI18n?.t('debug.logs_only');
        if (!window.confirm(label && label !== 'debug.logs_only' ? label :
            '診断機能を読み込めません。内容を伏せたログだけをこの端末に保存しますか？')) return;
        const blob = new Blob([JSON.stringify(window.NyaitterDebugSession(), null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.download = 'Nyaitter_Debug_' + new Date().toISOString().replace(/:/g, '-') + '.json';
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    window.addEventListener('nyaitter:request-debug', request);
    window.addEventListener('keydown', event => {
        const dialog = document.getElementById('debug-export');
        if (dialog?.open && (event.key === 'Escape' || event.key === 'Tab')) {
            // サイドメニュー等のフォーカス制御よりダイアログを優先する。
            event.stopImmediatePropagation();
            return;
        }
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
            (event.code !== 'KeyD' && event.key.toLowerCase() !== 'd')) return;
        event.preventDefault();
        if (!event.repeat) request();
    }, true);
    function cancel() {
        clearTimeout(press?.timer);
        press = null;
    }
    function openLogo(logo) {
        cancel();
        suppress = logo;
        suppressUntil = performance.now() + 900;
        request();
    }
    document.addEventListener('contextmenu', event => {
        const logo = event.target.closest?.(logos);
        if (!logo) return;
        event.preventDefault();
        openLogo(logo);
    }, true);
    document.addEventListener('pointerdown', event => {
        cancel();
        suppress = null;
        const logo = event.target.closest?.(logos);
        if (!logo || !event.isPrimary || event.button !== 0 || !['touch', 'pen'].includes(event.pointerType)) return;
        const timer = setTimeout(() => {
            if (logo.isConnected) openLogo(logo);
            else cancel();
        }, 550);
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, timer };
    }, true);
    document.addEventListener('pointermove', event => {
        if (press && event.pointerId === press.id &&
            Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancel();
    }, { passive: true, capture: true });
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, cancel, true);
    window.addEventListener('blur', cancel);
    document.addEventListener('click', event => {
        if (suppress && suppress.contains(event.target) && performance.now() < suppressUntil) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
})();
