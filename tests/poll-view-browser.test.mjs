import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openClient } from './support/client-harness.mjs';

test('poll refresh preserves an unchanged form and shows the latest results', { timeout: 60000 }, async t => {
    const client = await openClient();
    t.after(client.close);
    const outcome = await client.page.evaluate(async () => {
        const { renderPostPoll } = await import('/js/modules/pollView.js');
        const { setCurrentUser } = await import('/js/state.js');
        setCurrentUser({ id: 17 });
        const host = document.createElement('div');
        document.body.append(host);
        const poll = {
            id: 1, title: 'Question', show_results_before_voting: true, allow_other: true,
            options: [{ id: 2, text: 'First choice', percentage: 30 }],
        };
        renderPostPoll(host, poll);
        const form = host.querySelector('form');
        form.querySelector('.poll-other-radio').click();
        const text = form.querySelector('.post-poll-other-input');
        text.value = 'My answer';
        text.dispatchEvent(new Event('input', { bubbles: true }));
        const observer = new MutationObserver(() => {});
        observer.observe(host, { childList: true, subtree: true });
        const refreshed = { ...poll, options: [{ ...poll.options[0], percentage: 73 }] };
        renderPostPoll(host, refreshed);
        const mutationCount = observer.takeRecords().length;
        observer.disconnect();
        const refreshedForm = host.querySelector('form');
        const retained = refreshedForm === form;
        const draft = refreshedForm.querySelector('.post-poll-other-input').value;
        const canVote = !refreshedForm.querySelector('[type="submit"]').disabled;
        refreshedForm.querySelector('.post-poll-view-results-btn').click();
        const fill = host.querySelector('.post-poll-progress-fill');
        const progress = fill.style.width;
        renderPostPoll(host, structuredClone(refreshed));
        const sameResult = fill === host.querySelector('.post-poll-progress-fill');
        renderPostPoll(host, { ...refreshed, options: [{ ...refreshed.options[0], percentage: 80 }] });
        const changedProgress = host.querySelector('.post-poll-progress-fill').style.width;
        host.remove();
        return { mutationCount, retained, draft, canVote, progress, sameResult, changedProgress };
    });
    assert.deepEqual(outcome, {
        mutationCount: 0, retained: true, draft: 'My answer', canVote: true,
        progress: '73%', sameResult: true, changedProgress: '80%',
    });
});
