import { catalog } from './journeys.js';
import { chooseJourney, currentStep, seek, setPlayerVisible } from './player.js';

const $ = selector => document.querySelector(selector);
const help = !!$('.help');
const entries = Object.entries(catalog);
const dialog = document.createElement('dialog');
dialog.setAttribute('aria-labelledby', 'picker-title');
dialog.innerHTML = `
  <header><h2 id="picker-title">Explore Squid</h2><button aria-label="Close">×</button></header>
  <div class="directory"></div>
  <a href="help/">Open help center ↗</a>`;
document.body.append(dialog);
if (help) dialog.querySelector('a').remove();
$('dialog header button').onclick = () => dialog.close();

let visible = false;
function syncPlayback() { setPlayerVisible(visible && !dialog.open); }
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncPlayback();
}).observe($('.player'));
dialog.onclose = syncPlayback;
$('.browse').onclick = () => {
  dialog.showModal();
  syncPlayback();
  $('dialog input').focus();
};

function selectDemo(id) {
  if (dialog.open) dialog.close();
  chooseJourney(id);
  const target = help ? $('article') : $('.tour');
  target.focus({ preventScroll: true });
  if (help) window.scrollTo(0, 0);
  else target.scrollIntoView({ block: 'start' });
}

function words(text) {
  return text.toLowerCase().match(/[a-z0-9]+/g) || [];
}
const stop = new Set('how do i can my the a an is to for when of on with in it'.split(' '));
// Prefer a matching walkthrough name over an incidental mention in its instructions.
function relevance([id, item], query) {
  const fields = [id, item.title, item.description, item.keywords, item.category, item.steps.join(' ')].map(words);
  let score = 0;
  for (const word of query) {
    const field = fields.findIndex(terms => terms.some(term => term.startsWith(word)));
    if (field === -1) return -1;
    score += fields.length - field;
  }
  return score;
}
function directory(container) {
  container.innerHTML = `
    <input type="search" placeholder="What would you like to do?" aria-label="Search demos">
    <div class="filters" role="group" aria-label="Category"></div>
    <div class="results"></div>`;
  const input = container.querySelector('input');
  const results = container.querySelector('.results');
  let category = 'All';
  function render() {
    const query = words(input.value).filter(word => !stop.has(word));
    results.replaceChildren();
    for (const button of container.querySelectorAll('.filters button')) {
      button.setAttribute('aria-pressed', button.textContent === category);
    }
    const matches = entries
      .filter(([, item]) => category === 'All' || category === item.category)
      .map(entry => ({ entry, score: relevance(entry, query) }))
      .filter(match => match.score >= 0)
      .sort((a, b) => b.score - a.score);
    for (const { entry: [id, item] } of matches) {
      const link = document.createElement('a');
      link.href = '#' + id;
      link.textContent = item.title;
      const summary = document.createElement('small');
      summary.textContent = item.description;
      link.append(summary);
      if (currentStep().name === id) link.setAttribute('aria-current', 'true');
      link.onclick = event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        selectDemo(id);
      };
      results.append(link);
    }
    if (!results.children.length) results.textContent = 'No matches. Try another phrase or category.';
    results.scrollTop = 0;
  }
  for (const label of new Set(['All', ...entries.map(([, item]) => item.category)])) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => { category = label; render(); };
    container.querySelector('.filters').append(button);
  }
  input.oninput = render;
  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) results.querySelector('a')?.click();
  };
  render();
}
document.querySelectorAll('.directory').forEach(directory);

let active;
function update({ name, index }) {
  const item = catalog[name];
  if (help) {
    $('.guide p').textContent = `${index + 1}/${item.frames.length} · ${item.frames[index].hint}`;
    $('.prev').disabled = !index;
    $('.next').disabled = index === item.frames.length - 1;
  }
  if (active === name) return;
  active = name;
  for (const link of document.querySelectorAll('.results a')) {
    if (link.hash === '#' + name) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  if (!help) {
    $('.current-demo').textContent = item.tab ? '' : item.title;
    $('dialog > a').href = 'help/#' + name;
    return;
  }
  document.title = item.title + ' · AgentSquid Help';
  $('.category').textContent = item.category;
  $('article h2').textContent = item.title;
  $('.description').textContent = item.description;
  $('ol').replaceChildren(...item.steps.map(text => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
  $('.related').replaceChildren(...item.related.map(id => {
    const link = document.createElement('a');
    link.href = '#' + id;
    link.textContent = catalog[id].title + ' →';
    return link;
  }));
}
$('.tour').addEventListener('demostep', event => update(event.detail));
update(currentStep());
if (help) {
  $('.prev').onclick = () => seek(currentStep().index - 1);
  $('.next').onclick = () => seek(currentStep().index + 1);
  window.addEventListener('hashchange', () => window.scrollTo(0, 0));
} else {
  $('.tour').tabIndex = -1;
  if ('#' + active === location.hash) $('.tour').scrollIntoView();
}
