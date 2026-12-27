import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('Modern Style preserves the Liquid Glass refraction and fallback', () => {
    const css = readFileSync(new URL('../css/modernStyle.css', import.meta.url), 'utf8');
    assert.match(css, /--nui-glass-floating-filter:\s*blur\(1\.12px\) saturate\(175%\);/);
    assert.match(css, /--nui-glass-overlay-filter:\s*blur\(6\.4px\) saturate\(150%\);/);
    assert.match(css, /--nui-glass-bar-filter:\s*blur\(2\.4px\) saturate\(160%\);/);
    assert.match(css, /--nui-glass:\s*color-mix\(in srgb, var\(--nui-surface\) 85%, transparent\);/);
    assert.match(css, /html\[data-ui-style="modern"\]:where\(\[data-modern-glass-refraction\]\)\s*\{\s*--nui-glass:\s*transparent;/);
    assert.doesNotMatch(css, /#left-nav::before/);
});
