import {
  TEACHERS,
  cleanGarden,
  appendRows,
  parseBatch,
  splitRows,
  issueFor,
  samplePlan,
  seedBrief,
  teacherPlan,
  sendTeacher,
  applyJudgment,
} from './dataset-engine.js';
import { MEMORY_LIMITS, importMemoryBank, exportMemoryBank, createMemoryBank } from './memory-engine.js';
import { contextForDataset } from './memory-workflow.js';
import { parseLocalModel } from './local-model-id.js';
import { gardenZip, teacherZip } from './kit-loader.js';
import './dataset-garden.css';
import { workshop } from './garden-workshop.js';
import { buildRows } from './garden-tools.js';
import { datasetHealth } from './dataset-health.js';

const field = (id) => document.getElementById('garden-' + id);
const steps = { seeds: 'Seeds', teacher: 'Teacher', review: 'Review', pack: 'Export' };
const targets = {
  safe: 'Safetensors · Transformers',
  mlx: 'MLX · Apple Silicon',
  coach: 'GGUF · Coach Prompt',
  benchmark: 'GGUF · Benchmark',
};
const methods = { lora: 'LoRA', qlora: 'QLoRA · 4-bit', dora: 'DoRA', full: 'Full weights' };
const samples = [
  [
    'What carries pollen between apple blossoms?',
    'Visiting insects such as bees can carry pollen from flower to flower.',
  ],
  [
    'Why plant two compatible apple varieties nearby?',
    'A nearby compatible variety can supply pollen for cross-pollination.',
  ],
  [
    'Can two apple trees cross-pollinate if they bloom in different months?',
    'Their flowers need to be open at the same time for natural cross-pollination.',
  ],
];
function instructions(form, lab) {
  const { target, method, standalone, dpo } = form;
  const full = method === 'full';
  if (target === 'coach' || target === 'benchmark') {
    const original = lab.original.trim() ? ' --original-prompt-file original.txt' : '';
    const alt = target === 'coach' && lab.alternative.trim() ? ' --candidate alternative.txt' : '';
    return [
      'Install llama-cpp-python as described in GGUF.md. Use a local chat GGUF. Keep a fresh test set for each round of prompt development.',
      'python gguf_coach.py ' +
        target +
        ' --model ./model.gguf --examples reviewed.jsonl --held-out heldout.jsonl --prompt-file candidate.txt' +
        original +
        alt +
        ' --output report.json',
    ];
  }
  const folder = target === 'mlx' ? 'trained/model' : full ? 'trained' : 'standalone';
  const convert =
    '\npython bridge.py export-gguf --model ' + folder + ' --llama-cpp ./llama.cpp --output pet.gguf';
  const exportTip =
    full || standalone
      ? ' The final conversion is optional and needs a compatible standalone model and llama.cpp converter environment.'
      : '';
  if (target === 'mlx')
    return [
      'Read MLX.md. Start with a compatible floating-point checkpoint on Apple Silicon. Training uses preferred answers.' +
        exportTip,
      'python mlx_train.py --model ./base-model --examples reviewed.jsonl --output trained --method ' +
        method +
        (!full && standalone ? ' --standalone' : '') +
        (full || standalone ? convert : ''),
    ];
  return [
    'Read README.md. Use the original floating-point model directory with its tokenizer.' +
      (method === 'qlora' ? ' QLoRA needs CUDA and bitsandbytes.' : '') +
      exportTip,
    'python bridge.py train --model ./base-model --examples reviewed.jsonl --output trained --adapter ' +
      method +
      (method === 'qlora' ? ' --device cuda' : '') +
      (dpo ? ' --method dpo' : '') +
      (!full && standalone
        ? '\npython bridge.py merge --base ./base-model --adapter trained --output standalone'
        : '') +
      (full || standalone ? convert : ''),
  ];
}
export function createGarden(d) {
  const { getDB: db, escape: h, button: b, save, render, toast } = d;
  let owner, stage, plan, judge, editing, notice, config, controller, form, report;
  let filter = 'all', query = '', deck = false, cursor = 0, undo = null;
  const lab = () => db().garden;
  const button = (action, label, style = '', attrs = '') => b('garden-' + action, label, style, attrs);
  const options = (map, chosen) =>
    Object.entries(map)
      .map(
        ([id, name]) =>
          `<option value="${h(id)}" ${String(chosen) === id ? 'selected' : ''}>${h(name)}</option>`,
      )
      .join('');
  const area = (id, label, value, max, placeholder = '') =>
    `<label>${label}<textarea id="garden-${id}" maxlength="${max}" placeholder="${h(placeholder)}">${h(value)}</textarea></label>`;
  const bench = workshop(d, button, go, (text) => {
    notice = text;
  });
  function reset() {
    bench.reset();
    owner = db();
    stage = 'seeds';
    plan = judge = editing = report = null;
    notice = query = '';
    filter = 'all';
    deck = false;
    cursor = 0;
    if (undo && undo.owner !== owner) undo = null;
    const model = db().agents.milo.model;
    config = {
      provider: parseLocalModel(model) ? 'local' : 'openrouter',
      model,
      endpoint: '',
      executable: '',
    };
    form = { target: 'safe', method: 'lora', standalone: false, dpo: false };
  }
  function banner(s) {
    const size = (state) => s.rows.filter((r) => r.decision === state).length;
    return `<header class="grove-banner garden-hero"><div><span class="eyebrow">The teaching greenhouse</span><h2>${stage === 'create' ? 'Create a dataset' : stage === 'flip' ? 'Flip Lab' : ['Plant a question', 'Meet your teacher', 'Pick the best examples', 'Pack your harvest'][Object.keys(steps).indexOf(stage)]}</h2>
  <p class="garden-counts">${stage === 'flip' ? bench.pairSummary() : `<span>${size('pending')} to review</span><span>${size('train')} training</span><span>${size('hold')} held out</span>`}</p></div>
  <div class="garden-scene" aria-hidden="true">${d.mascot('milo', false, true)}
  <svg viewBox="0 0 32 40" shape-rendering="crispEdges"><path fill="#a1d98d" d="M15 29V14h2v6h3v-3h8v4h-3v2h-8v6zM15 24H9v-2H6v-5h6v2h3z"/><path fill="#ffe4a0" d="M13 2h6v5h5v6h-5v4h-6v-4H8V7h5z"/><path fill="#ec9256" d="M13 7h6v6h-6zM6 27h20v4h-2v7H8v-7H6z"/><path fill="#a3583f" d="M8 31h16v2H8zM22 33h2v5h-2z"/><path fill="#ffca80" d="M6 27h20v2H6zM10 33h2v4h-2z"/></svg>
  ${d.mascot('nova', false, true)}</div></header>
  <div class="gw-launch">
  ${button('create', '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 9h38v31H5z" fill="#fee4ac"/><path d="M5 17h38v6H5zm0 12h38v5H5z" fill="#c28955"/><path d="M16 7h4v34h-4z" fill="#88b481"/><path d="M25 5h6v4h-6zm7 4h5v4h-5z" fill="white"/></svg><strong>Create a dataset</strong><span>Files, chats or new examples</span>')}
  ${button('flip', '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="2" y="5" width="27" height="32" rx="6" fill="#f7c98b"/><path fill="#703d2b" d="M9 14h4v6H9zm9 0h4v6h-4zm-5 9h5v3h-5z"/><rect x="21" y="17" width="25" height="28" rx="6" fill="#c8b6ff"/><path fill="#40255d" d="M26 25h4v6h-4zm10 0h4v6h-4zm-6 10h6v3h-6z"/></svg><strong>Flip Lab</strong><span>Train a tiny model offline</span>')}
  </div><div class="grove-tabs garden-steps"  role="group" aria-label="Dataset stages">${Object.entries(steps)
    .map(([id, name], i) => button(id, `<span>${i + 1}</span> ${name}`, '', `aria-pressed="${stage === id}"`))
    .join('')}</div>`;
  }
  function seeds(s) {
    return `<div class="grove-columns"><article class="card"><h3>What should your model learn?</h3>
 ${area('goal', 'Teaching goal', s.goal, 900, 'Explain how bees help apple orchards bear fruit.')}
 ${area('seed', 'Source material', s.seed, 10000, 'Paste notes or bring in a memory bank below.')}
 <label class="grove-file">Append a text or Markdown file<input id="garden-sourcefile" type="file" accept=".txt,.md,text/plain,text/markdown"></label>
 ${db().banks.length ? `<label>Memory bank<select id="garden-bank">${options(Object.fromEntries(db().banks.map((v) => [v.id, v.name])), null)}</select></label><div class="grove-row">${button('context', 'Append notes')}${button('pairs', 'Review its pairs')}</div>` : ''}
 <p class="help">Only the text you choose goes to a teacher. You’ll see the request before sending.</p>
 <div class="grove-row">${button('teacher', 'Choose a teacher →', 'primary')}${!s.rows.length && !s.goal && !s.seed ? button('starter', 'Try an orchard lesson') : ''}</div></article>
 <div class="garden-stack"><article class="card"><h3>Plan the batch</h3><div class="garden-split"><label>Focus<select id="garden-track">${options({ explain: 'Explain a topic', apply: 'Solve a problem', code: 'Write code', variants: 'Vary one example', repair: 'Repair a mistake', extract: 'Source to Q/A', taste: 'Design critique' }, s.track)}</select></label>
 <label>Examples<select id="garden-count">${options(Object.fromEntries([1, 2, 3, 4, 6, 8].map((n) => [n, String(n)])), s.count)}</select></label></div>
 <ol class="garden-samples">${samplePlan(s)
   .map((t) => `<li><span>${t.task}</span><small>${t.level}</small></li>`)
   .join('')}</ol>
 <label class="garden-check"><input type="checkbox" id="garden-preference" ${s.preference ? 'checked' : ''}> Include a rejected answer for DPO</label>
 ${area('rubric', 'Review criteria', s.rubric, 800)}</article>
 <article class="card"><h3>Already have examples?</h3><label class="grove-file">Import a dataset<input id="garden-import" type="file" accept=".json,.jsonl,.csv,.tsv,.txt"></label>
 <p class="help">Use prompt and response columns. Add up to 60 pairs. Imported examples always start in review.</p></article></div></div>`;
  }
  function teacher(s) {
    const { provider, model } = config;
    const models = d.getModels().filter((m) => Boolean(parseLocalModel(m.id)) === (provider === 'local'));
    const preset = TEACHERS[provider];
    const active = d.getBusy() ? 'disabled' : '';
    const direct = plan?.browser && db().mode !== 'demo' && (!plan.local || d.hasDesktop());
    return `<div class="grove-columns"><article class="card">
 <h3>${judge ? 'Ask for feedback on ' + judge.length + ' examples' : 'Draft ' + s.count + (s.count === 1 ? ' example' : ' examples')}</h3>
 <label>Teacher connection<select id="garden-provider">${options(Object.fromEntries(Object.entries(TEACHERS).map(([k, v]) => [k, v[0]])), provider)}</select></label>
 ${['openai', 'anthropic'].includes(provider) ? `<label>Full endpoint · optional<input id="garden-endpoint" placeholder="${preset[1]}" value="${h(config.endpoint)}"></label><p class="help">A custom address uses the Python kit. Keep credentials out of the URL.</p>` : ''}
 ${provider === 'custom' ? `<label>Trusted executable path<input id="garden-executable" value="${h(config.executable)}" placeholder="/path/to/teacher"></label>` : ''}
 <label>Model ID<input id="garden-model" autocomplete="off" value="${h(model)}" placeholder="Enter the provider’s model ID" ${['local', 'openrouter'].includes(provider) ? 'list="garden-models"' : ''}></label>
 <datalist id="garden-models">${models.map((m) => `<option value="${h(m.id)}"></option>`).join('')}</datalist>
 ${provider === 'local' ? '<p class="help">Use the desktop app and choose an Ollama or Unsloth Studio model discovered in Settings.</p>' : ''}
 <div class="grove-row">${button('preview', 'Preview request', 'primary', active)}${button('chat', 'Use ChatGPT or paste')}${judge ? button('teacher', 'Back to drafting') : ''}</div>
 <p class="help">${judge ? 'Scores are advice only. You still decide which examples to use.' : 'Pick another teacher later to check the results against your review criteria.'}</p></article>
 <article class="card"><h3>${plan ? 'Check the destination and text' : 'Before you send'}</h3>
 ${
   !plan
     ? `<p>${h(s.goal || 'Start with a goal in Seeds.')}</p><p class="help">Preview shows the destination and request contents without keys. Nothing has been sent.</p>`
     : `
 <strong>${h(plan.label)} · ${h(plan.settings.model)}</strong>
 ${plan.chat ? '' : `<pre id="garden-preview">${h(JSON.stringify(plan.preview, null, 2))}</pre>`}
 <details ${plan.chat ? 'open' : ''}><summary>Run in ChatGPT or another chat</summary><p>Copy this prompt into a new chat. Check that you may share this material. Paste the returned JSON below.</p>
 <textarea id="garden-request" readonly>${h(plan.input)}</textarea>${button('copy-request', 'Copy prompt')}
 ${area('manual', 'Paste the JSON answer', '', 120000)}${button('manual', 'Use this answer')}</details>
 ${
   direct
     ? `${!plan.local ? `<label>API key for this request<input id="garden-key" type="password" autocomplete="off" placeholder="${provider === 'openrouter' && d.getKey() ? 'Use your Settings key' : 'Never saved'}"></label>` : ''}
 <p class="help">Sending to ${h(plan.local ? plan.local.provider : plan.destination)} may incur usage charges. If browser access fails, use the terminal kit where available.</p>
 ${button('send', 'Confirm and send', 'primary', active)}`
     : plan.browser
       ? '<p class="help">Direct requests require live mode. Local models also require the desktop app.</p>'
       : ''
 }
 ${
   plan.local || plan.chat
     ? ''
     : `<hr><h3>Run in a terminal</h3><p class="help">Unzip the kit. ${plan.env ? 'Set ' + h(plan.env) + ' in your shell if required. ' : ''}Read TEACHERS.md, check the prompt and confirm its fingerprint. Only run programs you trust.</p>
 ${button('terminal', 'Download teacher kit')}
<pre>python teacher.py --config teacher-settings.json --input teacher-input.txt --output teacher-output.json --garden</pre>
 <label class="grove-file">Return teacher-output.json for this preview<input type="file" id="garden-return" accept=".json,.txt"></label>`
 }`
 }</article></div>`;
  }
  const titles = { pending: 'To review', train: 'Training', hold: 'Held out', skip: 'Skipped' };
  function shownRows(s, health) {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const finding = health.findings.find((item) => 'find-' + item.id === filter);
    if (filter.startsWith('find-') && !finding) filter = 'all';
    return s.rows
      .map((_, index) => index)
      .filter((index) => {
        const row = s.rows[index];
        if (finding ? !finding.rows.includes(index) : filter !== 'all' && row.decision !== filter) return false;
        const text = (row.prompt + ' ' + row.response + ' ' + row.source).toLowerCase();
        return words.every((word) => text.includes(word));
      });
  }
  function healthCard(health) {
    if (health.score === null) return '';
    const { total, train, hold, pending } = health.counts;
    const part = (n, kind) => (n ? `<i data-part="${kind}" style="flex:${n}"></i>` : '');
    return `<article class="card gh-card" data-level="${health.findings.some((f) => f.level === 'fix') ? 'fix' : health.score >= 90 ? 'good' : 'warn'}">
 <div class="gh-head"><div class="gh-score" role="img" aria-label="Dataset health ${health.score} out of 100" style="--score:${health.score}"><b>${health.score}</b></div>
 <div><h3>${health.label}</h3><p class="help">${total} ${total === 1 ? 'example' : 'examples'} checked on this device. The score points out common problems. You judge the answers.</p></div></div>
 <div class="gh-split" role="img" aria-label="${train} training, ${hold} held out, ${pending} to review">${part(train, 'train')}${part(hold, 'hold')}${part(pending, 'pending')}</div>
 ${health.findings.length ? `<ul class="gh-findings">${health.findings.map((f) => `<li data-level="${f.level}"><div><strong>${h(f.title)}</strong><span>${h(f.advice)}</span></div>${f.rows.length ? button('filter', filter === 'find-' + f.id ? 'Show all' : f.rows.length === 1 ? 'Show row ' + (f.rows[0] + 1) : 'Show ' + f.rows.length, '', `data-filter="${filter === 'find-' + f.id ? 'all' : 'find-' + f.id}"`) : ''}</li>`).join('')}</ul>` : ''}</article>`;
  }
  function rowCard(r, i, health) {
    const flags = health.flagged.get(i) || [];
    return `<article class="card" id="garden-row-${i}" data-state="${r.decision}"><div class="grove-row"><span class="chip">${i + 1} · ${titles[r.decision]}</span><small>${h(r.source)}</small></div>
 <h3>${h(r.prompt)}</h3><p class="garden-answer">${h(r.response)}</p>${r.rejected ? `<p>Rejected alternative · ${h(r.rejected)}</p>` : ''}
 ${issueFor(r) ? `<p role="alert">${h(issueFor(r))}</p>` : ''}
 ${flags.length ? `<div class="gh-flags">${flags.map((f) => `<span data-level="${f.level}">${h(f.title)}</span>`).join('')}</div>` : ''}
 ${r.review ? `<div class="notice">${r.review.score}/5 · ${h(r.review.note)}</div>` : ''}
 <div class="grove-row garden-vote">${Object.entries({
   train: 'Train',
   hold: 'Hold out',
   skip: 'Skip',
   edit: 'Edit',
 })
   .map(([k, name]) =>
     button(
       k,
       name,
       k === r.decision ? 'primary' : '',
       `data-index="${i}" ${k === 'edit' ? '' : 'aria-pressed="' + (k === r.decision) + '"'}`,
     ),
   )
   .join(
     '',
   )}</div>${r.decision === 'train' ? button('variants', 'Grow variants', '', `data-index="${i}"`) : ''}</article>`;
  }
  function rowList(s, health) {
    const list = shownRows(s, health);
    if (!list.length) return s.rows.length ? '<p class="notice">No examples match. Clear the search or choose All.</p>' : '';
    if (!deck) return `<div class="garden-reviews">${list.map((i) => rowCard(s.rows[i], i, health)).join('')}</div>`;
    cursor = Math.min(Math.max(0, cursor), list.length - 1);
    const i = list[cursor];
    return `<div class="gh-deck"><div class="gh-deck-bar">${button('prev', '←', '', `aria-label="Previous example" ${cursor ? '' : 'disabled'}`)}<span role="status">${cursor + 1} of ${list.length}</span>${button('skip-ahead', '→', '', `aria-label="Next example" ${cursor < list.length - 1 ? '' : 'disabled'}`)}</div>${rowCard(s.rows[i], i, health)}</div>`;
  }
  function review(s) {
    const pending = s.rows.filter((r) => r.decision === 'pending');
    const health = datasetHealth(s.rows);
    const count = (state) => (state === 'all' ? s.rows.length : s.rows.filter((r) => r.decision === state).length);
    return `<article class="card"><div class="grove-row"><h3>Check each answer</h3>${pending.length ? button('judge', 'Ask a reviewer') : ''}${button('add', 'Write a pair')}${button('pack', 'Export →', 'primary')}</div>
 <p class="help">Check each answer against its source. Keep similar questions in the same group so your test stays fair. You can ask a reviewer to score up to eight drafts at a time.</p></article>
 ${healthCard(health)}${bench.audit()}
 ${s.rows.length > 1 || undo ? `<div class="gh-tools"><div class="gh-filters" role="group" aria-label="Show examples">${Object.entries({ all: 'All', ...titles })
   .filter(([id]) => id === 'all' || id === filter || count(id))
   .map(([id, name]) => button('filter', `${name} <span>${count(id)}</span>`, '', `data-filter="${id}" aria-pressed="${filter === id}"`))
   .join('')}</div>
 <div class="gh-find"><input id="garden-rowsearch" type="search" maxlength="80" aria-label="Search examples" placeholder="Search examples" value="${h(query)}">${button('deck', deck ? 'Show list' : 'One at a time', '', `aria-pressed="${deck}"`)}${undo ? button('undo', 'Undo ' + h(undo.label)) : ''}</div>
 <p class="help gh-keys">Keys: <kbd>T</kbd> train, <kbd>H</kbd> hold out, <kbd>S</kbd> skip, <kbd>E</kbd> edit, <kbd>J</kbd> and <kbd>K</kbd> move, <kbd>U</kbd> undo.</p></div>` : ''}
 <div id="garden-rows">${rowList(s, health)}</div>
 ${!s.rows.length ? '<p>Begin with a pair above, import a dataset or draft examples with a teacher.</p>' : button('clear', 'Clear this batch', '', '')} `;
  }
  const remember = (label, did) => {
    undo = { label, did, owner: db(), garden: structuredClone(lab()) };
  };
  // The row that the keyboard acts on: the card in view, or the one in focus.
  function currentRow() {
    const cards = [...document.querySelectorAll('#garden-rows [id^="garden-row-"]')];
    if (!cards.length) return null;
    return cards.find((card) => card.classList.contains('gh-current')) || cards.find((card) => card.contains(document.activeElement)) || cards.find((card) => card.getBoundingClientRect().bottom > 160) || cards[0];
  }
  function point(card) {
    for (const old of document.querySelectorAll('.gh-current')) old.classList.remove('gh-current');
    if (!card) return;
    card.classList.add('gh-current');
    card.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('keydown', (event) => {
    if (d.getPage?.() !== 'garden' || stage !== 'review' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable]') || document.getElementById('modal')?.open || d.getBusy()) return;
    const key = event.key.toLowerCase();
    if (!['t', 'h', 's', 'e', 'j', 'k', 'u'].includes(key)) return;
    event.preventDefault();
    if (key === 'u') return void (undo && action('undo', {}));
    const card = currentRow();
    if (!card) return;
    const index = Number(card.id.slice(11));
    if (key === 'j' || key === 'k') {
      if (deck) return void action(key === 'j' ? 'skip-ahead' : 'prev', {});
      const fresh = !card.classList.contains('gh-current');
      return point(fresh ? card : card[key === 'j' ? 'nextElementSibling' : 'previousElementSibling'] || card);
    }
    const next = card.nextElementSibling?.id;
    void Promise.resolve(action({ t: 'train', h: 'hold', s: 'skip', e: 'edit' }[key], { index })).then(() => {
      if (!deck && key !== 'e') point(document.getElementById(next) || document.getElementById(card.id));
    });
  });
  function pack(s) {
    const train = s.rows.filter((r) => r.decision === 'train'),
      held = s.rows.filter((r) => r.decision === 'hold');
    const gguf = ['coach', 'benchmark'].includes(form.target);
    const [tip, command] = instructions(form, s);
    const need = !train.length
      ? 'Choose Train on at least one reviewed pair.'
      : gguf && !held.length
        ? 'Choose Hold out on a separate example for GGUF.'
        : form.target === 'safe' && form.dpo && train.some((r) => !r.rejected)
          ? 'DPO requires a rejected answer on every training row.'
          : '';
    return `<div class="grove-columns"><article class="card"><h3>Use your reviewed data</h3>
 <label>Local workflow<select id="garden-target">${options(targets, form.target)}</select></label>
 ${
   gguf
     ? `<p>Compare the original instructions with ${form.target === 'coach' ? 'the best prompt from your development examples' : 'one fixed prompt'} on separate held-out questions. The GGUF stays unchanged.</p>
 ${area('original', 'Original system prompt · optional', s.original, 4000, 'Leave blank to test the model default.')}
 ${area('candidate', 'Candidate system prompt', s.candidate, 4000)}
 ${form.target === 'coach' ? area('alternative', 'Second candidate · optional', s.alternative, 4000) : ''}
 <p class="help">To change weights, train the matching floating-point source using Safetensors, save a standalone model and run the conversion command.</p>`
     : `
 <label>Training method<select id="garden-method">${options(methods, form.method)}</select></label>
 ${form.method === 'full' ? '<p>Update all weights and save a complete model. Allow extra memory and disk space.</p>' : `<label class="garden-check"><input id="garden-standalone" type="checkbox" ${form.standalone ? 'checked' : ''}> Also save a standalone model</label>`}
 ${form.target === 'safe' ? `<label class="garden-check"><input id="garden-dpo" type="checkbox" ${form.dpo ? 'checked' : ''}> Train on preferences with DPO</label>` : ''}
 ${area('candidate', 'System prompt for later GGUF tests', s.candidate, 4000)}`
 }
 <p class="help">Training and evaluation run on your computer. The ZIP contains Python tools and data. Supply your own compatible model.</p>
 ${need ? `<p class="notice">${need}</p>` : ''}<div class="grove-row">${button('download', 'Download reviewed kit', 'primary', need ? 'disabled' : '')}${button('review', 'Review')}</div>
 ${train.length ? button('data', 'Download dataset only') : ''}
 ${train.length ? button('bank', 'Save training pairs to a private bank') : ''}</article>
 <div class="garden-stack"><article class="card"><h3>Inside your kit</h3><ol class="garden-samples"><li>reviewed.jsonl <small>${train.length} train</small></li><li>heldout.jsonl <small>${held.length} test</small></li></ol>
 <p>${h(tip)}</p><pre>${h(command)}</pre><p class="help">Replace example paths. Add --dry-run to the first command to check inputs first. Pending and skipped rows stay here.</p></article>
 <article class="card"><h3>Compare GGUF results</h3><label class="grove-file">Open a local report<input type="file" id="garden-report" accept=".json"></label>${report || '<p class="help">View baseline and candidate scores from a coach or benchmark run here.</p>'}</article></div></div>`;
  }
  function view() {
    if (owner !== db()) reset();
    const s = lab();
    return `<section class="grove dataset-garden">${banner(s)}${notice ? `<div class="notice" role="status">${h(notice)}</div>` : ''}${controller ? `<article class="card" aria-live="polite">Waiting for ${h(plan.label)}…${b('stop', 'Stop')}</article>` : { seeds, teacher, review, pack, create: bench.starts, flip: bench.pairView }[stage](s)}</section>`;
  }
  function go(next) {
    stage = next;
    judge = plan = null;
    document.querySelector('.dataset-garden')?.scrollIntoView({ block: 'start' });
  }
  function receive(text) {
    if (!plan || plan.input !== seedBrief(lab(), judge)) throw Error('The batch changed. Preview again.');
    if (judge) {
      applyJudgment(judge, text);
      notice = 'Feedback added. Decide which examples to keep.';
    } else {
      const rows = parseBatch(
        text,
        plan.chat ? 'Pasted teacher reply' : plan.label + ' · ' + plan.settings.model,
        lab().preference,
      );
      if (rows.length !== lab().count)
        throw Error(
          'Expected ' +
            lab().count +
            ' examples. Received ' +
            rows.length +
            '. Check the output or try a smaller batch.',
        );
      if (['variants', 'repair'].includes(lab().track)) {
        const group = lab().seedGroup || 'seed-' + crypto.randomUUID();
        lab().seedGroup = group;
        for (const row of rows) row.group = group;
      }
      appendRows(lab(), rows);
      notice = 'Added ' + rows.length + ' examples for review.';
    }
    go('review');
  }
  async function send() {
    if (
      !plan ||
      !plan.browser ||
      plan.input !== seedBrief(lab(), judge) ||
      db().mode === 'demo' ||
      (plan.local && !d.hasDesktop())
    )
      throw Error('Preview the live request first.');
    const key = plan.local
      ? d.getLocalKey()
      : field('key')?.value.trim() || (plan.provider === 'openrouter' ? d.getKey() : '');
    if (!key && !plan.local) throw Error('Enter the provider key first.');
    const agent = db().activeAgent,
      op = d.start(agent, 'Waiting for the teacher…');
    const abort = new AbortController();
    controller = abort;
    const timeout = setTimeout(() => abort.abort(), 180000);
    let ok = false;
    render();
    try {
      const text = await sendTeacher(plan, key, abort.signal);
      if (op !== d.currentOp() || abort.signal.aborted || owner !== db()) return;
      receive(text);
      ok = true;
    } catch (error) {
      if (op === d.currentOp())
        notice = abort.signal.aborted
          ? 'Request timed out.'
          : error instanceof TypeError
            ? 'The browser could not reach the provider. Try the terminal kit.'
            : error.message;
    } finally {
      clearTimeout(timeout);
      if (controller === abort) controller = null;
      if (op === d.currentOp()) d.finish(agent, op, ok);
    }
  }
  function importPairs(bank) {
    const rows = exportMemoryBank(bank, 'examples')
      .content.split('\n')
      .filter(Boolean)
      .map((line) => ({ ...JSON.parse(line), source: bank.name }));
    if (!rows.length) throw Error('No usable question and answer pairs found.');
    appendRows(lab(), rows);
    go('review');
    notice = 'Added ' + rows.length + ' pairs from ' + bank.name + '. Check them before exporting.';
  }
  function reportView(raw) {
    const r = JSON.parse(raw),
      held = r?.held_out;
    const valid = (x) =>
      Number.isInteger(x?.rows) &&
      x.rows > 0 &&
      Number.isInteger(x.completed) &&
      x.completed >= 0 &&
      x.completed <= x.rows &&
      [x.exact_match_rate, x.lexical_f1].every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
    if (
      r?.schema_version !== 1 ||
      !['coach', 'benchmark'].includes(r.command) ||
      !['complete', 'incomplete'].includes(r.status) ||
      !valid(held?.original) ||
      !valid(held.candidate) ||
      held.original.rows !== held.candidate.rows
    )
      throw Error('Choose a completed or partial gguf_coach.py report.');
    const pct = (v) => (v * 100).toFixed(1) + '%';
    const incomplete =
      r.status === 'incomplete' || [held.original, held.candidate].some((t) => t.completed !== t.rows);
    return `<strong>Imported ${r.command} · held-out results</strong>${['original', 'candidate'].map((k) => `<p>${k === 'original' ? 'Original' : 'Candidate'} · ${held[k].completed}/${held[k].rows} complete<br>Exact ${pct(held[k].exact_match_rate)} · Word F1 ${pct(held[k].lexical_f1)}</p>`).join('')}<p class="notice">${incomplete ? 'Incomplete comparison. Check token limits and the report before drawing conclusions.' : 'Review the answers before adopting a prompt. Use a new holdout for further tuning.'}</p>`;
  }
  async function loadFile(id, file) {
    if (!file || d.getBusy()) return;
    const current = plan,
      workspace = db();
    try {
      if (file.size > MEMORY_LIMITS.fileBytes) throw Error('Choose a file up to 2 MB.');
      const raw = await file.text();
      if (workspace !== db() || d.getBusy() || plan !== current)
        throw Error('Workspace changed. Choose the file again.');
      notice = '';
      if (id === 'sourcefile') {
        const source = [lab().seed, raw.trim()].filter(Boolean).join('\n');
        if (!raw.trim() || source.length > 10000)
          throw Error('Use non-empty notes that fit the remaining 10,000 character source limit.');
        delete lab().seedGroup;
        lab().seed = source;
        notice = 'Notes added locally. Preview before sharing.';
      } else if (id === 'return') {
        const response = JSON.parse(raw);
        if (
          !plan ||
          response?.prompt !== plan.input ||
          typeof response.text !== 'string' ||
          !response.settings ||
          Object.keys(response.settings).length !== Object.keys(plan.settings).length ||
          Object.entries(plan.settings).some(([k, v]) => response.settings[k] !== v)
        )
          throw Error('This file does not match this preview. Use --garden and the same teacher request.');
        receive(response.text);
      } else if (id === 'report') report = reportView(raw);
      else {
        if (/\.json$/i.test(file.name) && Array.isArray(JSON.parse(raw)?.entries)) {
          const result = importMemoryBank(file.name, raw);
          importPairs(result.bank);
          if (result.warnings.length) notice += ' ' + result.warnings.join(' ');
        } else bench.add(buildRows(raw, file.name));
      }
      save();
      render();
    } catch (error) {
      toast(error instanceof SyntaxError ? 'Invalid JSON file.' : error.message);
    }
  }
  function edit(row, index) {
    editing = index;
    const item = row || { prompt: '', response: '', rejected: '' };
    d.openModal(`<div class="grove dataset-garden"><h2 id="modal-title">${row ? 'Edit example' : 'Write an example'}</h2>
 ${area('edit-prompt', 'Prompt', item.prompt, 1500)}${area('edit-response', 'Answer', item.response, 4000)}
 ${area('edit-rejected', 'Rejected answer · optional', item.rejected || '', 4000)}
 <p class="help">Saving sends this example back for review.</p>${button('save-edit', 'Save for review', 'primary')}</div>`);
  }
  async function action(key, data) {
    if (d.getBusy()) return toast('Finish or stop the current operation first.');
    const s = lab(),
      i = Number(data.index),
      row = s.rows[i];
    try {
      notice = '';
      if (
        [
          'create',
          'flip',
          'template',
          'parse',
          'try-paste',
          'reuse',
          'suggest',
          'apply',
          'data',
          'next',
          'yes',
          'no',
          'fit',
          'fresh',
          'pairkit',
          'collect',
          'remove',
        ].includes(key) ||
        key.startsWith('recipe-')
      )
        return await bench.action(key);
      if (key === 'copy-request') {
        if (!plan) return;
        try {
          await navigator.clipboard.writeText(plan.input);
          toast('Prompt copied.');
        } catch {
          field('request')?.select();
          toast('Select Copy on your device.');
        }
        return;
      }
      if (key === 'filter') {
        filter = data.filter || 'all';
        cursor = 0;
        render();
        if (filter.startsWith('find-')) field('rows')?.scrollIntoView({ block: 'start' });
        return;
      }
      if (key === 'deck') {
        deck = !deck;
        cursor = 0;
        if (deck && filter === 'all' && s.rows.some((r) => r.decision === 'pending')) filter = 'pending';
        return render();
      }
      if (key === 'prev' || key === 'skip-ahead') {
        cursor += key === 'prev' ? -1 : 1;
        return render();
      }
      if (key === 'undo') {
        if (!undo || undo.owner !== db()) return;
        db().garden = cleanGarden(undo.garden);
        notice = 'Restored the batch from before you ' + undo.did + '.';
        undo = null;
        save();
        return render();
      }
      if (key === 'manual') receive(field('manual').value);
      else if (Object.hasOwn(steps, key)) go(key);
      else if (key === 'variants') {
        if (row?.decision !== 'train') throw Error('Choose a reviewed training example.');
        const seed = JSON.stringify({ prompt: row.prompt, response: row.response });
        if (seed.length > 10000) throw Error('Shorten the example before expanding it.');
        row.group ||= 'seed-' + crypto.randomUUID();
        s.seedGroup = row.group;
        s.seed = seed;
        s.track = 'variants';
        s.preference = false;
        if (!s.goal) s.goal = 'Create distinct practice examples of the same skill.';
        go('seeds');
        notice = 'The selected example is now the source. Variants stay in the same split as their parent.';
      } else if (key === 'starter') {
        if (s.rows.length || s.goal || s.seed)
          throw Error('Start with an empty batch for the orchard lesson.');
        s.goal = 'Explain apple pollination to a young gardener.';
        s.seed =
          'Bees move pollen between apple blossoms. Many apple varieties need pollen from another compatible variety that blooms at the same time.';
        appendRows(
          s,
          samples.map(([prompt, response]) => ({ prompt, response, source: 'Orchard lesson · practice' })),
        );
        go('review');
        notice =
          'Practice with these three written examples. Try choosing two for training and one to hold out.';
      } else if (key === 'pairs' || key === 'context') {
        const bank = db().banks.find((v) => v.id === field('bank').value);
        if (key === 'pairs') importPairs(bank);
        else {
          const value = [s.seed, contextForDataset(bank, s.goal)].filter(Boolean).join('\n');
          if (value.length > 10000) throw Error('Shorten the source material first.');
          delete s.seedGroup;
          s.seed = value;
        }
      } else if (key === 'chat') {
        plan = {
          input: seedBrief(s, judge),
          label: 'Manual chat',
          chat: true,
          settings: { model: 'Choose the model in your chat' },
        };
      } else if (key === 'preview') {
        plan = teacherPlan(config, seedBrief(s, judge));
      } else if (key === 'send') return send();
      else if (key === 'terminal')
        return d.download('Teacher-request.zip', await teacherZip(plan), 'application/zip');
      else if (key === 'judge') {
        const pending = s.rows.filter((r) => r.decision === 'pending');
        go('teacher');
        judge = [...pending.filter((r) => !r.review), ...pending.filter((r) => r.review)].slice(0, 8);
      } else if (key === 'edit' || key === 'add') return edit(row, key === 'add' ? -1 : i);
      else if (key === 'save-edit') {
        const next = {
          prompt: field('edit-prompt').value.trim(),
          response: field('edit-response').value.trim(),
          source: editing < 0 ? 'Handwritten' : s.rows[editing].source + ' · edited',
        };
        if (editing >= 0 && s.rows[editing].group) next.group = s.rows[editing].group;
        const rejected = field('edit-rejected').value.trim();
        if (rejected) next.rejected = rejected;
        if (issueFor(next)) throw Error(issueFor(next));
        const copy = { rows: s.rows.filter((_, index) => index !== editing) };
        appendRows(copy, [next]);
        remember('edit', editing < 0 ? 'added an example' : 'edited row ' + (editing + 1));
        if (editing < 0) s.rows.push(copy.rows.at(-1));
        else s.rows[editing] = copy.rows.at(-1);
        document.getElementById('modal').close();
        editing = null;
      } else if (['train', 'hold', 'skip'].includes(key)) {
        const old = row.decision,
          before = undo;
        remember('last choice', 'changed row ' + (i + 1));
        row.decision = key === old ? 'pending' : key;
        try {
          if (['train', 'hold'].includes(row.decision)) splitRows(s);
        } catch (error) {
          row.decision = old;
          undo = before;
          throw error;
        }
        // In a filtered deck the decided card leaves, so the next one is already here.
        if (deck && (filter === 'all' || filter.startsWith('find-'))) cursor++;
      } else if (key === 'clear')
        return d.openModal(
          `<h2 id="modal-title">Clear this batch?</h2><p>This clears all garden rows, source notes and prompts in this workspace. Export your data first.</p>${button('confirm-clear', 'Clear batch', 'primary')}`,
        );
      else if (key === 'confirm-clear') {
        remember('clear', 'cleared it');
        db().garden = cleanGarden(null);
        const kept = undo;
        reset();
        undo = kept;
        go('review');
        notice = 'Batch cleared. Undo brings it back until you close this tab.';
        document.getElementById('modal').close();
      } else if (key === 'bank') {
        const { train } = splitRows(s);
        if (!train.length || db().banks.length >= MEMORY_LIMITS.banks)
          throw Error('Check training pairs and bank capacity.');
        const bank = createMemoryBank(s.goal || 'Reviewed garden', { entries: train });
        if (
          bank.entries.length !== train.length ||
          bank.entries.some(
            (r, i) =>
              r.prompt !== train[i].prompt ||
              r.response !== train[i].response ||
              r.rejected !== train[i].rejected,
          )
        )
          throw Error('These pairs exceed the memory bank limits. Use the ZIP for a complete copy.');
        db().banks.unshift(bank);
        notice = 'Saved ' + train.length + ' pairs to a private bank. Holdouts stayed here.';
      } else if (key === 'download') {
        const [tip, command] = instructions(form, s);
        if (['coach', 'benchmark'].includes(form.target) && !s.candidate.trim())
          throw Error('Add a candidate system prompt.');
        const instructionsText =
          targets[form.target] +
          '\n\n' +
          tip +
          ' Replace paths with your own. Add --dry-run to the first command to validate inputs.\n\n```sh\n' +
          command +
          '\n```';
        return d.download('Dataset-Garden.zip', await gardenZip(s, instructionsText), 'application/zip');
      }
      save();
      render();
      if (key === 'preview') field('preview')?.scrollIntoView({ block: 'nearest' });
      if (key === 'chat') field('request')?.scrollIntoView({ block: 'center' });
    } catch (error) {
      toast(error.message);
    }
  }
  function input(el) {
    if (!el.id?.startsWith('garden-')) return false;
    const id = el.id.slice(7);
    if (id === 'rowsearch') {
      query = el.value.slice(0, 80);
      cursor = 0;
      field('rows').innerHTML = rowList(lab(), datasetHealth(lab().rows));
      return true;
    }
    if (['goal', 'seed', 'original', 'candidate', 'alternative', 'rubric'].includes(id)) {
      if (id === 'seed' && el.value !== lab().seed) delete lab().seedGroup;
      lab()[id] = el.value;
      if (['original', 'alternative'].includes(id)) {
        const commands = document.querySelector('.dataset-garden .garden-stack pre');
        if (commands) commands.textContent = instructions(form, lab())[1];
      }
      save();
    }
    if (['model', 'endpoint', 'executable'].includes(id)) {
      config[id] = el.value;
      if (plan) {
        plan = null;
        render();
      }
    }
    return true;
  }
  function change(el) {
    if (!input(el)) return false;
    const id = el.id.slice(7);
    if (bench.change(id, el)) return true;
    if (['import', 'return', 'report', 'sourcefile'].includes(id)) {
      void loadFile(id, el.files[0]);
      el.value = '';
      return true;
    }
    if (id === 'provider') {
      plan = null;
      const provider = el.value;
      config = {
        provider,
        endpoint: '',
        executable: '',
        model:
          provider === 'local'
            ? d.getModels().find((m) => parseLocalModel(m.id))?.id || ''
            : provider === 'openrouter' && !parseLocalModel(db().agents.milo.model)
              ? db().agents.milo.model
              : '',
      };
    } else if (['track', 'count', 'preference'].includes(id)) {
      lab()[id] = id === 'count' ? Number(el.value) : id === 'preference' ? el.checked : el.value;
    } else if (Object.hasOwn(form, id)) form[id] = el.type === 'checkbox' ? el.checked : el.value;
    else return true;
    save();
    render();
    return true;
  }
  return {
    view,
    action,
    input,
    change,
    stop() {
      controller?.abort();
      controller = null;
    },
  };
}
