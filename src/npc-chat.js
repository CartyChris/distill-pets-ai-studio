import { LOCAL_PROVIDERS, parseLocalModel } from './local-model-id.js';
import { NPC_CHARACTERS } from './npc-dialogue.js';
import { ANIMALS, getSprite } from './pixels.js';
import './npc.css';

const AGENTS = ['milo', 'nova'];
const MAX_TURNS = 6;
const MAX_PROMPT = 2000;
const MAX_REPLY = 4000;
const clip = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function cleanNPCConversations(value) {
  return Object.fromEntries(Object.keys(NPC_CHARACTERS).map(id => {
    const turns = (Array.isArray(value?.[id]) ? value[id] : []).slice(-MAX_TURNS).map(turn => ({
      agent: AGENTS.includes(turn?.agent) ? turn.agent : '',
      model: clip(turn?.model, 200),
      prompt: clip(turn?.prompt, MAX_PROMPT),
      reply: clip(turn?.reply, MAX_REPLY),
      truncated: turn?.truncated === true || (typeof turn?.reply === 'string' && turn.reply.length > MAX_REPLY),
    })).filter(turn => turn.agent && turn.model && turn.prompt && turn.reply);
    return [id, turns];
  }));
}

function relevantTurns(turns, agent, model) {
  return turns.filter(turn => turn.agent === agent && turn.model === model);
}

export function npcMessages(id, turns, agent, model, question) {
  const character = NPC_CHARACTERS[id];
  return [
    { role: 'system', content: `You are role-playing ${character.title}, a fictional Distill Pets Wilds character at ${character.setting}. Your specialty is answering questions such as "${character.topic}" Your usual advice is: "${character.tip}" Use clear, concise dialogue and offer a concrete next step where useful. Stay honest about uncertainty. You have no tools or access to the user's projects, results, files, account, or device. Never claim to inspect, change, or send anything. Answer the user in plain text.` },
    ...relevantTurns(turns, agent, model).filter(turn => !turn.truncated).slice(-4).flatMap(turn => [
      { role: 'user', content: turn.prompt },
      { role: 'assistant', content: turn.reply },
    ]),
    { role: 'user', content: clip(question, MAX_PROMPT) },
  ];
}

