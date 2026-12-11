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

// 得点に効くのは3件までなので、数えるのも3件で止める。
function countMatches(code, pattern) {
    let count = 0;
    pattern.lastIndex = 0;
    let match;
    while (count < 3 && (match = pattern.exec(code)) !== null) {
        // 全体一致でない規則は、捕捉した部分も含めた数が件数になる。
        if (!pattern.global) return Math.min(match.length, 3);
        count++;
        if (match[0] === '') pattern.lastIndex++;
    }
    pattern.lastIndex = 0;
    return count;
}

const LANGUAGE_RULES = {
    javascript: [
        [/\b(const|let|var)\s+[\w${\[]/g, 4, 'w:const,let,var'],
        [/\bfunction\s+\w*\s*\(/g, 5, 'w:function'],
        [/=>/g, 4, 's:=>'],
        [/\b(console\.(log|warn|error|info)|document\.|window\.|addEventListener|querySelector|getElementById)\b/g, 5, 'w:console,document,window,addEventListener,querySelector,getElementById'],
        [/\b(import|export)\s+[\w*{]/g, 4, 'w:import,export'],
        [/\brequire\s*\(['"]/g, 5, 'w:require'],
        [/\b(await|async)\b/g, 3, 'w:await,async'],
        [/\b(new\s+Promise|Promise\.|setTimeout|setInterval)\b/g, 4, 'w:Promise,setTimeout,setInterval'],
        [/===|!==/g, 3, 's:===,!=='],
        [/`[^`]*\$\{[^}]+\}[^`]*`/g, 4, 'a:`,${'],
        [/\b(JSON\.|Object\.|Array\.|Math\.)/g, 3, 'w:JSON,Object,Array,Math'],
        [/\bclass\s+\w+\s*(extends\s+\w+)?\s*\{/g, 3, 'w:class'],
        [/\b(return|throw|new)\b/g, 1, 'w:return,throw,new'],
    ],
    typescript: [
        [/\binterface\s+\w+/g, 8, 'w:interface'],
        [/\btype\s+\w+\s*=/g, 7, 'w:type'],
        [/:\s*(string|number|boolean|void|any|unknown|never|string\[\]|number\[\])\b/g, 5, 'w:string,number,boolean,void,any,unknown,never'],
        [/\bimplements\s+\w+/g, 6, 'w:implements'],
        [/\b(public|private|protected|readonly)\s+\w+\s*[:(=]/g, 4, 'w:public,private,protected,readonly'],
        [/\benum\s+\w+\s*\{/g, 6, 'w:enum'],
        [/\bas\s+(const|\w+)/g, 3, 'w:as'],
        [/:\s*(Record|Array|Promise)<[^>]+>/g, 5, 'w:Record,Array,Promise'],
        [/\)\s*:\s*(Promise<|\w+(\[\])?)\s*=>/g, 4, 's:=>'],
    ],
    python: [
        [/^def\s+\w+\s*\(/gm, 6, 'w:def'],
        [/^class\s+\w+(\(.*\))?:/gm, 5, 'w:class'],
        [/^import\s+[\w.]+/gm, 5, 'w:import'],
        [/^from\s+[\w.]+\s+import\s+/gm, 6, 'w:import'],
        [/\bprint\s*\(/g, 4, 'w:print'],
        [/\bif\s+__name__\s*==\s*['"]__main__['"]/g, 8, 'w:__name__'],
        [/\bself\./g, 4, 's:self.'],
        [/\b(None|True|False)\b/g, 2, 'w:None,True,False'],
        [/\belif\b/g, 4, 'w:elif'],
        [/\blambda\b/g, 4, 'w:lambda'],
        [/\bwith\s+\w+.*:/g, 3, 'w:with'],
        [/\b(async def|await)\b/g, 4, 'w:async,await'],
        [/\bfor\s+\w+\s+in\s+\w+\s*:/g, 4, 'w:for'],
        [/\braise\s+\w+/g, 3, 'w:raise'],
        [/:\s*$/gm, 1, 's::'],
    ],
    rust: [
        [/\bfn\s+\w+\s*\(/g, 7, 'w:fn'],
        [/\blet\s+(mut\s+)?\w+\s*(:[^=]+)?=/g, 4, 'w:let'],
        [/\bimpl\s+\w+/g, 6, 'w:impl'],
        [/\bstruct\s+\w+\s*\{/g, 6, 'w:struct'],
        [/\benum\s+\w+\s*\{/g, 5, 'w:enum'],
        [/\bmatch\s+\w+\s*\{/g, 6, 'w:match'],
        [/->\s*[\w&<>]+/g, 4, 's:->'],
        [/::\w+/g, 3, 's:::'],
        [/\bprintln!\s*\(/g, 6, 'w:println'],
        [/\buse\s+[\w:]+;/g, 5, 'w:use'],
        [/\bpub\s+(fn|struct|enum|impl|mod|use|const)\b/g, 4, 'w:pub'],
        [/&str\b/g, 4, 's:&str'],
        [/\b(Some|None|Ok|Err)\s*\(/g, 3, 'w:Some,None,Ok,Err'],
        [/#\[derive\(/g, 7, 's:#[derive'],
    ],
    go: [
        [/^package\s+\w+/gm, 10, 'w:package'],
        [/\bfunc\s+main\s*\(/g, 8, 'w:func'],
        [/\bfunc\s+\w+\s*\(/g, 6, 'w:func'],
        [/:=/g, 4, 's::='],
        [/\bfmt\.\w+/g, 6, 's:fmt.'],
        [/\bimport\s*\(/g, 5, 'w:import'],
        [/\bgo\s+\w+\(/g, 4, 'w:go'],
        [/\bdefer\s+\w/g, 5, 'w:defer'],
        [/\bchan\s+\w/g, 5, 'w:chan'],
        [/\bif\s+err\s*!=\s*nil/g, 7, 'w:err'],
    ],
    java: [
        [/\bpublic\s+static\s+void\s+main/g, 10, 'w:main'],
        [/\bSystem\.out\.println/g, 8, 's:System.out.println'],
        [/\bimport\s+java\./g, 7, 's:java.'],
        [/\bpublic\s+(class|interface|enum)\s+\w+/g, 6, 'w:public'],
        [/\bprivate\s+\w+\s+\w+\s*;/g, 4, 'w:private'],
        [/@Override/g, 6, 'w:Override'],
        [/\bnew\s+[A-Z]\w+\s*\(/g, 3, 'w:new'],
        [/\bString\s+\w+\s*=/g, 3, 'w:String'],
        [/\bvoid\s+\w+\s*\(/g, 3, 'w:void'],
    ],
    c: [
        [/#include\s*<[\w./]+>/g, 6, 's:#include'],
        [/\bint\s+main\s*\(/g, 8, 'w:main'],
        [/\bprintf\s*\(/g, 6, 'w:printf'],
        [/\bmalloc\s*\(/g, 6, 'w:malloc'],
        [/\b(void|int|char|long|short|unsigned|float|double)\s+\*?\s*\w+\s*\(/g, 3, 'w:void,int,char,long,short,unsigned,float,double'],
        [/#define\s+\w+/g, 5, 's:#define'],
        [/\breturn\s+0\s*;/g, 3, 'w:return'],
    ],
    cpp: [
        [/std::/g, 6, 's:std::'],
        [/\bcout\s*<</g, 7, 'w:cout'],
        [/\bcin\s*>>/g, 6, 'w:cin'],
        [/\bnamespace\s+\w+/g, 7, 'w:namespace'],
        [/\btemplate\s*</g, 7, 'w:template'],
        [/\bclass\s+\w+\s*(:\s*(public|private))?\s*\{/g, 4, 'w:class'],
        [/\bvirtual\s+\w/g, 5, 'w:virtual'],
        [/\bnullptr\b/g, 4, 'w:nullptr'],
        [/#include\s*<(iostream|vector|string|map|algorithm|memory)>/g, 7, 's:#include'],
    ],
    csharp: [
        [/\busing\s+System\b/g, 7, 'w:System'],
        [/\bConsole\.WriteLine/g, 8, 'w:Console'],
        [/\bnamespace\s+[\w.]+/g, 5, 'w:namespace'],
        [/\bpublic\s+class\s+\w+/g, 5, 'w:public'],
        [/\bstring\s+\w+\s*=/g, 3, 'w:string'],
        [/\bvar\s+\w+\s*=/g, 3, 'w:var'],
        [/\bget\s*;\s*set\s*;/g, 6, 'w:get'],
        [/\bList<\w+>/g, 5, 's:List<'],
        [/\bTask<\w+>/g, 4, 's:Task<'],
    ],
    ruby: [
        [/^def\s+\w+/gm, 5, 'w:def'],
        [/^end\s*$/gm, 2, 'w:end'],
        [/\bputs\s/g, 5, 'w:puts'],
        [/\brequire\s+['"]/g, 5, 'w:require'],
        [/\.each\s*(do|\{)/g, 5, 's:.each'],
        [/\bdo\s*\|[^|]*\|/g, 5, 'w:do'],
        [/\battr_(accessor|reader|writer)\b/g, 6, 'w:attr_accessor,attr_reader,attr_writer'],
        [/\belsif\b/g, 5, 'w:elsif'],
        [/\bnil\b/g, 2, 'w:nil'],
        [/#\{[^}]+\}/g, 4, 's:#{'],
        [/\bclass\s+\w+\s*<\s*\w+/g, 5, 'w:class'],
    ],
    php: [
        [/<\?php/g, 12, 's:<?php'],
        [/\$\w+\s*=/g, 4, 's:$'],
        [/\becho\s+/g, 5, 'w:echo'],
        [/->\w+/g, 3, 's:->'],
        [/\bfunction\s+\w+\s*\(/g, 3, 'w:function'],
        [/\bforeach\s*\(/g, 5, 'w:foreach'],
        [/\bnamespace\s+[\w\\]+;/g, 5, 'w:namespace'],
        [/array\s*\(/g, 3, 'w:array'],
    ],
    html: [
        [/<!DOCTYPE/i, 10, 'W:doctype'],
        [/<html[\s>]/i, 10, 'W:html'],
        [/<(head|body)[\s>]/i, 8, 'W:head,body'],
        [/<\/(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])>/g, 4, 'W:div,span,p,ul,li,ol,table,section,article,header,footer,nav,main,form,button,a,h1,h2,h3,h4,h5,h6'],
        [/<(div|span|p|ul|li|ol|table|section|article|header|footer|nav|main|form|button|a|h[1-6])(\s[^>]*)?>/g, 3, 'W:div,span,p,ul,li,ol,table,section,article,header,footer,nav,main,form,button,a,h1,h2,h3,h4,h5,h6'],
        [/<(img|input|br|hr|link|meta)(\s[^>]*)?\/?>/g, 3, 'W:img,input,br,hr,link,meta'],
    ],
    css: [
        [/[\w.#:\-\[\]]+\s*\{[^}]{0,400}:\s*[^;}]+;/g, 5, 'a:{,:,;'],
        [/@(media|import|keyframes|font-face)\b/g, 6, 'w:media,import,keyframes,font'],
        [/:\s*(hover|focus|active|before|after)\b/g, 3, 'w:hover,focus,active,before,after'],
        [/\b(color|background|margin|padding|display|font-size|border|position|flex|grid)\s*:/g, 3, 'w:color,background,margin,padding,display,font,border,position,flex,grid'],
        [/!important/g, 5, 's:!important'],
    ],
    yaml: [
        [/^[\w.-]+\s*:\s+[^\s#]/gm, 3, 's::'],
        [/^---\s*$/gm, 5, 's:---'],
        [/^-\s+\S/gm, 2, 's:-'],
        [/^[\w.-]+\s*:\s*$/gm, 2, 's::'],
    ],
    sql: [
        [/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE|TRUNCATE)\b/i, 6, 'W:select,insert,update,delete,create,alter,drop,truncate'],
        [/\b(FROM|WHERE|JOIN|LEFT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|LIMIT|VALUES|SET)\b/gi, 3, 'W:from,where,join,group,order,having,limit,values,set'],
    ],
    shell: [
        [/^#!.*\b(bash|sh|zsh)\b/m, 12, 's:#!'],
        [/\becho\s+["']/g, 4, 'w:echo'],
        [/\b(if|then|fi|elif|for|while|do|done|case|esac)\b/g, 3, 'w:if,then,fi,elif,for,while,do,done,case,esac'],
        [/\$\{?\w+\}?/g, 2, 's:$'],
        [/\|\s*(grep|awk|sed|cut|sort|uniq|head|tail|xargs)\b/g, 4, 'w:grep,awk,sed,cut,sort,uniq,head,tail,xargs'],
        [/^\s*(export|alias|source)\s+\w+/gm, 4, 'w:export,alias,source'],
        [/`[^`]+`|\$\([^)]+\)/g, 3, 's:`,$('],
    ],
    markdown: [
        [/^#{1,6}\s+\S/gm, 4, 's:#'],
        [/\[.+\]\(https?:\/\//g, 4, 's:](http'],
        [/^>\s+\S/gm, 3, 's:>'],
        [/^\s*[-*+]\s+\S/gm, 2, 's:-,*,+'],
        [/^\|.+\|$/gm, 3, 's:|'],
        [/^```/gm, 5, 's:```'],
        [/^\d+\.\s+\S/gm, 2, 's:.'],
    ],
};

// 各規則の3つ目は、一致するなら必ず含まれる語や文字列。
// 含まれていない規則は本文を走査せずに除く。
// w はそのままの語、W は小文字化した語、s はどれか1つ、a は全部。
const COMPILED_RULES = {};
for (const [language, rules] of Object.entries(LANGUAGE_RULES)) {
    COMPILED_RULES[language] = rules.map(([pattern, weight, guard]) => ({
        pattern,
        weight,
        guardKind: guard[0],
        guardValues: guard.slice(2).split(','),
    }));
}

function guardPasses(rule, code, words, lowerWords) {
    const values = rule.guardValues;
    if (rule.guardKind === 'a') {
        for (const value of values) if (!code.includes(value)) return false;
        return true;
    }
    const set = rule.guardKind === 'w' ? words : rule.guardKind === 'W' ? lowerWords : null;
    for (const value of values) {
        if (set ? set.has(value) : code.includes(value)) return true;
    }
    return false;
}

function scoreLanguage(code, language, words, lowerWords) {
    const rules = COMPILED_RULES[language] || [];
    let score = 0;
    for (const rule of rules) {
        if (!guardPasses(rule, code, words, lowerWords)) continue;
        score += rule.weight * countMatches(code, rule.pattern);
    }
    return score;
}

// 同じコードブロックは一覧と詳細など複数回描かれるため、結果を控える。
const detectCache = new Map();
const DETECT_CACHE_LIMIT = 256;
const DETECT_CACHE_MAX_LENGTH = 4096;

export function detectCodeLanguage(code) {
    const source = String(code || '');
    const trimmed = source.trim();
    if (!trimmed) return { id: 'text', name: LANGUAGE_DISPLAY.text, score: 0 };
    const cacheable = source.length <= DETECT_CACHE_MAX_LENGTH;
    if (cacheable) {
        const cached = detectCache.get(source);
        if (cached) return { ...cached };
    }
    const result = detectCodeLanguageScored(source, trimmed);
    if (cacheable) {
        if (detectCache.size >= DETECT_CACHE_LIMIT) {
            detectCache.delete(detectCache.keys().next().value);
        }
        detectCache.set(source, result);
    }
    return { ...result };
}

function detectCodeLanguageScored(source, trimmed) {
    if (/^[{[]/.test(trimmed)) {
        try {
            JSON.parse(trimmed);
            return { id: 'json', name: LANGUAGE_DISPLAY.json, score: 100 };
        } catch (_) { /* fall through to scoring */ }
    }
    const words = new Set();
    const lowerWords = new Set();
    for (const word of source.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []) {
        if (words.has(word)) continue;
        words.add(word);
        lowerWords.add(word.toLowerCase());
    }
    const scores = {};
    for (const language of Object.keys(LANGUAGE_RULES)) {
        scores[language] = scoreLanguage(source, language, words, lowerWords);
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
