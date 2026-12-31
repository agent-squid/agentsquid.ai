// Immutable frames let visitors seek or replay without re-running earlier actions.
const prompt = (text, ...agents) => ({ text, agents });
const reply = (agent, text, state) => ({ agent, text, state });
const question = prompt('Order #4821 was charged twice after a timeout. Can you trace the retry?', 'claude');
const finding = reply('claude', 'The first charge succeeded, but the response timed out. checkout.ts creates a new idempotency key on each retry, so the processor accepts both charges.');
const patch = prompt('Reuse the same key for retries of a payment attempt.', 'claude');
const fix = reply('claude', 'Moved key creation outside the retry loop in checkout.ts. A new payment attempt still gets its own key.');
const requestTest = prompt('Add a regression test for a timeout after the first charge succeeds.', 'claude');
const limit = reply('claude', 'Usage limit reached', 'limit');
const diagnosis = [question, finding];
const patched = [...diagnosis, patch, fix];
const history = [...patched, requestTest, limit];
const tests = prompt('Test the timeout fix. Verify that retrying only charges the customer once.', 'codex');
const review = prompt('Review the retry fix before release.', 'claude', 'codex');
const pending = (agent, text = 'Reviewing the retry fix…') => reply(agent, text, 'busy');
const verdict = reply('claude', 'The ID now survives a timeout. Safe to retry.');
const started = [review, pending('claude'), pending('codex')];
const reviewed = [review, verdict, reply('codex', 'One edge case left. Test two simultaneous retries.')];
const build = [prompt('Build the release candidate.', 'codex'), reply('codex', 'Build passed. Ready to deploy.')];
const follow = prompt('Run the checkout tests again.', 'codex');

export const journeys = {
  handoff: [
    { hint: 'Ask Claude to investigate a duplicate charge in #checkout.', action: 'Send', send: true, draft: question, messages: [] },
    { hint: 'Claude is tracing the payment retry.', action: 'See diagnosis', duration: 1600, messages: [question, pending('claude', 'Tracing the payment retry…')] },
    { hint: 'Ask Claude to keep the same key across retries.', action: 'Send', send: true, draft: patch, messages: diagnosis },
    { hint: 'Claude is updating the retry loop.', action: 'See fix', duration: 1600, messages: [...diagnosis, patch, pending('claude', 'Moving key creation outside the retry loop…')] },
    { hint: 'Ask for a test that reproduces the timeout.', action: 'Send', send: true, draft: requestTest, messages: patched },
    { hint: 'The test request is in. Claude is nearly out of quota.', action: 'See response', duration: 1600, messages: [...patched, requestTest, pending('claude', 'Checking the existing timeout tests…')] },
    { hint: 'Claude hit its limit. Pin the diagnosis for Codex.', action: 'Pin diagnosis', messages: history, pin: finding },
    { hint: 'Include the fix too, so Codex knows what changed.', action: 'Pin fix', messages: history, pins: [finding], pin: fix },
    { hint: 'Keep the topic and switch to Codex.', action: 'Switch to Codex', messages: history, pins: [finding, fix] },
    { hint: 'Send both pinned replies with the next prompt.', action: 'Send', send: true, messages: history, pins: [finding, fix], switchFrom: 'claude', duration: 6400, draft: tests },
    { hint: 'Codex is testing the retry with the pinned context.', action: 'See result', duration: 1600, messages: [...history, tests, pending('codex', 'Running the timeout regression test…')] },
    { hint: 'Codex used the two replies to finish the job.', messages: [...history, tests, reply('codex', 'Added a test that drops the first response after payment succeeds. It passed. Two requests, one charge.')] }
  ].map(frame => ({
    ...frame,
    usage: { claude: frame.messages.includes(limit) ? 100 : frame.messages.includes(fix) ? 99 : frame.messages.includes(finding) ? 97 : 95, codex: 20 }
  })),
  parallel: [
    { hint: 'Add Codex to get a second review of the same fix.', action: 'Add Codex', draft: prompt(review.text, 'claude'), messages: [fix] },
    { hint: 'One send starts both reviews.', action: 'Send to both', send: true, draft: review, messages: [fix] },
    { hint: 'Both agents are working in #checkout.', action: 'See first reply', messages: started },
    { hint: 'Claude finished. Codex is still reviewing.', action: 'Compare', messages: [review, verdict, pending('codex')] },
    { hint: 'Codex caught a case Claude missed.', messages: reviewed }
  ],
  mobile: [
    { hint: 'The review is on your desktop. Take it with you.', action: 'Open phone', messages: reviewed },
    { hint: 'Swipe right across the phone composer to return to #checkout.', action: 'Show swipe', messages: reviewed, phone: build, phoneTopic: 'release', swipe: true },
    { hint: 'Same thread on both screens. Send from the phone.', action: 'Send', send: true, messages: reviewed, phone: reviewed, draft: follow },
    { hint: 'Your phone prompt appeared on desktop too.', action: 'See results', messages: [...reviewed, follow], synced: true },
    { hint: 'Both screens show the same test result.', messages: [...reviewed, follow, reply('codex', 'All 24 checkout tests passed.')], synced: true }
  ]
};
