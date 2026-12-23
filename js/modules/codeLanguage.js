export const LANGUAGE_DISPLAY = {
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

