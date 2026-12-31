import { journeys } from './journeys.js';
import { promptBubble } from './client.js';

const root = document.querySelector('.tour');
const find = selector => root.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let journey, index, timer;
let playing = !reduced.matches;

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function route(topic, agents) {
  return agents.map(agent => ({ topic, agent }));
}

function device(frame, phone) {
  const topic = (phone && frame.phoneTopic) || frame.topic || 'checkout';
  const messages = phone && frame.phone || frame.messages;
  const draft = (!frame.phone || phone) && frame.draft;
  const panel = element('div', phone ? 'device phone' : 'device desktop');
  const bar = element('div', 'bar');
  bar.append(element('span', '', phone ? 'Phone' : 'Desktop'), element('b', '', '#' + topic));
  const chat = element('div', 'thread');
  if (!messages.length) {
    const idle = element('div', 'idle');
    const logo = new Image(64, 64);
    logo.src = 'agent_squid_400.png';
    logo.alt = '';
    idle.append(logo, element('strong', '', 'New topic'), element('span', '', 'Claude Code is ready'));
    chat.append(idle);
  }
  for (const message of messages) {
    if (message.agents) {
      chat.append(promptBubble(message.text, route(topic, message.agents)));
      continue;
    }
    const answer = element('div', 'answer ' + (message.state || ''));
    const label = element('b', '', message.agent === 'claude' ? 'Claude Code' : 'Codex');
    label.dataset.agent = message.agent;
    answer.append(label, document.createTextNode(message.text));
    if (frame.pin === message || frame.pins?.includes(message)) {
      const pin = element(frame.pin === message ? 'button' : 'span', 'pin', frame.pin === message ? '+ Pin' : '✓ Pinned');
      if (frame.pin === message) pin.onclick = advance;
      answer.prepend(pin);
    }
    chat.append(answer);
  }
  const box = element('div', 'compose');
  if (frame.pins) box.append(element('small', '', frame.pins.length + ' pinned'));
  if (draft) {
    box.append(promptBubble(draft.text, route(topic, draft.agents)));
    if (frame.send) {
      const send = element('button', 'send', '↑');
      send.ariaLabel = frame.action;
      send.onclick = advance;
      box.append(send);
    }
  } else {
    box.append(element('span', '', '#' + topic + '  ·  Message…'));
  }
  if (phone && frame.swipe) {
    box.classList.add('swipe');
    box.append(element('span', 'finger'));
    let start;
    box.onpointerdown = event => {
      pause();
      start = event;
      box.setPointerCapture(event.pointerId);
    };
    box.onpointerup = event => {
      if (!start) return;
      const dx = event.clientX - start.clientX;
      if (dx >= 48 && dx >= Math.abs(event.clientY - start.clientY) * 1.5) advance();
      start = null;
    };
    box.onpointercancel = () => { start = null; };
  }
  panel.append(bar, chat, box);
  return panel;
}

function schedule() {
  clearTimeout(timer);
  find('.play').textContent = playing ? 'Ⅱ' : '▶';
  find('.play').ariaLabel = playing ? 'Pause' : 'Play';
  root.classList.toggle('paused', !playing);
  if (playing && !document.hidden) timer = setTimeout(advance, 4600);
}
function pause() {
  playing = false;
  schedule();
}
function advance() {
  show(journey, index + 1);
}
function show(name, step) {
  journey = name;
  index = step;
  const frames = journeys[name];
  const frame = frames[index];
  const last = index === frames.length - 1;
  const stage = find('.stage');
  stage.replaceChildren(device(frame, false));
  if (frame.phone || frame.synced) stage.append(device(frame, true));
  for (const thread of stage.querySelectorAll('.thread')) thread.scrollTop = thread.scrollHeight;
  for (const button of root.querySelectorAll('[data-tour]')) {
    button.setAttribute('aria-pressed', button.dataset.tour === name);
  }
  find('.coach strong').textContent = frame.hint;
  find('.count').textContent = (index + 1) + '/' + frames.length;
  find('.next').textContent = frame.action || 'Replay';
  find('.next').onclick = last ? replay : advance;
  find('.back').disabled = !index;
  find('.steps').replaceChildren(...frames.map((item, i) => {
    const stepButton = element('button', i <= index ? 'filled' : '');
    stepButton.ariaLabel = 'Step ' + (i + 1) + '. ' + item.hint;
    if (i === index) stepButton.setAttribute('aria-current', 'step');
    stepButton.onclick = () => { pause(); show(name, i); find('[aria-current]').focus({preventScroll:true}); };
    return stepButton;
  }));
  if (last) playing = false;
  schedule();
}
function replay() {
  playing = true;
  show(journey, 0);
}
find('.restart').onclick = replay;
find('.back').onclick = () => { pause(); show(journey, index - 1); };
find('.play').onclick = () => {
  if (playing) return pause();
  if (index === journeys[journey].length - 1) return replay();
  playing = true;
  schedule();
};
function openJourney() {
  const name = location.hash.slice(1);
  show(Object.hasOwn(journeys, name) ? name : 'handoff', 0);
}
for (const button of root.querySelectorAll('[data-tour]')) {
  button.onclick = () => {
    history.replaceState(null, '', '#' + button.dataset.tour);
    playing = !reduced.matches;
    openJourney();
  };
}
window.addEventListener('hashchange', () => {
  if (Object.hasOwn(journeys, location.hash.slice(1))) openJourney();
});
document.addEventListener('visibilitychange', schedule);
openJourney();
for (const control of root.querySelectorAll('[hidden]')) control.hidden = false;
