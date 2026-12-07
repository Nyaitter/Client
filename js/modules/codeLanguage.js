const LANGUAGE_DISPLAY = {
    javascript: 'JavaScript',
    typescript: 'TypeScript',
    python: 'Python',
    rust: 'Rust',
    go: 'Go',
    java: 'Java',
    c: 'C',
    cpp: 'C++',
    csharp: 'C#',
    ruby: 'Ruby',
    php: 'PHP',
    html: 'HTML',
    css: 'CSS',
    json: 'JSON',
    yaml: 'YAML',
    sql: 'SQL',
    shell: 'Shell',
    markdown: 'Markdown',
    text: 'Text',
};

const LANGUAGE_ALIASES = {
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    node: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    python3: 'python',
    rb: 'ruby',
    rs: 'rust',
    golang: 'go',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    console: 'shell',
    shellscript: 'shell',
    yml: 'yaml',
    md: 'markdown',
    markdown: 'markdown',
    h: 'c',
    hpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    'c++': 'cpp',
    cplusplus: 'cpp',
    cs: 'csharp',
    'c#': 'csharp',
    html5: 'html',
    json5: 'json',
    jsonc: 'json',
    mysql: 'sql',
    postgres: 'sql',
    postgresql: 'sql',
    sqlserver: 'sql',
    text: 'text',
    txt: 'text',
    plain: 'text',
};

