import { journeys } from './journeys.js';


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

const stage = find('.stage');
let revision = 0;
const devices = new Map();
const toggle = element('button', 'view-toggle');
find('.transport small').before(toggle);
let phoneView = false;
toggle.onclick = () => {
  if (stage.classList.contains('dual')) stage.classList.toggle('inspect-desktop');
  else phoneView = !phoneView;
  resize();
};
function send(device) {
  device.contentWindow.postMessage({
    type: 'squid-frame', revision, frame: journeys[journey][index], phone: device.classList.contains('phone')
  }, '*');
}
function mount(name) {
  const device = element('iframe', name);
  device.title = 'Squid ' + name + ' demo';
  device.sandbox = 'allow-scripts';
  const url = new URL('./squid/index.html', import.meta.url);
  if (window.origin === 'null') {
    // A sandboxed preview has an opaque origin, so a nested navigation cannot
    // satisfy the proxy's frame-ancestors 'self'. Keep the device sandboxed.
    fetch(url).then(response => {
      if (!response.ok) throw new Error('Demo unavailable');
      return response.text();
    }).then(html => {
      device.srcdoc = html.replace('<head>', () => `<head><base href="${url.href}">`);
    }).catch(() => {
      device.srcdoc = '<p>Demo unavailable. Refresh to try again.</p>';
    });
  } else {
    device.src = url.href;
  }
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
    const w = phone || (!dual && (narrow || phoneView)) ? 375 : 820;
    const available = stage.clientWidth - 24;
    const scale = Math.min(1, available * (both ? (phone ? .34 : .64) : 1) / w);
    device.style.width = w + 'px';
    device.style.height = (stage.clientHeight - 24) / scale + 'px';
    device.style.transform = 'scale(' + scale + ')';
    device.style.left = (both ? (phone ? available * .66 + 12 : 12) : (stage.clientWidth - w * scale) / 2) + 'px';
  }
}
new ResizeObserver(resize).observe(stage);

function schedule() {
  clearTimeout(timer);
  find('.play').textContent = playing ? 'Ⅱ' : '▶';
  find('.play').ariaLabel = playing ? 'Pause' : 'Play';
  root.classList.toggle('paused', !playing);
  if (playing && !document.hidden && [...devices.values()].every(d => d.hidden || d.dataset.ready)) timer = setTimeout(advance, journeys[journey][index].duration ?? 4600);
}
function pause() {
  playing = false;
  schedule();
}
function advance() {
  if (index + 1 < journeys[journey].length) show(journey, index + 1);
}
function show(name, step) {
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
  stage.classList.toggle('swiping', !!frame.swipe);
  resize();
  for (const device of devices.values()) if (!device.hidden && device.dataset.ready) send(device);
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
for (const control of root.querySelectorAll('[hidden]')) control.hidden = false;
openJourney();