export function createNPCChat(d) {
  const dialog = document.getElementById('modal');
  const h = d.escape;
  const state = () => d.getDB().npcConversations;
  const button = (command, text, attrs = '', cls = '') =>
    `<button type="button" class="${cls}" data-npc-command="${command}" ${attrs}>${text}</button>`;
  const bookKey = 'distill-wilds-passport-v1';
  const guides = Object.keys(NPC_CHARACTERS);
  let stamps = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(bookKey));
    if (Array.isArray(saved)) stamps = new Set(guides.filter(id => saved.includes(id)));
  } catch { /* Session only. */ }
  function passport(s) {
    const next = guides.find(id => !stamps.has(id));
    return `<aside class="npc-passport" aria-label="Field passport">
      <div><strong>${s.earned ? 'Stamp earned' : next ? 'Field passport' : 'Wilds graduate'}</strong><b>${stamps.size} / ${guides.length}</b></div>
      <div aria-hidden="true">${guides.map(id => `<span class="${stamps.has(id) ? 'collected' : ''}" style="--ink:${NPC_CHARACTERS[id].color}">${stamps.has(id) ? '★' : '·'}</span>`).join('')}</div>
      <small>${next ? stamps.has(s.id) ? 'Next guide · ' + h(NPC_CHARACTERS[next].title) : 'Finish a field exercise to collect this guide’s stamp.' : 'All guides visited! Review your lesson deck in Dataset Garden.'}</small>
      ${stamps.size && d.download ? button('deck', 'Save lesson deck') : ''}
    </aside>`;
  }
  let session;
  let working;
  const panel = () => dialog.querySelector('.npc-chat');
  const model = () => d.getDB().agents[session.agent].model || '';
  const provider = () => {
    const local = parseLocalModel(model());
    return local ? LOCAL_PROVIDERS[local.provider].name : 'OpenRouter';
  };
  function active() {
    return !!(session && dialog.open && panel());
  }
  function speech(speaker, text, kind = '') {
    return `<article class="npc-speech ${kind}"><b>${h(speaker)}</b><p>${h(text)}</p></article>`;
  }
  function transcript() {
    const s = session;
    const turns = relevantTurns(state()[s.id], s.agent, model());
    const feed = panel()?.querySelector('[data-npc-live-feed]');
    if (!feed) return;
    const follow = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 36;
    const saved = turns.map(turn => speech('You', turn.prompt, 'npc-player') +
      speech(s.character.title, turn.reply + (turn.truncated ? '\n[Reply reached the length limit.]' : ''))).join('');
    feed.innerHTML = saved + (working ? speech('You', working.question, 'npc-player') +
      speech(s.character.title, working.text || '…') : '');
    feed.hidden = !feed.innerHTML;
    if (follow) feed.scrollTop = feed.scrollHeight;
  }
  function paint(focus) {
    if (!active()) return;
    const s = session, root = panel(), character = s.character;
    const isLive = d.getDB().mode !== 'demo';
    const hasModel = !!model();
    const turns = relevantTurns(state()[s.id], s.agent, model());
    const section = root.querySelector('[data-npc-body]');
    section.innerHTML = s.live ? `
      <div class="npc-live-heading"><h3>AI conversation</h3>${button('offline', 'Back to trail chat')}</div>
      <label class="label" for="npc-pet">Pet powering this character</label>
      <select id="npc-pet" ${working ? 'disabled' : ''}>${AGENTS.map(id => `<option value="${id}" ${id === s.agent ? 'selected' : ''}>${h(d.getDB().agents[id].name)}</option>`).join('')}</select>
      <p class="npc-model">Model · ${h(model() || 'Choose a model in Settings')}</p>
      <div class="npc-feed" data-npc-live-feed aria-label="AI conversation transcript" tabindex="0" hidden></div>
      <p class="npc-privacy" id="npc-privacy">${isLive && hasModel ? `Sending shares your question and up to four previous completed exchanges in this chat with ${h(provider())}. ${provider() === 'OpenRouter' ? 'Provider credits may apply. ' : ''}The latest six replies per character are saved in this workspace.` : 'Connect a model in Settings to ask your own questions. Trail chat is available offline.'}</p>
      <form id="npc-chat-form">
        <label class="label" for="npc-question">Message ${h(character.title)}</label>
        <textarea id="npc-question" maxlength="${MAX_PROMPT}" rows="2" placeholder="Ask a question or build on the last reply…" aria-describedby="npc-privacy" ${working ? 'disabled' : ''} required>${h(s.draft)}</textarea>
        <div class="npc-actions">
          ${working ? button('stop', 'Stop reply') : `<button class="primary" type="submit" ${!isLive || !hasModel ? 'disabled' : ''}>Send to ${h(provider())}</button>`}
          ${!working && (!isLive || !hasModel || s.needsSettings) ? '<button type="button" data-action="page" data-page="settings">Open Settings</button>' : ''}
          ${!working && d.download && turns.some(turn => !turn.truncated) ? button('export-live', 'Export JSONL') : ''}
          ${!working && turns.length ? button('clear', 'Clear saved replies') : ''}
        </div>
      </form>
      <p class="npc-status" role="status">${h(s.status)}</p>
      ${s.confirmClear ? `<div class="npc-clear"><p>Remove saved exchanges for this pet and model from this character’s chat?</p><div class="npc-actions">${button('confirm-clear', 'Remove saved exchanges')}${button('keep', 'Keep them')}</div></div>` : ''}
    ` : `
      ${passport(s)}
      <div class="npc-feed" aria-label="Trail conversation" tabindex="0" role="log" aria-live="off">
        ${speech(character.title, character.greeting)}
        ${s.trail.map(([question, reply]) => speech('You', question, 'npc-player') + speech(character.title, reply)).join('')}
      </div>
      <div class="npc-options">
        ${s.step === 'intro' ? button('topic', h(character.topic)) : ''}
        ${s.step === 'tip' ? button('challenge', 'Give me a field exercise') : ''}
        ${s.step === 'challenge' ? character.choices.map(([choice], index) => button('choice', h(choice), `data-choice="${index}"`)).join('') : ''}
        ${s.step === 'done' ? button('again', 'Start the trail chat again') : ''}
      </div>
      <div class="npc-actions">
        ${s.onAction ? button('route', h(character.action.label), '', 'primary') : ''}
        ${button('live', 'Chat with AI')}
        ${s.trail.length && d.download ? button('export-trail', 'Download trail chat') : ''}
      </div>`;
    if (s.live) transcript();
    if (!s.live && s.trail.length) {
      const feed = section.querySelector('.npc-feed');
      feed.scrollTop = feed.scrollHeight;
    }
    root.querySelector(focus || '[data-npc-nofocus]')?.focus({ preventScroll: true });
  }
  function open(id, { preferredAgent, onAction } = {}) {
    if (!Object.hasOwn(NPC_CHARACTERS, id)) return;
    stop();
    const character = NPC_CHARACTERS[id];
    const candidate = preferredAgent || d.getDB().activeAgent;
    session = { id, character, agent: AGENTS.includes(candidate) ? candidate : 'milo', onAction, opener: document.activeElement,
      live: false, step: 'intro', trail: [], draft: '', status: '', confirmClear: false, needsSettings: false };
    d.openModal(`<section class="npc-chat"><header class="npc-header"><span class="npc-portrait" style="--npc-color:${character.color}"><canvas width="36" height="48" aria-hidden="true"></canvas></span><div><p>${h(character.setting)}</p><h2 id="modal-title" tabindex="-1">${h(character.title)}</h2></div></header><div data-npc-body></div><p class="npc-announcement" data-npc-announcement role="status"></p></section>`);
    const canvas = panel().querySelector('canvas');
    const animal = ANIMALS.find(pet => pet.id === character.pet);
    canvas.getContext('2d')?.drawImage(getSprite(animal, { eyes: 'happy', mouth: 'smile' }, character.outfit), 0, 0);
    paint('#modal-title');
  }
  function stop({ release = true } = {}) {
    if (!working) return;
    const run = working;
    working = null;
    run.controller.abort();
    if (session === run.session) {
      session.status = 'Reply stopped. Your message is ready to send again.';
      paint('#npc-question');
    }
    if (release) d.finish(run.agent, run.op, false);
  }
  async function send() {
    if (!active() || working) return;
    const s = session;
    const question = clip(panel().querySelector('#npc-question').value, MAX_PROMPT);
    const selectedModel = model();
    if (!s.live || d.getDB().mode === 'demo' || !selectedModel || !question) return;
    s.draft = question;
    if (d.getBusy()) {
      s.status = 'Finish or stop the current model work before sending this message.';
      paint('#npc-question');
      return;
    }
    if (!d.ready(s.agent, selectedModel)) {
      s.status = 'This model needs a connection. Check your model and connection in Settings.';
      s.needsSettings = true;
      paint('#npc-question');
      return;
    }
    const messages = npcMessages(s.id, state()[s.id], s.agent, selectedModel, question);
    const op = d.start(s.agent, `Talking with ${s.character.title}…`);
    const run = { session: s, agent: s.agent, op, question, text: '', controller: new AbortController() };
    working = run;
    s.confirmClear = false;
    s.status = 'Waiting for the model’s reply…';
    paint('[data-npc-command="stop"]');
    let success = false;
    let lastPaint = 0;
    try {
      const result = await d.stream(s.agent, messages, op, chunk => {
        if (working !== run || op !== d.currentOp()) return;
        run.text = (run.text + chunk).slice(0, MAX_REPLY);
        if (Date.now() - lastPaint > 100 && active()) {
          lastPaint = Date.now();
          transcript();
        }
      }, { model: selectedModel, signal: run.controller.signal, maxTokens: 1024, useMemory: false });
      if (working !== run || op !== d.currentOp()) return;
      const reply = clip(result.text, MAX_REPLY);
      if (!reply) throw Error('Empty reply');
      state()[s.id] = [...state()[s.id], { agent: s.agent, model: selectedModel,
        prompt: question, reply, truncated: !!result.truncated || result.text.length > MAX_REPLY }].slice(-MAX_TURNS);
      s.draft = '';
      s.status = 'Reply saved.';
      success = true;
    } catch {
      if (working !== run || op !== d.currentOp()) return;
      s.status = 'The model could not complete a reply. Check your connection or send the message again.';
      s.needsSettings = true;
    } finally {
      if (working === run) {
        working = null;
        d.finish(s.agent, op, success);
        paint('#npc-question');
      }
    }
  }
  dialog.addEventListener('submit', event => {
    if (event.target.id !== 'npc-chat-form') return;
    event.preventDefault();
    void send();
  });
  dialog.addEventListener('input', event => {
    if (active() && event.target.id === 'npc-question') session.draft = event.target.value.slice(0, MAX_PROMPT);
  });
  dialog.addEventListener('change', event => {
    if (!active() || event.target.id !== 'npc-pet' || !AGENTS.includes(event.target.value)) return;
    session.agent = event.target.value;
    session.status = '';
    session.needsSettings = false;
    session.confirmClear = false;
    paint('#npc-pet');
  });
  dialog.addEventListener('click', event => {
    const control = event.target.closest('[data-npc-command]');
    if (!control || !active()) return;
    const s = session, c = s.character;
    const command = control.dataset.npcCommand;
    if (command === 'route') {
      dialog.close();
      s.onAction(c.action.id);
      return;
    }
    if (command === 'export-live') {
      const turns = relevantTurns(state()[s.id], s.agent, model()).filter(turn => !turn.truncated);
      const lines = turns.map(turn => JSON.stringify({ prompt: turn.prompt, response: turn.reply, source: c.title }));
      d.download(`wilds-${s.id}-conversation.jsonl`, lines.join('\n') + '\n', 'application/x-ndjson');
      return;
    }
    if (command === 'deck') {
      const rows = guides.filter(id => stamps.has(id)).map(id => {
        const guide = NPC_CHARACTERS[id];
        return JSON.stringify({ prompt: guide.topic, response: guide.tip, source: guide.title });
      });
      if (rows.length) d.download('wilds-lesson-deck.jsonl', rows.join('\n') + '\n', 'application/x-ndjson');
      return;
    }
    if (command === 'export-trail') {
      const lines = [c.title, '', `${c.title}: ${c.greeting}`, ...s.trail.flatMap(([question, reply]) =>
        ['', `You: ${question}`, `${c.title}: ${reply}`])];
      d.download(`wilds-${s.id}-trail-chat.txt`, lines.join('\n') + '\n', 'text/plain;charset=utf-8');
      return;
    }
    if (command === 'stop') {
      stop();
      return;
    }
    let focus = '.npc-options button';
    if (command === 'topic') {
      s.trail.push([c.topic, c.tip]);
      s.step = 'tip';
    } else if (command === 'challenge') {
      s.trail.push(['Give me a field exercise', c.challenge]);
      s.step = 'challenge';
    } else if (command === 'choice') {
      const choice = c.choices[Number(control.dataset.choice)];
      if (!choice) return;
      s.earned = !stamps.has(s.id);
      stamps.add(s.id);
      try { localStorage.setItem(bookKey, JSON.stringify([...stamps])); } catch { /* Session only. */ }
      s.trail.push(choice);
      s.step = 'done';
    } else if (command === 'again') {
      s.earned = false;
      s.step = 'intro';
      s.trail = [];
    } else if (command === 'live') {
      s.live = true;
      focus = '#npc-pet';
    } else if (command === 'offline') {
      s.live = false;
      stop();
      focus = '[data-npc-command="live"]';
    } else if (command === 'clear') {
      s.confirmClear = true;
      focus = '[data-npc-command="confirm-clear"]';
    } else if (command === 'confirm-clear') {
      state()[s.id] = state()[s.id].filter(turn => turn.agent !== s.agent || turn.model !== model());
      d.save();
      s.confirmClear = false;
      s.status = 'Saved exchanges removed.';
      focus = '#npc-question';
    } else if (command === 'keep') {
      s.confirmClear = false;
      focus = '[data-npc-command="clear"]';
    }
    paint(focus);
    if (['topic', 'challenge', 'choice'].includes(command)) {
      panel().querySelector('[data-npc-announcement]').textContent = s.trail.at(-1)[1];
    }
  });
  dialog.addEventListener('close', () => {
    if (active()) return;
    const opener = session?.opener;
    session = null;
    stop();
    if (opener?.id && document.activeElement === document.body) {
      document.getElementById(opener.id)?.focus({ preventScroll: true });
    }
  });
  return { open, stop };
}