export function normalizeCodeLanguage(raw) {
    const token = String(raw || '').trim().split(/\s+/)[0] || '';
    const cleaned = token.replace(/^\.+/, '').toLowerCase();
    if (!cleaned) return { id: 'text', name: LANGUAGE_DISPLAY.text };
    const id = LANGUAGE_ALIASES[cleaned] || (LANGUAGE_DISPLAY[cleaned] ? cleaned : null);
    if (id) return { id, name: LANGUAGE_DISPLAY[id] };
    if (/^[a-z0-9+#-]{1,24}$/.test(cleaned)) {
        return { id: cleaned, name: token.slice(0, 24) };
    }
    return { id: 'text', name: LANGUAGE_DISPLAY.text };
}

function countMatches(code, pattern) {
    const matches = code.match(pattern);
    return matches ? matches.length : 0;
}

const LANGUAGE_RULES = {
    javascript: [
        [/\b(const|let|var)\s+[\w${\[]/g, 4],
        [/\bfunction\s+\w*\s*\(/g, 5],
        [/=>/g, 4],
        [/\b(console\.(log|warn|error|info)|document\.|window\.|addEventListener|querySelector|getElementById)\b/g, 5],
        [/\b(import|export)\s+[\w*{]/g, 4],
        [/\brequire\s*\(['"]/g, 5],
        [/\b(await|async)\b/g, 3],
        [/\b(new\s+Promise|Promise\.|setTimeout|setInterval)\b/g, 4],
        [/===|!==/g, 3],
        [/`[^`]*\$\{[^}]+\}[^`]*`/g, 4],
        [/\b(JSON\.|Object\.|Array\.|Math\.)/g, 3],
        [/\bclass\s+\w+\s*(extends\s+\w+)?\s*\{/g, 3],
        [/\b(return|throw|new)\b/g, 1],
    ],
    typescript: [
        [/\binterface\s+\w+/g, 8],
        [/\btype\s+\w+\s*=/g, 7],
        [/:\s*(string|number|boolean|void|any|unknown|never|string\[\]|number\[\])\b/g, 5],
        [/\bimplements\s+\w+/g, 6],
        [/\b(public|private|protected|readonly)\s+\w+\s*[:(=]/g, 4],
        [/\benum\s+\w+\s*\{/g, 6],
        [/\bas\s+(const|\w+)/g, 3],
        [/:\s*(Record|Array|Promise)<[^>]+>/g, 5],
        [/\)\s*:\s*(Promise<|\w+(\[\])?)\s*=>/g, 4],
    ],
    python: [
        [/^def\s+\w+\s*\(/gm, 6],
        [/^class\s+\w+(\(.*\))?:/gm, 5],
        [/^import\s+[\w.]+/gm, 5],
        [/^from\s+[\w.]+\s+import\s+/gm, 6],
        [/\bprint\s*\(/g, 4],
        [/\bif\s+__name__\s*==\s*['"]__main__['"]/g, 8],
        [/\bself\./g, 4],
        [/\b(None|True|False)\b/g, 2],
        [/\belif\b/g, 4],
        [/\blambda\b/g, 4],
        [/\bwith\s+\w+.*:/g, 3],
        [/\b(async def|await)\b/g, 4],
        [/\bfor\s+\w+\s+in\s+\w+\s*:/g, 4],
        [/\braise\s+\w+/g, 3],
        [/:\s*$/gm, 1],
    ],
    rust: [
        [/\bfn\s+\w+\s*\(/g, 7],
        [/\blet\s+(mut\s+)?\w+\s*(:[^=]+)?=/g, 4],
        [/\bimpl\s+\w+/g, 6],
        [/\bstruct\s+\w+\s*\{/g, 6],
        [/\benum\s+\w+\s*\{/g, 5],
        [/\bmatch\s+\w+\s*\{/g, 6],
        [/->\s*[\w&<>]+/g, 4],
        [/::\w+/g, 3],
        [/\bprintln!\s*\(/g, 6],
        [/\buse\s+[\w:]+;/g, 5],
        [/\bpub\s+(fn|struct|enum|impl|mod|use|const)\b/g, 4],
        [/&str\b/g, 4],
        [/\b(Some|None|Ok|Err)\s*\(/g, 3],
        [/#\[derive\(/g, 7],
    ],
    go: [
        [/^package\s+\w+/gm, 10],
        [/\bfunc\s+main\s*\(/g, 8],
        [/\bfunc\s+\w+\s*\(/g, 6],
        [/:=/g, 4],
        [/\bfmt\.\w+/g, 6],
        [/\bimport\s*\(/g, 5],
        [/\bgo\s+\w+\(/g, 4],
        [/\bdefer\s+\w/g, 5],
        [/\bchan\s+\w/g, 5],
        [/\bif\s+err\s*!=\s*nil/g, 7],
    ],
    java: [
        [/\bpublic\s+static\s+void\s+main/g, 10],
        [/\bSystem\.out\.println/g, 8],
        [/\bimport\s+java\./g, 7],
        [/\bpublic\s+(class|interface|enum)\s+\w+/g, 6],
        [/\bprivate\s+\w+\s+\w+\s*;/g, 4],
        [/@Override/g, 6],
        [/\bnew\s+[A-Z]\w+\s*\(/g, 3],
        [/\bString\s+\w+\s*=/g, 3],
        [/\bvoid\s+\w+\s*\(/g, 3],
    ],
    c: [
        [/#include\s*<[\w./]+>/g, 6],
        [/\bint\s+main\s*\(/g, 8],
        [/\bprintf\s*\(/g, 6],
        [/\bmalloc\s*\(/g, 6],
        [/\b(void|int|char|long|short|unsigned|float|double)\s+\*?\s*\w+\s*\(/g, 3],
        [/#define\s+\w+/g, 5],
        [/\breturn\s+0\s*;/g, 3],
    ],
    cpp: [
        [/std::/g, 6],
        [/\bcout\s*<</g, 7],
        [/\bcin\s*>>/g, 6],
        [/\bnamespace\s+\w+/g, 7],
        [/\btemplate\s*</g, 7],
        [/\bclass\s+\w+\s*(:\s*(public|private))?\s*\{/g, 4],
        [/\bvirtual\s+\w/g, 5],
        [/\bnullptr\b/g, 4],
        [/#include\s*<(iostream|vector|string|map|algorithm|memory)>/g, 7],
    ],
    csharp: [
        [/\busing\s+System\b/g, 7],
        [/\bConsole\.WriteLine/g, 8],
        [/\bnamespace\s+[\w.]+/g, 5],
        [/\bpublic\s+class\s+\w+/g, 5],
        [/\bstring\s+\w+\s*=/g, 3],
        [/\bvar\s+\w+\s*=/g, 3],
        [/\bget\s*;\s*set\s*;/g, 6],
        [/\bList<\w+>/g, 5],
        [/\bTask<\w+>/g, 4],
    ],
    ruby: [
        [/^def\s+\w+/gm, 5],
        [/^end\s*$/gm, 2],
        [/\bputs\s/g, 5],
        [/\brequire\s+['"]/g, 5],
        [/\.each\s*(do|\{)/g, 5],
        [/\bdo\s*\|[^|]*\|/g, 5],
        [/\battr_(accessor|reader|writer)\b/g, 6],
        [/\belsif\b/g, 5],
        [/\bnil\b/g, 2],
        [/#\{[^}]+\}/g, 4],
        [/\bclass\s+\w+\s*<\s*\w+/g, 5],
    ],
    php: [
        [/<\?php/g, 12],
        [/\$\w+\s*=/g, 4],
        [/\becho\s+/g, 5],
        [/->\w+/g, 3],
        [/\bfunction\s+\w+\s*\(/g, 3],
        [/\bforeach\s*\(/g, 5],
        [/\bnamespace\s+[\w\\]+;/g, 5],
        [/array\s*\(/g, 3],
    ],
    html: [
        [/<!DOCTYPE/i, 10],
        [/<html[\s>]/i, 10],
        [/<(head|body)[\s>]/i, 8],
        [/<\/(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])>/g, 4],
        [/<(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])(\s[^>]*)?>/g, 3],
        [/<(img|input|br|hr|link|meta)(\s[^>]*)?\/?>/g, 3],
    ],
    css: [
        [/[\w.#:\-\[\]]+\s*\{[^}]{0,400}:\s*[^;}]+;/g, 5],
        [/@(media|import|keyframes|font-face)\b/g, 6],
        [/:\s*(hover|focus|active|before|after)\b/g, 3],
        [/\b(color|background|margin|padding|display|font-size|border|position|flex|grid)\s*:/g, 3],
        [/!important/g, 5],
    ],
    yaml: [
        [/^[\w.-]+\s*:\s+[^\s#]/gm, 3],
        [/^---\s*$/gm, 5],
        [/^-\s+\S/gm, 2],
        [/^[\w.-]+\s*:\s*$/gm, 2],
    ],
    sql: [
        [/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE|TRUNCATE)\b/i, 6],
        [/\b(FROM|WHERE|JOIN|LEFT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|SET)\b/gi, 3],
    ],
    shell: [
        [/^#!.*\b(bash|sh|zsh)\b/m, 12],
        [/\becho\s+["']/g, 4],
        [/\b(if|then|fi|elif|for|while|do|done|case|esac)\b/g, 3],
        [/\$\{?\w+\}?/g, 2],
        [/\|\s*(grep|awk|sed|cut|sort|uniq|head|tail|xargs)\b/g, 4],
        [/^\s*(export|alias|source)\s+\w+/gm, 4],
        [/`[^`]+`|\$\([^)]+\)/g, 3],
    ],
    markdown: [
        [/^#{1,6}\s+\S/gm, 4],
        [/\[.+\]\(https?:\/\//g, 4],
        [/^>\s+\S/gm, 3],
        [/^\s*[-*+]\s+\S/gm, 2],
        [/^\|.+\|$/gm, 3],
        [/^```/gm, 5],
        [/^\d+\.\s+\S/gm, 2],
    ],
};

function scoreLanguage(code, language) {
    const rules = LANGUAGE_RULES[language] || [];
    let score = 0;
    for (const [pattern, weight] of rules) {
        const count = countMatches(code, pattern);
        if (count > 0) score += weight * Math.min(count, 3);
    }
    return score;
}

export function detectCodeLanguage(code) {
    const source = String(code || '');
    const trimmed = source.trim();
    if (!trimmed) return { id: 'text', name: LANGUAGE_DISPLAY.text, score: 0 };
    if (/^[{[]/.test(trimmed)) {
        try {
            JSON.parse(trimmed);
            return { id: 'json', name: LANGUAGE_DISPLAY.json, score: 100 };
        } catch (_) { /* fall through to scoring */ }
    }
    const scores = {};
    for (const language of Object.keys(LANGUAGE_RULES)) {
        scores[language] = scoreLanguage(source, language);
    }
    if (scores.typescript >= 6 && scores.typescript >= scores.javascript) {
        return { id: 'typescript', name: LANGUAGE_DISPLAY.typescript, score: scores.typescript };
    }
    if (scores.cpp >= 6 && scores.cpp >= scores.c) {
        return { id: 'cpp', name: LANGUAGE_DISPLAY.cpp, score: scores.cpp };
    }
    let best = 'text';
    let bestScore = 0;
    for (const language of Object.keys(scores)) {
        if (scores[language] > bestScore) {
            best = language;
            bestScore = scores[language];
        }
    }
    if (best === 'markdown' && bestScore < 8) {
        best = 'text';
        bestScore = 0;
    }
    if (bestScore < 6) return { id: 'text', name: LANGUAGE_DISPLAY.text, score: bestScore };
    return { id: best, name: LANGUAGE_DISPLAY[best] || best, score: bestScore };
}

export function isLikelyCode(text) {
    const source = String(text || '');
    const trimmed = source.trim();
    if (!trimmed) return false;
    if (/^```/.test(trimmed)) return true;
    const lines = trimmed.split('\n');
    if (lines.length < 2) {
        if (/^#!/.test(trimmed) || /^<\?php/.test(trimmed)) return true;
        if (/^[{[]/.test(trimmed)) {
            try {
                JSON.parse(trimmed);
                return true;
            } catch (_) { return false; }
        }
        return false;
    }
    const detected = detectCodeLanguage(trimmed);
    if (detected.id === 'text' || detected.score < 8) return false;
    const proseLines = lines.filter((line) => {
        if (line.trim().length < 40) return false;
        if (/[{}\[\]();=<>:"'`#$\\]/.test(line)) return false;
        const words = line.trim().split(/\s+/);
        return words.length >= 6;
    }).length;
    if (proseLines >= Math.ceil(lines.length / 2)) return false;
    return true;
}
