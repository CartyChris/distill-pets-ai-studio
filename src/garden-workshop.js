import { makePairs, trainPairs } from './pair-engine.js';
import { pairZip } from './kit-loader.js';
import { templateRows, buildRows, fromWorkspace, proposedReview, datasetZip } from './garden-tools.js';
import { appendRows, splitRows } from './dataset-engine.js';
import './garden-workshop.css';

const practiceRounds = 5;
const field = (id) => document.getElementById('garden-' + id);
const percent = (x) => (100 * x).toFixed(1) + '%';
const trainingGoals = {
  repair: 'Repair a student mistake. Explain what changed and include a regression check.',
  extract: 'Answer questions from the supplied material. Flag information the source does not provide.',
  variants: 'Adapt the skill in the example to a different situation, including a boundary case.',
  taste: 'Critique a mobile screen and suggest specific, accessible design changes.',
};
const site = () => document.documentElement.hasAttribute('data-lesson-inbox');
async function inbox(action, code) {
  if (!site() || !/^[a-f0-9]{32}$/.test(code))
    throw Error('Paste the 32-character code from the Distill Pets plugin.');
  const response = await fetch('/relay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ action, code }),
  });
  if (!response.ok) throw Error('Check that this code belongs to you and is less than 24 hours old.');
  return response.json();
}

