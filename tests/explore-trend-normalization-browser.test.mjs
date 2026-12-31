import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('explore classifies the common trends list once and prefers nonempty category lists', { timeout: 60000 }, async (t) => {
    const client = await openClient();
    t.after(client.close);
    const outcome = await client.page.evaluate(async () => {
        const { mountExploreScreen, invalidateExploreTrends } = await import('/js/screens/explore/controller.js');
        const { readExploreTrendsCache } = await import('/js/modules/exploreTrendsState.js');
        const topicNames = Array.from({ length: 15 }, (_, index) => `Topic ${index}`);
        const hashtagNames = topicNames.map((name) => `#${name}`);
        const results = [];
        for (const shape of ['common', 'array', 'explicit hashtags', 'explicit tags', 'explicit both']) {
            let reads = 0;
            const item = (name) => ({
                get tag_name() { reads++; return name; },
                occurrence_count: 1,
            });
            const common = topicNames.flatMap((name, index) => [item(name), item(hashtagNames[index])]);
            const data = shape === 'array' ? common : { trends: common, hashtags: [], tags: [] };
            if (shape === 'explicit hashtags' || shape === 'explicit both') data.hashtags = [{ tag_name: '#Featured' }];
            if (shape === 'explicit tags' || shape === 'explicit both') data.tags = [{ tag_name: 'Featured' }];

            invalidateExploreTrends();
            globalThis.NyaitterClientInstance = { posts: { getTrendingHashtags: async () => data } };
            await mountExploreScreen();
            const panel = document.getElementById('explore-trends-container');
            if (!panel.querySelector('.trend-item')) {
                await new Promise((resolve) => {
                    const observer = new MutationObserver(() => {
                        if (!panel.querySelector('.trend-item')) return;
                        observer.disconnect();
                        resolve();
                    });
                    observer.observe(panel, { childList: true });
                });
            }
            const topicLinks = [...panel.querySelectorAll('.trend-item')];
            const { hashtags, tags } = readExploreTrendsCache();
            results.push({
                shape,
                reads,
                tags: tags.map((entry) => entry.tag_name),
                hashtags: hashtags.map((entry) => entry.tag_name),
                topicLinks: topicLinks.map((link) => link.getAttribute('href')),
            });
        }
        return { results, topicNames, hashtagNames };
    });

    const { results, topicNames, hashtagNames } = outcome;
    const topicLinks = topicNames.map((name) => `#search/${encodeURIComponent(name)}`);
    const featuredLinks = ['#search/Featured'];
    assert.deepEqual(results, [
        { shape: 'common', reads: 60, tags: topicNames, hashtags: hashtagNames, topicLinks },
        { shape: 'array', reads: 60, tags: topicNames, hashtags: hashtagNames, topicLinks },
        { shape: 'explicit hashtags', reads: 60, tags: topicNames, hashtags: ['#Featured'], topicLinks },
        { shape: 'explicit tags', reads: 30, tags: ['Featured'], hashtags: hashtagNames, topicLinks: featuredLinks },
        { shape: 'explicit both', reads: 0, tags: ['Featured'], hashtags: ['#Featured'], topicLinks: featuredLinks },
    ]);
    assert.deepEqual(client.errors, []);
});
