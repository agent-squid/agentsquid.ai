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

// Keep the native changed-file list, expandable diffs and pinned context in sync.
function changeReply(text, edits) {
  const files = edits.map(([path]) => ({ path, status: 'M' }));
  const diff = edits.map(([path, line, before, after]) =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -${line} +${line} @@\n-${before}\n+${after}\n`
  ).join('');
  return { ...reply('claude', text), context: [{
    name: 'GitDiff', files, diff, additions: files.length, deletions: files.length
  }] };
}
const implement = prompt('Reject expired coupons at checkout and add a test.', 'claude');
const coupon = changeReply('Checkout now rejects expired coupons. The new test passes.', [
  ['coupon.ts', 12, 'return enabled;', 'return enabled && now <= expiresAt;'],
  ['coupon.test.ts', 24, 'it.todo("rejects expired coupons");', 'it("rejects expired coupons", () => expect(valid(expiry + 1)).toBe(false));']
]);
const askReview = prompt('Review the pinned changes. Check the expiry boundary.', 'codex');
const feedback = reply('codex', 'At exactly expiresAt, the coupon still works. The deadline is exclusive. Use < instead of <= and test the exact timestamp.');
const address = prompt('Check this feedback against the spec. If it holds up, fix it and rerun the tests.', 'claude');
const corrected = changeReply('Confirmed. The spec says the coupon expires at the cutoff. I reproduced the failure, changed the comparison and tested before, at and after expiry. All three cases pass.', [
  ['coupon.ts', 12, 'return enabled && now <= expiresAt;', 'return enabled && now < expiresAt;'],
  ['coupon.test.ts', 24, 'it("rejects expired coupons", () => expect(valid(expiry + 1)).toBe(false));', 'it.each([-1, 0, 1])("expiry offset %i", ms => expect(valid(expiry + ms)).toBe(ms < 0));']
]);
const implemented = [implement, coupon];
const critiqued = [...implemented, askReview, feedback];

const stories = {
  handoff: [
    { hint: 'Ask Claude to investigate a duplicate charge in #checkout.', action: 'Send', send: true, draft: question, messages: [] },
    { hint: 'Claude is tracing the payment retry.', action: 'See diagnosis', duration: 1600, messages: [question, pending('claude', 'Tracing the payment retry…')] },
    { hint: 'Ask Claude to keep the same key across retries.', action: 'Send', send: true, draft: patch, messages: diagnosis },
    { hint: 'Claude is updating the retry loop.', action: 'See fix', duration: 1600, messages: [...diagnosis, patch, pending('claude', 'Moving key creation outside the retry loop…')] },
    { hint: 'Ask for a test that reproduces the timeout.', action: 'Send', send: true, draft: requestTest, messages: patched },
    { hint: 'The test request is in. Claude is nearly out of quota.', action: 'See response', duration: 1600, messages: [...patched, requestTest, pending('claude', 'Checking the existing timeout tests…')] },
    { hint: 'Claude hit its usage limit. Keep the same topic and switch agents.', action: 'Switch to Codex', duration: 3200, messages: history },
    { hint: 'Codex is taking over in #checkout. Choose which replies to share.', action: 'Choose context', messages: history, switchFrom: 'claude', draft: prompt('', 'codex'), duration: 4600 },
    { hint: 'Pin Claude’s latest fix so Codex knows what changed.', action: 'Pin fix', messages: history, recipients: ['codex'], pin: fix },
    { hint: 'Go back to the earlier diagnosis and pin it too.', action: 'Pin diagnosis', messages: history, recipients: ['codex'], pins: [fix], pin: finding },
    { hint: 'Send both replies to Codex with the test request.', action: 'Send', send: true, messages: history, pins: [fix, finding], duration: 5600, draft: tests },
    { hint: 'Codex is testing the retry with the pinned context.', action: 'See result', duration: 1600, messages: [...history, tests, pending('codex', 'Running the timeout regression test…')] },
    { hint: 'Codex used the two replies to finish the job.', messages: [...history, tests, reply('codex', 'Added a test that drops the first response after payment succeeds. It passed. Two requests, one charge.')] }
  ].map(frame => ({
    ...frame,
    usage: { claude: frame.messages.includes(limit) ? 100 : frame.messages.includes(fix) ? 99 : frame.messages.includes(finding) ? 97 : 95, codex: 20 }
  })),
  parallel: [
    { hint: 'Add Codex to get a second review of the same fix.', action: 'Add Codex', draft: prompt(review.text, 'claude'), messages: [fix] },
    { hint: 'Add ,@codex to send one prompt to both agents.', addAgent: true, duration: 7600, action: 'Send to both', send: true, draft: review, messages: [fix] },
    { hint: 'Both agents are working in #checkout.', action: 'See first reply', messages: started },
    { hint: 'Claude finished. Codex is still reviewing.', action: 'Compare', messages: [review, verdict, pending('codex')] },
    { hint: 'Codex caught a case Claude missed.', messages: reviewed }
  ].map(frame => ({ ...frame, recipients: frame.draft?.agents || review.agents })),
  review: [
    { hint: 'Ask Claude to implement the checkout rule.', draft: implement, send: true, action: 'Send', messages: [] },
    { hint: 'Claude edits the validator and its test.', messages: [implement, pending('claude', 'Testing expired coupons…')], duration: 1800, action: 'See changes' },
    { hint: 'Pin Claude’s reply and changed files for review.', messages: implemented, pin: coupon, action: 'Pin changes', duration: 6200 },
    { hint: 'Send the pinned changes to Codex in the same topic.', messages: implemented, pins: [coupon], switchFrom: 'claude', draft: askReview, send: true, action: 'Send to Codex', duration: 7600 },
    { hint: 'Codex checks the implementation against the spec.', messages: [...implemented, askReview, pending('codex', 'Checking the cutoff time…')], action: 'See review', duration: 2000 },
    { hint: 'Codex found a boundary bug. Pin the review for Claude.', messages: critiqued, pin: feedback, action: 'Pin review', duration: 6500 },
    { hint: 'Ask Claude to verify the finding before making a change.', messages: critiqued, pins: [feedback], switchFrom: 'codex', draft: address, send: true, action: 'Send to Claude', duration: 8700 },
    { hint: 'Claude reproduces the bug and runs the regression tests.', messages: [...critiqued, address, pending('claude', 'Testing just before, at and after expiry…')], action: 'See fix', duration: 2200 },
    { hint: 'Claude fixed the cutoff and verified all three cases.', messages: [...critiqued, address, corrected] }
  ],
  mobile: [
    { hint: 'The review is on your desktop. Take it with you.', action: 'Open phone', messages: reviewed },
    { hint: 'Swipe right across the phone composer to return to #checkout.', action: 'Show swipe', messages: reviewed, phone: build, phoneTopic: 'release', swipe: true },
    { hint: 'Same thread on both screens. Send from the phone.', action: 'Send', send: true, messages: reviewed, phone: reviewed, draft: follow },
    { hint: 'Your phone prompt appeared on desktop too.', action: 'See results', messages: [...reviewed, follow], synced: true },
    { hint: 'Both screens show the same test result.', messages: [...reviewed, follow, reply('codex', 'All 24 checkout tests passed.')], synced: true }
  ]
};

// Short walkthroughs reuse the same chat history as the longer stories.

export const catalog = {
  handoff: {
    tab: 'Handoff', category: 'Agents', title: 'Switch agents mid-task',
    description: 'Keep working with Codex when Claude hits a usage limit.',
    keywords: 'quota ran out of tokens rate limit resume continue context',
    steps: ['Switch to Codex in the same topic when Claude reaches its limit.', 'Pin Claude’s latest fix, then scroll up and pin the earlier diagnosis.', 'Check that two replies are ready, then ask Codex to test the fix.'],
    related: ['pins', 'parallel'], frames: stories.handoff
  },
  review: {
    tab: 'Review', category: 'Code review', title: 'Get a second opinion on a change',
    description: 'Have Codex check Claude’s edits, then send the findings back.',
    keywords: 'cross review diff files bug feedback',
    steps: ['Ask Claude to implement a change and add a test.', 'Pin the reply with the changed files and ask Codex to check an edge case.', 'Pin the review and ask Claude to verify the finding before editing.'],
    related: ['feedback', 'pins'], frames: stories.review
  },
  parallel: {
    tab: 'Parallel', category: 'Agents', title: 'Ask two agents at once',
    description: 'Send one prompt to Claude and Codex and compare their answers.',
    keywords: 'broadcast parallel multiple simultaneous both',
    steps: ['Start a prompt for Claude.', 'Add Codex as a second recipient before sending.', 'Compare both replies in the same topic.'],
    related: ['review', 'handoff'], frames: stories.parallel
  },
  mobile: {
    tab: 'Mobile', category: 'Mobile', title: 'Continue a desktop chat on your phone',
    description: 'Send a follow-up from your phone and see the result on both screens.',
    keywords: 'mobile remote sync devices',
    steps: ['Open the same Squid workspace on your phone.', 'Switch to the topic you were using on desktop.', 'Send your follow-up and check the reply on either device.'],
    related: ['swipe', 'handoff'], frames: stories.mobile
  },
  pins: {
    category: 'Context', title: 'Pin multiple replies',
    description: 'Give another agent the exact messages it needs for the next task.',
    keywords: 'pin context share history attach messages',
    steps: ['Choose Codex in the current topic.', 'Pin the latest fix, then the earlier diagnosis.', 'Send your prompt with both replies selected.'],
    related: ['handoff', 'review'], frames: stories.handoff.slice(7)
  },
  feedback: {
    category: 'Code review', title: 'Verify a reviewer’s feedback',
    description: 'Reproduce a reported bug before changing the code.',
    keywords: 'fix review comments regression test',
    steps: ['Pin the reviewer’s finding.', 'Ask the original agent to check it against the spec.', 'Check that the tests cover both sides of the boundary.'],
    related: ['review', 'parallel'], frames: stories.review.slice(5)
  },
  swipe: {
    category: 'Mobile', title: 'Switch topics with a swipe',
    description: 'Return to a recent conversation from the phone composer.',
    keywords: 'gesture mobile navigation previous chat',
    steps: ['Swipe right across the message composer.', 'Check the topic name and conversation before sending your next message.'],
    related: ['mobile', 'pins'], frames: [stories.mobile[1], { messages: reviewed, phone: reviewed, hint: "You’re back in #checkout on both screens." }]
  }
};
export const journeys = Object.fromEntries(Object.entries(catalog).map(([id, item]) => [id, item.frames]));
