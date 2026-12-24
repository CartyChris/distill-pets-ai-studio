import { PAW_CUES, createPawPatterns } from './world-play.js';
import { FIELD_TRAILS, PLAY_ACTIVITIES, trailProgress } from './playbook.js';

const pawSessions = new WeakMap();
let activePawGame;

function pawGameMarkup({ phase, length, entered, best, pattern }, names) {
  const controls = Object.freeze({
    idle: ['start', 'Start round'],
    show: ['hide', 'Ready to repeat'],
    miss: ['retry', 'See the pattern again'],
    clear: ['next', 'Next round'],
    done: ['start', 'Play again'],
  });
  const message = {
    idle: `${names.milo} leaves a pattern of trail signs. Help ${names.nova} repeat it from memory.`,
    show: 'Study the signs in order. Take as long as you like.',
    guess: `Repeat the pattern · ${entered} of ${length} signs matched.`,
    miss: `${names.nova} mixed up a sign. Try the same pattern again.`,
    clear: `${names.nova} matched all ${length} signs! The next round adds one more.`,
    done: `${names.milo} and ${names.nova} celebrate! You matched all six signs.`,
  };
  const control = controls[phase];
  return `<div class="paw-pattern-heading"><h3>Paw Patterns</h3><span>Best · ${best}/6</span></div>
    <p class="paw-pattern-message" role="status">${message[phase]}</p>
    ${phase === 'show' ? pawSequence(pattern) : ''}
    ${control ? `<button type="button" class="primary" data-paw-cue="${control[0]}">${control[1]}</button>` : `<div class="paw-pattern-cues">${PAW_CUES.map(cue => `<button type="button" data-paw-cue="${cue.id}"><span aria-hidden="true">${cue.glyph}</span>${cue.label}</button>`).join('')}</div>`}`;
}

function pawSequence(pattern) {
  return `<ol class="paw-pattern-sequence" aria-label="Pattern to remember">${pattern.map(id => {
    const cue = PAW_CUES.find(item => item.id === id);
    return `<li class="paw-pattern-sign"><span aria-hidden="true">${cue.glyph}</span>${cue.label}</li>`;
  }).join('')}</ol>`;
}

function handlePawClick(event) {
  const button = event.target.closest?.('[data-paw-cue]');
  const section = button?.closest('[data-paw-patterns]');
  if (!section || !activePawGame) return;
  const { game, names } = activePawGame;
  const before = game.status().phase;
  const status = game.act(button.dataset.pawCue);
  if (before === 'guess' && status.phase === 'guess') {
    section.querySelector('.paw-pattern-message').textContent =
      `Repeat the pattern · ${status.entered} of ${status.length} signs matched.`;
    return;
  }
  section.innerHTML = pawGameMarkup(status, names);
  section.querySelector('button')?.focus({ preventScroll: true });
}

