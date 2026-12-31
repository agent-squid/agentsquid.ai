// Immutable frames let visitors seek or replay without re-running earlier actions.
const prompt = (text, ...agents) => ({ text, agents });
const reply = (agent, text, state) => ({ agent, text, state });
const question = prompt('Why did checkout charge twice?', 'claude');
const finding = reply('claude', 'A timeout retries the payment with a new ID.');
const fix = reply('claude', 'Fixed the retry to reuse the original ID. Tests still needed.');
const limit = reply('claude', 'Usage limit reached', 'limit');
const history = [question, finding, fix, limit];
const tests = prompt('Add a regression test for that retry.', 'codex');
const review = prompt('Review the retry fix before release.', 'claude', 'codex');
const pending = agent => reply(agent, 'Reviewing changes…', 'busy');
const verdict = reply('claude', 'The ID now survives a timeout. Safe to retry.');
const started = [review, pending('claude'), pending('codex')];
const reviewed = [review, verdict, reply('codex', 'One edge case left. Test two simultaneous retries.')];
const build = [prompt('Build the release candidate.', 'codex'), reply('codex', 'Build passed. Ready to deploy.')];
const follow = prompt('Run the checkout tests again.', 'codex');

export const journeys = {
  handoff: [
    { hint: 'Send a prompt to create #checkout with Claude.', action: 'Send', send: true, draft: question, messages: [] },
    { hint: 'Claude is tracing the duplicate charge.', action: 'See diagnosis', messages: [question] },
    { hint: 'The retry uses a new payment ID.', action: 'See fix', messages: [question, finding] },
    { hint: 'Claude fixed the retry. The fix still needs a test.', action: 'Continue', messages: [question, finding, fix] },
    { hint: 'Claude hit its limit. Pin the diagnosis for Codex.', action: 'Pin diagnosis', messages: history, pin: finding },
    { hint: 'Include the fix too, so Codex knows what changed.', action: 'Pin fix', messages: history, pins: [finding], pin: fix },
    { hint: 'Keep the topic and switch to Codex.', action: 'Switch to Codex', messages: history, pins: [finding, fix] },
    { hint: 'Send both pinned replies with the next prompt.', action: 'Send', send: true, messages: history, pins: [finding, fix], draft: tests },
    { hint: 'Codex is testing the retry with the pinned context.', action: 'See result', messages: [...history, tests] },
    { hint: 'Codex used the two replies to finish the job.', messages: [...history, tests, reply('codex', 'Test passed. Two attempts, one charge.')] }
  ].map(frame => ({
    ...frame,
    usage: { claude: frame.messages.includes(limit) ? 100 : 95, codex: 20 }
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
