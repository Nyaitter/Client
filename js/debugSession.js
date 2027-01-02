// 診断用には文字列やオブジェクトを保持しない。起動時の失敗も残すため最初に実行する。
(() => {
    'use strict';
    if (window.NyaitterDebugSession) return;
    const base = new URL('.', document.baseURI).href;
    // ページ URL、追加されたスクリプトや sourceURL の任意文字列をログに含めない。
    const scripts = new Set(['bootstrap.js', 'config.js', 'i18n.js', 'login.js', 'emoji.js']);
    // The production shell executes only the build's boot and dist assets.
    // Keep the old source-file allowlist in standalone development mode,
    // not in the initial script for a bundled client.
    if (typeof NYAITTER_BUNDLED === 'undefined') {
        function registerScripts(directory, names) {
            for (const name of names.trim().split(/\s+/)) scripts.add(directory + '/' + name + '.js');
        }
        registerScripts('js', `
            app appShell appShellLogin appShellModals dom events icons iconsExtra main routeTable router
            screenManager screenRegistry state
        `);
        registerScripts('js/modules', `
            accountActions advancedTheme advancedThemeEditor advertising appWindow attachDragState auth authModals
            auxiliaryCaches cache cacheIndex callView calls callsCore clientVersion codeLanguage
            codeLanguageDetect composer composerAttach composerDrafts composerFiles composerMenus composerSubmit debugExport dm
            dmCrypto dmDock dmKeyCode dmModals dmText dmUnread dockGestures dockKeyboard editPost
            editor emojiPicker exploreTrendsState format hashtagSuggest hub hubEmoji i18n imageModal
            imageModalTransition joinedGroups markdownEditorShim mentionText modalAnimate modalHistory modernGlass
            navUnreadCounts networkUsage notifications nyarkdown nyarkdownSpecial pagination pollModal pollView postActions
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
            adminScreen callScreen clientVersionsScreen docDetailScreen docsApiScreen
            docsPortalScreen exploreScreen groupScreen hubScreen likesStarsScreen notificationsScreen
            nyaitterAuthScreen postActivityScreen postDetailScreen profileScreen ruleScreen searchScreen
            settingsScreen timelineScreen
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
    }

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
        try {
            if (arg instanceof Error || arg instanceof DOMException || Error.isError?.(arg)) return errors.get(Object.getPrototypeOf(arg)) || 'Error';
        } catch { /* exotic thrown value */ }
        return 'object';
    }

    const build = /\/dist\/([a-f0-9]{16})\/startup\.js$/.exec(document.getElementById('boot-module')?.src || '')?.[1];

    function source(url, line, column) {
        if (typeof url !== 'string' || !url.startsWith(base)) return;
        let file = url.slice(base.length).split(/[?#]/, 1)[0];
        // Bundled code has hashed names; do not include arbitrary URL components.
        if (file === 'dist/' + build + '/startup.js') file = 'startup.js';
        else if (file.startsWith('dist/' + build + '/') && /^[a-zA-Z0-9_-]+\.[A-Z0-9]{8}\.js$/.test(file.split('/').at(-1))) file = 'lazy-chunk';
        else if (/^boot-globals\.[a-f0-9]{16}\.js$/.test(file)) file = 'boot-globals';
        else if (!scripts.has(file)) return;
        const position = n => Number.isSafeInteger(+n) && +n >= 0 && +n <= 1000000 ? +n : 0;
        return { file, line: position(line), column: position(column) };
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
    // Shared error feedback. This is deliberately in the first script, not in a
    // lazy bundle: even the error toast's chunk or the startup module can fail.
    const incidents = [];
    const descriptions = {
        error: 'Unexpected JavaScript exception',
        rejection: 'Unhandled promise rejection',
        chunk: 'Client module load failed',
        startup: 'Client startup failed',
    };
    const seen = new WeakSet();
    let feedback, recoverChunk, fatal = false;
    const node = id => document.getElementById(id);
    const localized = (key, fallback) => {
        const text = window.NyaitterI18n?.t(key);
        return text && text !== key ? text : fallback;
    };
    function details(time = new Date()) {
        return {
            format: 1, captured: time.toISOString(), build: build || 'unknown',
            environment: {
                online: navigator.onLine, touch: navigator.maxTouchPoints > 0,
                engine: /iPhone|iPad|iPod|AppleWebKit(?!.*Chrome)/.test(navigator.userAgent) ? 'WebKit' :
                    /Chrome/.test(navigator.userAgent) ? 'Blink' : /Firefox/.test(navigator.userAgent) ? 'Gecko' : 'other',
            },
            incidents: incidents.map(({ key, ...entry }) => entry),
        };
    }
    function refreshDetails() {
        node('mainjs-error-text').textContent = incidents.map(item =>
            [item.time, item.type + ' / ' + item.code,
                ...item.frames.map(frame => frame.file + ':' + frame.line + ':' + frame.column),
                item.count > 1 ? '×' + item.count : ''].filter(Boolean).join('\n')).join('\n\n');
    }
    function openDetails() {
        node('boot-error-toast').hidden = true;
        const dialog = node('mainjs-error-dialog');
        refreshDetails();
        if (!dialog.open) dialog.showModal();
    }
    function notify(failedStartup) {
        if (failedStartup) {
            fatal = true;
            node('boot-error-toast').hidden = true;
            const loading = node('loading-overlay');
            loading.classList.remove('hidden');
            loading.setAttribute('aria-hidden', 'false');
            loading.setAttribute('aria-busy', 'false');
            loading.dataset.failed = 'true';
            node('boot-status').textContent = localized('error.app.body', 'Nyaitterで問題が発生しました');
            node('boot-retry-btn').hidden = false;
            node('boot-error-details').hidden = false;
            return;
        }
        const allowed = () => !fatal && !node('mainjs-error-dialog').open;
        const fallback = () => { if (allowed()) node('boot-error-toast').hidden = false; };
        if (!allowed()) return;
        if (!feedback) fallback();
        else feedback(openDetails, allowed).catch(fallback);
    }
    function report(reason, code = 'error', event) {
        const startup = code === 'startup';
        try {
            const object = reason !== null && typeof reason === 'object';
            if (object && seen.has(reason) && !startup) return;
            if (object) seen.add(reason);
            const frames = [];
            const primary = source(event?.filename, event?.lineno, event?.colno);
            if (primary) frames.push(primary);
            let stack = '';
            try { if (typeof reason?.stack === 'string') stack = reason.stack; } catch {}
            for (const frame of stack.split('\n', 15)) {
                const match = /(https?:\/\/[^\s)]+):(\d+):(\d+)\)?$/.exec(frame);
                const site = match && source(match[1], match[2], match[3]);
                if (site && !frames.some(x => x.file === site.file && x.line === site.line && x.column === site.column)) frames.push(site);
                if (frames.length >= 8) break;
            }
            const type = kind(reason);
            // Store only fixed codes and allowlisted source locations, never the
            // thrown message, stack string, page URL, request, or user data.
            code = ['error', 'rejection', 'chunk', 'startup'].includes(code) ? code : 'error';
            let chunkHash;
            if (code === 'chunk' && typeof reason?.message === 'string') {
                const url = /Failed to fetch dynamically imported module:\s*(https?:\/\/[^\s]+)/i.exec(reason.message)?.[1];
                if (url?.startsWith(base + 'dist/' + build + '/')) {
                    const relative = url.slice((base + 'dist/' + build + '/').length);
                    chunkHash = /^[a-zA-Z0-9_-]{1,64}\.([A-Z0-9]{8})\.js$/.exec(relative)?.[1];
                }
            }
            const key = JSON.stringify([type, code, frames, chunkHash]);
            const last = incidents.at(-1);
            if (last && last.key === key && Date.now() - Date.parse(last.time) < 5000) {
                last.count++;
                if (node('mainjs-error-dialog').open) refreshDetails();
                if (startup) notify(true);
                return;
            }
            incidents.push({ time: new Date().toISOString(), type, code, message: descriptions[code], frames, chunkHash, count: 1, key });
            if (incidents.length > 20) incidents.shift();
            if (node('mainjs-error-dialog').open) refreshDetails();
            notify(startup);
        } catch {
            // A custom thrown object (including getters/proxies) must never
            // stop the error feedback handler or cause a reporting loop.
            try { notify(startup); } catch { /* incomplete startup DOM */ }
        }
    }
    window.NyaitterErrorFeedback = {
        configure({ toast, recover }) { feedback = toast; recoverChunk = recover; },
        report,
    };
    window.addEventListener('DOMContentLoaded', () => {
        node('boot-error-toast').onclick = openDetails;
        node('boot-error-details').onclick = openDetails;
        node('mainjs-error-close').onclick = () => node('mainjs-error-dialog').close();
        node('mainjs-error-reload').onclick = node('boot-retry-btn').onclick = () => location.reload();
        node('mainjs-error-save').onclick = () => requestExport(false);
    }, { once: true });
    window.addEventListener('keydown', event => {
        if (node('mainjs-error-dialog')?.open && !node('debug-export')?.open && (event.key === 'Escape' || event.key === 'Tab')) {
            event.stopImmediatePropagation();
        }
    }, true);

    function ignored(message, filename = '') {
        return /extension:\/\/|challenges\.cloudflare\.com|cloudflareinsights\.com|beacon\.min\.js/.test(filename)
            || /^ResizeObserver loop/i.test(message || '') || (!filename && message === 'Script error.');
    }
    window.addEventListener('error', event => {
        if (event instanceof ErrorEvent) {
            record('window.error', [event.message, event.error], source(event.filename, event.lineno, event.colno));
            if (!ignored(event.message, event.filename) && !window.__nyaitterChunkReloading) {
                const startup = !feedback && ['startup.js', 'boot-globals'].includes(source(event.filename)?.file);
                report(event.error || event.message, startup ? 'startup' : 'error', event);
            }
        } else if (event.target instanceof Element) {
            const tag = event.target.localName;
            const site = tag === 'script' ? source(event.target.src, 0, 0) : undefined;
            record('resource.' + (['script', 'link', 'img', 'video', 'audio'].includes(tag) ? tag : 'other'), [], site);
            if (event.target.id === 'boot-module' && !window.nuiBootRetry?.() && !window.__nyaitterChunkReloading)
                report(null, 'startup');
        }
    }, true);
    window.addEventListener('unhandledrejection', event => {
        record('unhandledrejection', [event.reason]);
        let message;
        try {
            if (recoverChunk?.(event.reason) || window.__nyaitterChunkReloading) {
                event.preventDefault();
                return;
            }
            message = event.reason?.message;
        } catch {}
        if (!ignored(typeof message === 'string' ? message : '')) report(event.reason, 'rejection');
    });
    window.addEventListener('nyaitter-bootstrap-error', event => report(event.detail, 'startup'));
    for (const name of ['online', 'offline', 'pageshow', 'pagehide', 'nyaitter-bootstrap-error']) {
        window.addEventListener(name, () => record(name, []));
    }
    function jsonEntry(name, data) {
        return { name: name + '.json', data: JSON.stringify(data, null, 2) };
    }
    async function downloadFallbackZip() {
        // Startup may have failed before the full exporter could mount. Use
        // the same ZIP format and safe diagnostics/console members, without
        // needing a lazy asset or taking a screenshot.
        try {
            const time = new Date();
            if (!globalThis.NyaitterZipWriter) await import(new URL('js/zipWriter.js', base).href);
            const blob = await globalThis.NyaitterZipWriter([
                jsonEntry('console', window.NyaitterDebugSession()),
                jsonEntry('settings', { unavailable: true }),
                jsonEntry('diagnostics', { ...details(time), screenshot: null,
                    screenshotMask: 'masked', redactions: ['untrusted log arguments', 'free text', 'account identifiers'] }),
            ]);
            const link = document.createElement('a');
            link.download = 'Nyaitter_Debug_' + time.toISOString().replace(/:/g, '-') + '.zip';
            link.href = URL.createObjectURL(blob);
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        } catch {
            window.alert(localized('debug.failed', '診断ファイルの保存に失敗しました'));
        }
    }
    function requestExport(confirmFallback = true) {
        if (node('debug-export')) return;
        if (!window.dispatchEvent(new Event('nyaitter:debug-export', { cancelable: true }))) return;
        if (confirmFallback && !window.confirm(localized('debug.logs_only',
            '診断機能を読み込めません。内容を伏せたログだけをこの端末に保存しますか？'))) return;
        void downloadFallbackZip();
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
    window.NyaitterDebugSession.details = details;
    window.NyaitterDebugSession.downloadFallbackZip = downloadFallbackZip;
    window.NyaitterDebugSession.requestExport = requestExport;
})();

(() => {
    'use strict';
    const logos = '#nav-logo .nav-logo-img, .mobile-sidebar-logo .nav-logo-img, #page-header .home-header-logo';
    let press;
    let suppress;
    let suppressUntil = 0;

    function request() { window.NyaitterDebugSession.requestExport(); }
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