export function workshop(d, button, go, setNotice) {
  const h = d.escape;
  let owner,
    draft = '',
    showPlan = false,
    lastCode = '',
    fetching = false,
    settings,
    split,
    result,
    index,
    guesses,
    correct,
    practiceStart;
  const lab = () => d.getDB().garden;
  function reset() {
    owner = lab();
    draft = '';
    showPlan = false;
    lastCode = '';
    settings = { seed: 11, count: 200, family: 'mixed' };
    resetPairs();
  }
  function resetPairs() {
    split = makePairs(settings);
    result = null;
    practiceStart = 0;
    resetRound();
  }
  function resetRound() {
    index = 0;
    guesses = [];
    correct = 0;
  }
  function open(stage) {
    if (owner !== lab()) reset();
    showPlan = false;
    go(stage);
  }
  function add(rows) {
    appendRows(lab(), rows);
    open('review');
    setNotice(rows.length + ' new examples. Check the source and answers before choosing a split.');
  }
  function starts() {
    const entries = fromWorkspace(d.getDB());
    return `<div class="gw-columns"><article class="card">
 <span class="gw-kicker">From your files</span><h3>Bring your own examples</h3>
 <label class="grove-file">Choose a dataset · 2 MB max<input id="garden-import" type="file" accept=".json,.jsonl,.csv,.tsv,.txt"></label>
 <label>Or paste a spreadsheet, chat or Q/A cards<textarea id="garden-paste" maxlength="2000000" placeholder="Q: When is check-in?&#10;A: After 3 pm.">${h(draft)}</textarea></label>
 <div class="grove-row">${button('parse', 'Review pasted rows', 'primary')}${button('try-paste', 'Fill an example')}${button('add', 'Write a pair')}</div>
 <details><summary>Supported formats</summary><p>Up to 60 examples per batch. Use Q: and A: on separate lines, CSV or TSV with headings, JSON or JSONL. Chat, ShareGPT, Alpaca, prompt / response and chosen / rejected pairs are recognized. For chats the final assistant reply is the target. Earlier turns become context.</p></details>
 <details id="garden-template"><summary>Turn a table into questions</summary>
 <p>Use a column name in braces. We fill one pair per row on this device.</p>
 <label>Prompt pattern<input id="garden-qpattern" maxlength="1500" value="Where does {animal} live?"></label>
 <label>Answer pattern<input id="garden-apattern" maxlength="4000" value="In {habitat}."></label>
 <label>Paste CSV or tab-separated cells<textarea id="garden-table" maxlength="200000">animal,habitat
a clownfish,a sea anemone
a meerkat,an underground burrow</textarea></label>${button('template', 'Build from table')}</details>
 ${entries.length ? `<label>Reuse a completed task or chip<select id="garden-existing">${entries.map((r, i) => `<option value="${i}">${h(r.prompt.slice(0, 75))}</option>`).join('')}</select></label>${button('reuse', 'Add to review')}` : ''}</article>
 <div class="garden-stack"><article class="card"><span class="gw-kicker">With a teacher</span><h3>What do you have?</h3>
 <p class="help">Choose a starting point, add your material, then preview the request. Use a development mistake here. Keep final test questions private.</p>
 <div class="gw-choices">${[
   ['extract', 'Notes or a document', 'Build grounded Q/A'],
   ['variants', 'One good answer', 'Vary the difficulty'],
   ['repair', 'A student mistake', 'Practice a correction'],
   ['taste', 'A design brief', 'Compare two answers'],
 ]
   .map(([id, name, sub]) => button('recipe-' + id, `<strong>${name}</strong><span>${sub} ↗</span>`))
   .join('')}</div>
 ${button('seeds', 'Use a private memory bank →')}</article>
 <article class="card"><span class="gw-kicker">ChatGPT</span>${
   site()
     ? `<h3>Import a plugin draft</h3>
 <p>In ChatGPT with Distill Pets enabled, ask “Create six Q/A examples about my notes with create_dataset_draft and give me the code.” Only share material you have permission to use.</p>
 <label>Private draft code<input id="garden-code" value="${h(lastCode)}" autocapitalize="off" autocomplete="off" maxlength="32"></label><div class="grove-row">${button('collect', 'Bring to review')}${button('remove', 'Delete draft')}</div><small>Access expires in 24 hours. Delete the stored draft here when finished.</small>`
     : `<h3>Use your own chat</h3><p>Ask for JSON rows with prompt, response and optionally rejected. Paste the array here. The private Site also accepts draft codes from the Distill Pets plugin.</p>`
 }</article></div></div>`;
  }
  function audit() {
    const rows = lab().rows;
    if (!rows.length) return '';
    const { audit, decisions, blocked } = proposedReview(lab());
    return `<article class="card gw-audit"><div class="grove-row"><strong>Quality check</strong><span>${audit.groups.length} groups · ${audit.pairs.length} similar pairs · ${audit.overlaps.length} split risks</span>${decisions.length ? button('suggest', showPlan ? 'Hide suggestions' : 'Suggest a split') : ''}</div>
 ${audit.overlaps.length ? '<p class="notice">Similar questions cross the split. Review the flagged rows before using your test scores.</p>' : ''}
 ${
   audit.flags.length
     ? `<details><summary>Check ${audit.flags.length} signals</summary>${audit.flags
         .slice(0, 20)
         .map(
           (f) =>
             `<p>Row ${f.index + 1}${Number.isInteger(f.relatedIndex) ? ' and ' + (f.relatedIndex + 1) : ''} · ${h(f.message)}</p>`,
         )
         .join('')}${audit.flags.length > 20 ? 'Showing the first 20.' : ''}</details>`
     : ''
 }
 ${
   showPlan && decisions.length
     ? `<p>Targeting 20% held out. Similar questions stay together where possible. Existing decisions stay in place. Check for paraphrases the word matcher may miss.</p>
 ${['train', 'hold']
   .map(
     (k) =>
       `<div><strong>${k === 'train' ? 'Train' : 'Hold out'}</strong> · ${
         decisions
           .filter((x) => x.decision === k)
           .map((x) => x.index + 1)
           .join(', ') || 'No new rows'
       }</div>`,
   )
   .join('')}
 ${blocked.length ? 'Some rows need manual review.' : ''}
 <label class="garden-check"><input type="checkbox" id="garden-reviewed"> I checked the proposed examples and have permission to use them.</label>${button('apply', 'Apply reviewed split', 'primary')}`
     : ''
 }
 ${lastCode ? button('remove', 'Delete stored plugin draft') : ''}</article>`;
  }
  const practicePair = () => split.train[(practiceStart + index) % split.train.length];
  function explain(item, family) {
    const [a, b, c, d] = item.prompt.match(/\d+/g).map(Number);
    const left = family === 'race' ? a + b : a + b - c;
    const right = family === 'race' ? c + d : d;
    const comparison = left > right ? '>' : left === right ? '=' : '<';
    return family === 'race'
      ? `Red: ${a} + ${b} = ${left}. Blue: ${c} + ${d} = ${right}. ${left} ${comparison} ${right}.`
      : `${a} + ${b} − ${c} = ${left}. ${left} ${comparison} ${right}.`;
  }
  function pairView() {
    const pair = practicePair();
    const reveal = guesses.length === 2;
    const finished = reveal && index === practiceRounds - 1;
    const student = h(d.getDB().agents?.nova?.name || 'Nova');
    const completed = index + Number(reveal);
    const roundCorrect = guesses[0] === pair.a.label && guesses[1] === pair.b.label;
    const example = (item, label, other, position) =>
      `<div class="gw-example"><span class="gw-kicker">Question ${label}</span><p>${item.prompt
        .split(' ')
        .map((word, i) => (other.prompt.split(' ')[i] === word ? h(word) : '<mark>' + h(word) + '</mark>'))
        .join(' ')}</p>
        ${reveal ? `<strong>Answer · ${item.label}</strong><small>${explain(item, pair.family)}</small>` : ''}
        ${guesses[position] ? `<small>Your pick · ${guesses[position]}</small>` : ''}</div>`;
    const question = guesses.length === 0 ? 'A' : 'B';
    return `<div class="gw-columns"><div class="garden-stack">
 <article class="card gw-lab"><div class="gw-practice-header"><span class="gw-kicker">Practice with ${student}</span><span>Pair ${index + 1} of ${practiceRounds} · Score ${correct}/${completed}</span></div>
 <h3>One number changes. What happens to the answer?</h3>
 ${example(pair.a, 'A', pair.b, 0)}${example(pair.b, 'B', pair.a, 1)}
 ${reveal
   ? `<p class="gw-practice-feedback" tabindex="-1" role="status" id="garden-practice-feedback">${roundCorrect ? 'Both answers correct. +1 point!' : 'Check the totals above. Both answers must be correct to earn a point.'}${finished ? ` Round complete. You solved ${correct} of ${practiceRounds} pairs.` : ''}</p>
     ${button('next', finished ? 'Play again' : 'Next pair →', 'primary')}`
   : `<div class="grove-row" role="group" aria-label="Predict question ${question}">${button('yes', `${question} is yes`)}${button('no', `${question} is no`)}</div>`}
 </article>
 ${result ? score() : ''}</div>
 <div class="garden-stack"><article class="card"><span class="gw-kicker">On this device · No API key</span><h3>Train a tiny network</h3>
 <p>Generate fresh number puzzles. A small neural network learns from four numbers per question. Each pair stays together, with 20% reserved for testing.</p>
 <label>Puzzles<select id="garden-family">${[
   ['mixed', 'Both games'],
   ['balance', 'Balance · add and subtract'],
   ['race', 'Race · compare totals'],
 ]
   .map(([k, v]) => `<option value="${k}" ${settings.family === k ? 'selected' : ''}>${v}</option>`)
   .join('')}</select></label>
 <div class="garden-split"><label>Pairs<select id="garden-size">${[20, 100, 200, 500, 1000].map((n) => `<option ${n === settings.count ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>Seed<input id="garden-seednum" type="number" min="1" max="999999" value="${settings.seed}"></label></div>
 <small>${split.train.length * 2} training questions · ${split.heldout.length * 2} test questions</small>
 <div class="grove-row">${button('fit', result ? 'Repeat training' : 'Train in browser', 'primary')}${button('fresh', 'New puzzles')}</div>
 <p class="help">Changing settings starts a fresh experiment. This classifier learns the two numeric patterns. It doesn’t read arbitrary text or update your pet’s language model.</p></article>
 <article class="card"><h3>Train a local language model</h3>
 <p>Take the same pairs to Python. For a compatible GPT-2 checkpoint, the optional trainer fades written hints in three stages and trains a separate answer head.</p>
 ${button('pairkit', 'Download training lab', 'primary')}
 <details><summary>After unzipping</summary><p>Open a terminal in the extracted folder. Try the CPU classifier first with Python 3.10+.</p><pre>python3 pair_lab.py train train-pairs.jsonl --test heldout-pairs.jsonl --out model.json</pre><p>For language-model training read LATENT.md, then validate the files before choosing a local model.</p><pre>python3 latent_lesson.py --data .</pre><p>For other architectures use the training examples in reviewed.jsonl with compatible tools. Never train on heldout.jsonl.</p></details>
 <small>Inspired by <a target="_blank" rel="noreferrer" href="https://github.com/SophonticAI/Geometric-Reasoner-124M">Sophontic’s public research</a>. Uses new puzzles and its own training rules. The original geometric gradient is proprietary.</small></article></div></div>`;
  }
  function score() {
    const { history, before, after } = result;
    return `<article class="card" id="garden-score" role="status"><span class="gw-kicker">Held out · ${split.heldout.length} pairs</span><h3>Before → After</h3>
 ${[
   ['strict', 'Both correct'],
   ['accuracy', 'Single answers'],
   ['flip', 'Answer changed'],
 ]
   .map(
     ([id, label]) =>
       `<div class="gw-score"><span>${label}</span><strong>${percent(before[id])} → ${percent(after[id])}</strong></div>`,
   )
   .join('')}
 <svg role="img" aria-label="Training accuracy over 160 epochs" viewBox="0 0 320 90" class="gw-plot"><path d="M0 8H320M0 45H320M0 82H320" stroke="currentColor" opacity=".18"/><polyline points="${history.map((v, i) => [i * 19.5 + 4, 82 - 74 * v].join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>
 <small>Training accuracy · 160 epochs</small><p>Both answers must be right to earn a point. Changing from one wrong answer to another earns none. The scores cover only these generated tasks.</p>
 ${button('pairkit', 'Save model, scores and data')}</article>`;
  }
  async function action(key) {
    const s = lab();
    if (owner !== s) reset();
    if (['create', 'flip'].includes(key)) open(key);
    else if (key === 'try-paste')
      draft =
        'Q: When can I check in?\nA: From 3 pm.\n\nQ: Can I bring a bicycle?\nA: Yes. Use the bike room by reception.\n\nQ: What is the cancellation window?\nA: Cancel at least 48 hours before arrival.';
    else if (key === 'template') {
      add(templateRows(field('qpattern').value, field('apattern').value, field('table').value));
    } else if (key === 'parse') {
      add(buildRows(field('paste').value));
      draft = '';
    } else if (key === 'reuse') {
      const row = fromWorkspace(d.getDB())[Number(field('existing').value)];
      add(buildRows(JSON.stringify([row])));
    } else if (key.startsWith('recipe-')) {
      const track = key.slice(7);
      if (!Object.hasOwn(trainingGoals, track)) throw Error('Select a supported recipe.');
      s.track = track;
      s.preference = ['repair', 'taste'].includes(track);
      if (!s.goal || Object.values(trainingGoals).includes(s.goal)) s.goal = trainingGoals[track];
      open('seeds');
      setNotice('Add your material and check the goal. Choose a teacher when ready.');
    } else if (key === 'suggest') showPlan = !showPlan;
    else if (key === 'apply') {
      if (!field('reviewed')?.checked) throw Error('Review the proposed rows and confirm permission first.');
      const copy = structuredClone(s);
      const { decisions } = proposedReview(copy);
      for (const { index, decision } of decisions) copy.rows[index].decision = decision;
      splitRows(copy);
      s.rows = copy.rows;
      showPlan = false;
      setNotice('Split applied. Check the counts and open Export.');
    } else if (key === 'data') {
      d.download('Garden-data.zip', datasetZip(s), 'application/zip');
      return;
    } else if (key === 'next') {
      if (guesses.length !== 2) return;
      index++;
      if (index === practiceRounds) {
        practiceStart = (practiceStart + practiceRounds) % split.train.length;
        resetRound();
      } else guesses = [];
    } else if (key === 'yes' || key === 'no') {
      if (guesses.length === 2) return;
      guesses.push(key);
      const { a, b } = practicePair();
      if (guesses[0] === a.label && guesses[1] === b.label) correct++;
    } else if (key === 'fit') {
      result = trainPairs(split);
    } else if (key === 'fresh') {
      settings.seed = (crypto.getRandomValues(new Uint32Array(1))[0] % 999999) + 1;
      resetPairs();
    } else if (key === 'pairkit') {
      d.download('Distill-Pets-Flip-Lab.zip', await pairZip(split, settings, result), 'application/zip');
      return;
    } else if (key === 'collect' || key === 'remove') {
      if (fetching) throw Error('Wait for the current draft request.');
      const code = field('code')?.value.trim() || lastCode;
      fetching = true;
      try {
        const response = await inbox(key === 'collect' ? 'dataset' : 'delete', code);
        if (s !== lab() || d.getBusy() || d.getPage() !== 'garden') return;
        if (key === 'remove') {
          lastCode = '';
          setNotice('Deleted the remote draft. Local examples are unchanged.');
        } else {
          add(buildRows(JSON.stringify(response.rows), 'ChatGPT draft'));
          lastCode = code;
        }
      } finally {
        fetching = false;
      }
    } else return false;
    d.save();
    d.render();
    if (key === 'yes' || key === 'no')
      (field('practice-feedback') || document.querySelector('[data-action="garden-yes"]'))?.focus();
    if (key === 'next') document.querySelector('[data-action="garden-yes"]')?.focus();
    if (key === 'fit') field('score')?.scrollIntoView({ block: 'center' });
    if (key === 'fresh' || key === 'next')
      document.querySelector('.gw-lab')?.scrollIntoView({ block: 'center' });
    return true;
  }
  return {
    reset,
    starts,
    audit,
    pairView,
    action,
    add,
    pairSummary() {
      return result
        ? 'Both correct · ' + percent(result.after.strict) + ' on ' + split.heldout.length + ' test pairs'
        : split.train.length + ' training pairs · ' + split.heldout.length + ' test pairs';
    },
    change(id, el) {
      if (id === 'paste') {
        draft = el.value;
        return true;
      }
      if (!['family', 'size', 'seednum'].includes(id)) return false;
      if (id === 'seednum' && (!el.value || !el.validity.valid)) {
        el.value = settings.seed;
        d.toast('Choose an integer from 1 to 999999.');
        return true;
      }
      settings[id === 'family' ? 'family' : id === 'size' ? 'count' : 'seed'] =
        id === 'family' ? el.value : Number(el.value);
      resetPairs();
      d.render();
      return true;
    },
  };
}