export function playPanel({ book, agents, places, activity, escape: h, button: btn }) {
  if (!pawSessions.has(book)) pawSessions.set(book, createPawPatterns());
  if (!activePawGame && typeof document !== 'undefined') document.addEventListener('click', handlePawClick);
  const game = pawSessions.get(book);
  const names = { milo: h(agents.milo.name), nova: h(agents.nova.name) };
  activePawGame = { game, names };
  const trail = trailProgress(book);
  const name = id => places.find(p => p.id === id)?.title || 'A little stop';
  const journalTitle = e => e.kind === 'visit' ? `Reached ${name(e.id)}` : e.kind === 'play'
    ? PLAY_ACTIVITIES.find(a => a.id === e.id)?.title || 'A little play break' : 'Made a Wilds postcard';
  return `<section class="world-playbook" aria-label="Play and field journal">
    <div class="playbook-welcome"><span class="playbook-flower" aria-hidden="true">✿</span><div><span class="world-eyebrow">SMALL MOMENTS, BIG WAGGING TAILS</span><h3>A little time together.</h3><p>${h(agents.milo.name)} & ${h(agents.nova.name)} have room for a little wonder.</p></div></div>
    <p class="world-help">Play is free scenery. Your AI work keeps running; chips and model learning stay in the teaching tools.</p>
    <div class="playbook-stats"><span><b>${book.moments}</b> play moments</span><span><b>${book.visits.length}</b> places reached</span><span><b>${book.postcards}</b> postcards made</span></div>
    <section class="paw-patterns" data-paw-patterns aria-label="Paw Patterns memory game">${pawGameMarkup(game.status(), names)}</section>
    <h3 class="world-section-title">Choose a little break</h3>
    ${activity ? `<p class="playbook-current" role="status">${activity.phase === 'gathering' ? 'Coming together for' : 'Enjoying'} ${h(activity.title.toLowerCase())}. ${btn('world-stop-play','Finish this break')}</p>` : ''}
    <div class="playbook-activities">${PLAY_ACTIVITIES.map(a => btn('world-play', `<span aria-hidden="true">${a.glyph}</span><b>${h(a.title)}</b><small>${h(a.note)}</small>${book.activities.includes(a.id) ? '<i aria-label="Tried">✓</i>' : ''}`, 'playbook-activity', `data-kind="${a.id}" ${activity ? 'disabled' : ''} aria-label="Play: ${h(a.title)}"`)).join('')}</div>
    <div class="playbook-camera"><span aria-hidden="true">▣</span><div><h3>A postcard for your pocket</h3><p>Frame the duo, choose a pose, and keep a real PNG of your world.</p></div>${btn('world-photo','Open postcard camera')}</div>
    <h3 class="world-section-title">Your nature-walk passport</h3><p class="world-help">A stamp appears when a companion reaches a landmark. Looking at the map doesn’t count. Keep walking at your own pace.</p>
    <div class="playbook-trails" aria-label="Nature trails">${FIELD_TRAILS.map(t => { const p = trailProgress(book,t.id); return btn('world-trail', `<span aria-hidden="true">${t.glyph}</span><b>${h(t.title)}</b><small>${p.complete}/3 stops${p.complete === 3 ? ' · ✓ stamped' : ''}</small>`, 'playbook-trail', `data-trail="${t.id}" aria-pressed="${book.trail === t.id}"`); }).join('')}</div>
    <article class="playbook-trail-card"><span class="playbook-stamp ${trail.complete === 3 ? 'is-earned' : ''}" aria-hidden="true">${trail.glyph}</span><div><h4>${h(trail.complete === 3 ? trail.badge : trail.title)}</h4><p>${h(trail.complete === 3 ? 'A lovely walk, now a little memory in your passport.' : trail.note)}</p></div><ol>${trail.stops.map(id => `<li class="${book.visits.includes(id) ? 'is-reached' : ''}"><span aria-hidden="true">${book.visits.includes(id) ? '✓' : '○'}</span>${h(name(id))}</li>`).join('')}</ol>${trail.next ? btn('world-place-walk', `⌁ Walk to ${h(name(trail.next))}`, 'primary', `data-place="${trail.next}"`) : btn('world-place-walk','Visit a favorite stop again','',`data-place="${trail.stops[0]}"`)}</article>
    <h3 class="world-section-title">Little moments, remembered</h3>
    <ol class="playbook-journal">${book.journal.length ? book.journal.slice(-10).reverse().map(e=>`<li><span aria-hidden="true">${e.kind === 'visit' ? '⌁' : e.kind === 'photo' ? '▣' : '♡'}</span><div><b>${h(journalTitle(e))}</b><time datetime="${new Date(e.at).toISOString()}">${h(new Date(e.at).toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</time></div></li>`).join('') : '<li><span aria-hidden="true">♡</span><p>Your first little memory is waiting outside.</p></li>'}</ol>
    <p class="world-help">Saved on this device with your workspace. Scenic stamps are keepsakes, not model scores.</p>${btn('world-journal-export', 'Download field journal', '', !book.journal.length ? 'disabled' : '')}
    <div class="world-actions">${btn('world-tab','Dress up the duo','', 'data-tab="field"')}${btn('world-tab','Return to AI results','', 'data-tab="results"')}</div>
  </section>`;
}
