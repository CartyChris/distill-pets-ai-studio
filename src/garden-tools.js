import { zipSync, strToU8 } from 'fflate';
import { parseDataset, tableRows } from './dataset-sources.js';
import { proposeSplit } from './dataset-curation.js';
import { splitRows } from './dataset-engine.js';
import { datasetHealth, healthRecord } from './dataset-health.js';

export const proposedReview = (lab) => proposeSplit(lab.rows);
export function buildRows(text, source = 'Pasted examples') {
  return parseDataset(text).map((row) => ({ ...row, source: row.source || source.slice(0, 240) }));
}
export function fromWorkspace(db) {
  return [
    ...db.tasks
      .filter((t) => t.status === 'complete' && !t.demo && t.text && t.prompt)
      .reverse()
      .map((t) => ({ prompt: t.prompt, response: t.text, source: 'Task · ' + t.model })),
    ...db.lessons
      .filter((l) => l.reviewed && l.approved && !l.demo)
      .flatMap((l) =>
        l.examples.map((e) => ({ prompt: e.prompt, response: e.completion, source: 'Chip · ' + l.title })),
      ),
  ];
}
export function datasetZip(lab) {
  const { train, heldout, log } = splitRows(lab);
  if (!train.length) throw Error('Choose at least one training example.');
  const lines = (rows) => rows.map((row) => JSON.stringify(row) + '\n').join('');
  const data = {
    'reviewed.jsonl': lines(train),
    'heldout.jsonl': lines(heldout),
    'chat.jsonl': lines(
      train.map(({ prompt, response }) => ({
        messages: [
          { role: 'user', content: prompt },
          { role: 'assistant', content: response },
        ],
      })),
    ),
    'alpaca.json': JSON.stringify(
      train.map(({ prompt, response }) => ({ instruction: prompt, input: '', output: response })),
      null,
      2,
    ),
    'dpo.jsonl': lines(
      train
        .filter((r) => r.rejected)
        .map(({ prompt, response, rejected }) => ({ prompt, chosen: response, rejected })),
    ),
    'manifest.json': JSON.stringify(
      {
        version: 1,
        training: train.length,
        evaluation: heldout.length,
        preferences: train.filter((r) => r.rejected).length,
        review: log,
        health: healthRecord(datasetHealth(lab.rows)),
      },
      null,
      2,
    ),
    'START-HERE.md':
      '# Your dataset\n\nChoose ONE training representation. Use reviewed.jsonl with the Python kit, chat.jsonl with chat trainers or alpaca.json for instruction tuning. The same examples appear in all three. For preference training use dpo.jsonl, which contains only examples with a rejected answer. Keep heldout.jsonl separate for testing. Keep the review manifest private. Check your data rights and remove secrets before sharing.\n',
  };
  return zipSync(Object.fromEntries(Object.entries(data).map(([name, content]) => [name, strToU8(content)])));
}

export function templateRows(question, answer, table) {
  if (!table.trim() || table.length > 200000) throw Error('Paste up to 200,000 characters of CSV or TSV.');
  if (!/\{[^{}]+\}/.test(question)) throw Error('Use a column such as {name} in the question.');
  const rows = [];
  const delimiter = table.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
  for (const [row, where] of tableRows(table, delimiter)) {
    if (rows.length === 60) throw Error('Use at most 60 table rows.');
    const fill = (pattern) => {
      let used = 0;
      return pattern.replace(/\{([^{}]+)\}/g, (_, field) => {
        const key = field.trim().toLowerCase();
        if (!Object.hasOwn(row, key) || typeof row[key] !== 'string' || !row[key].trim())
          throw Error(where + ' needs a value in column ' + key + '.');
        used += row[key].length;
        if (used > 4000) throw Error('Expanded row is too long.');
        return row[key];
      });
    };
    const prompt = fill(question),
      response = fill(answer);
    if (prompt.length > 1500 || response.length > 4000) throw Error('Expanded row is too long.');
    rows.push({ prompt, response, source: 'Table · ' + where });
  }
  return buildRows(JSON.stringify(rows));
}
