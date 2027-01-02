import { loadClient } from './client.js';
import { journeys } from './journeys.js';


const root = document.querySelector('.tour');
const find = selector => root.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let journey, index, timer;
let playing = !reduced.matches;
let inView = true;

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const stage = find('.stage');
const showcase = root.hasAttribute('data-showcase');
// The grouped menu is the campaign's single list of available demos.
const allDemos = find('.all-demos');
let moreDemos;
if (allDemos) {
  moreDemos = allDemos.cloneNode(true);
  moreDemos.className = 'more-demos';
  moreDemos.setAttribute('aria-label', 'More demos');
  for (const featured of moreDemos.querySelectorAll('[data-featured]')) {
    const button = element('button', '', featured.textContent);
    button.dataset.tour = featured.value;
    allDemos.before(button);
    featured.remove();
  }
  for (const group of moreDemos.querySelectorAll('optgroup')) {
    if (!group.children.length) group.remove();
  }
  const placeholder = new Option('More demos', '');
  placeholder.disabled = true;
  moreDemos.prepend(placeholder);
  allDemos.after(moreDemos);
  for (const menu of [allDemos, moreDemos]) menu.onchange = () => chooseJourney(menu.value);
}
let revision = 0;
const devices = new Map();
const toggle = element('button', 'view-toggle');
if (showcase) find('.transport').append(toggle);
else find('.transport small').before(toggle);
let phoneView = true;
toggle.onclick = () => {
  if (stage.classList.contains('dual')) stage.classList.toggle('inspect-desktop');
  else phoneView = !phoneView;
  resize();
};
function send(device) {
  device.contentWindow.postMessage({
    type: 'squid-frame', revision, showcase, frame: journeys[journey][index], phone: device.classList.contains('phone')
  }, '*');
}
function mount(name) {
  const device = element('iframe', name);
  device.sandbox = 'allow-scripts';
  loadClient(device);
  devices.set(name, device);
  stage.append(device);
}
window.addEventListener('message', e => {
  const device = [...devices.values()].find(el => el.contentWindow === e.source);
  if (!device || !e.data) return;
  if (e.data.type === 'ready') {
    device.dataset.ready = 'true';
    send(device);
    schedule();
  } else if (e.data.revision === revision && !device.hidden) {
    if (e.data.type === 'advance') advance();
    if (e.data.type === 'pause') pause();
  }
});
function resize() {
  const narrow = stage.clientWidth < 560;
  const dual = stage.classList.contains('dual');
  stage.classList.toggle('compact', narrow);
  toggle.hidden = dual ? !narrow : narrow;
  toggle.textContent = dual ? (stage.classList.contains('inspect-desktop') ? 'Phone' : 'Desktop')
    : (phoneView ? 'Desktop' : 'Phone');
  for (const [name, device] of devices) {
    if (device.hidden) continue;
    const phone = name === 'phone';
    const both = devices.get('phone')?.hidden === false && !narrow;
    const inset = showcase ? 0 : 12;
    const available = stage.clientWidth - 2 * inset;
    const mobile = phone || (!dual && (narrow || phoneView));
    device.title = mobile ? 'Squid phone demo' : 'Squid desktop demo';
    const w = mobile ? Math.min(420, Math.max(375, available)) : 820;
    const scale = Math.min(1, available * (both ? (phone ? .34 : .64) : 1) / w);
    device.style.width = w + 'px';
    device.style.height = (stage.clientHeight - 2 * inset) / scale + 'px';
    device.style.transform = 'scale(' + scale + ')';
    device.style.left = (both ? (phone ? available * .66 + inset : inset) : (stage.clientWidth - w * scale) / 2) + 'px';
  }
}
new ResizeObserver(resize).observe(stage);

function schedule() {
  clearTimeout(timer);
  find('.play').textContent = showcase ? (playing ? 'Pause' : 'Play') : (playing ? 'Ⅱ' : '▶');
  if (showcase) find('.play').hidden = index === journeys[journey].length - 1;
  find('.play').ariaLabel = playing ? 'Pause' : 'Play';
  root.classList.toggle('paused', !playing);
  const visible = [...devices.values()].filter(device => !device.hidden);
  const running = playing && inView && !document.hidden && visible.every(device => device.dataset.ready);
  const duration = running ? journeys[journey][index].duration ?? 4600 : 0;
  for (const device of visible) {
    if (device.dataset.ready) device.contentWindow.postMessage({
      type: 'squid-gesture', revision, duration
    }, '*');
  }
  if (running) timer = setTimeout(advance, duration);
}
function pause() {
  playing = false;
  schedule();
}
function advance() {
  if (index + 1 < journeys[journey].length) show(journey, index + 1);
}
function show(name, step) {
  if (allDemos && journey !== name) {
    allDemos.value = name;
    const featured = allDemos.selectedOptions[0].hasAttribute('data-featured');
    moreDemos.value = featured ? '' : name;
    moreDemos.classList.toggle('selected', !featured);
  }
  journey = name;
  index = step;
  const frames = journeys[name];
  const frame = frames[index];
  const last = index === frames.length - 1;
  stage.dataset.revision = ++revision;
  if (!devices.size) {
    stage.replaceChildren();
    mount('desktop');
  }
  const dual = !!(frame.phone || frame.synced);
  if (dual && !devices.has('phone')) mount('phone');
  if (devices.has('phone')) devices.get('phone').hidden = !dual;
  stage.classList.remove('inspect-desktop');
  stage.classList.toggle('dual', dual);
  resize();
  for (const device of devices.values()) if (!device.hidden && device.dataset.ready) send(device);
  for (const button of root.querySelectorAll('[data-tour]')) {
    button.setAttribute('aria-pressed', button.dataset.tour === name);
  }
  if (!showcase) updateGuide(frame, frames, name, last);
  if (last) playing = false;
  schedule();
}
function updateGuide(frame, frames, name, last) {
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
}
function replay() {
  playing = true;
  show(journey, 0);
}
find('.restart').onclick = replay;
if (!showcase) find('.back').onclick = () => { pause(); show(journey, index - 1); };
find('.play').onclick = () => {
  if (playing) return pause();
  if (index === journeys[journey].length - 1) return replay();
  playing = true;
  schedule();
};
export function setPlayerVisible(visible) {
  inView = visible;
  schedule();
}
function openJourney() {
  const name = location.hash.slice(1);
  const selected = Object.hasOwn(journeys, name) ? name : 'handoff';
  show(selected, selected === 'handoff' ? Number(root.dataset.start || 0) : 0);
}
function chooseJourney(name) {
  history.replaceState(null, '', '#' + name);
  playing = !reduced.matches;
  openJourney();
}
for (const button of root.querySelectorAll('[data-tour]')) {
  button.onclick = () => chooseJourney(button.dataset.tour);
}
window.addEventListener('hashchange', () => {
  if (Object.hasOwn(journeys, location.hash.slice(1))) openJourney();
});
document.addEventListener('visibilitychange', schedule);
for (const control of root.querySelectorAll('[hidden]')) control.hidden = false;
openJourney();
