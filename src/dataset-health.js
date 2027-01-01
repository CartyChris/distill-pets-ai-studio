// Checks a reviewed batch for problems that quietly spoil training data. Every
// check runs on this device, explains itself and points at the rows involved.
// It gives advice only: nothing here approves, edits or removes an example.
import { auditRows } from './dataset-curation.js';

const SECRET = [
  [/\bsk-(?:or-|ant-|proj-)?[A-Za-z0-9_-]{20,}/, 'an API key'],
  [/\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'a GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS key'],
  [/\bAIza[0-9A-Za-z_-]{35}/, 'a Google API key'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, 'a sign-in token'],
];
const EMAIL = /\b[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/;
const SSN = /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/;
const PLACEHOLDER = /\blorem ipsum\b|\bTODO\b|\bTBD\b|\[(?:insert|your|add|fill)\b[^\]]{0,60}\]|\{\{[^{}]{1,60}\}\}|<(?:insert|your)[^>]{0,60}>/i;
const PERSONA = /\bas an? (?:AI|artificial intelligence)(?: language)? (?:model|assistant)\b|\bmy (?:knowledge|training)(?: data)? cut-?off\b/i;
const REFUSAL = /^(?:i'?m sorry|i am sorry|sorry),? (?:but )?i (?:can'?t|cannot|can not|am unable)|^i (?:can'?t|cannot) (?:help|assist|comply)/i;

function cardNumber(text) {
  for (const match of text.matchAll(/\b\d(?:[ -]?\d){12,18}\b/g)) {
    const digits = match[0].replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let n = Number(digits[digits.length - 1 - i]);
      if (i % 2) n = n > 4 ? n * 2 - 9 : n * 2;
      sum += n;
    }
    if (digits.length >= 13 && sum % 10 === 0 && !/^(\d)\1+$/.test(digits)) return true;
  }
  return false;
}
export function privateDetail(text) {
  for (const [pattern, name] of SECRET) if (pattern.test(text)) return name;
  if (SSN.test(text)) return 'a Social Security number';
  if (cardNumber(text)) return 'a payment card number';
  if (EMAIL.test(text)) return 'an email address';
  return '';
}
export function looksCutOff(text) {
  const answer = text.trim();
  if ((answer.match(/^\s*```/gm) || []).length % 2) return true;
  if (answer.length < 160) return false;
  // Lists, code and tables may end without punctuation. Long prose seldom does.
  const last = answer.split('\n').at(-1).trim();
  if (/^(?:[-*•|#>]|\d+[.)])/.test(last) || /^```|[}\])>`|;:]$/.test(last)) return false;
  return /[\p{L}\p{N},]$/u.test(answer) && last.split(/\s+/).length > 5;
}
function brokenJSON(row) {
  if (!/\bJSON\b/.test(row.prompt) || !/\b(?:return|reply|respond|answer|output|give|write|extract|as|in|valid)\b/i.test(row.prompt)) return false;
  const body = row.response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!/^[[{]/.test(body)) return false;
  try { JSON.parse(body); return false; } catch { return true; }
}
const opening = (text) => (text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).slice(0, 3).join(' ');
const numbers = (indexes) => indexes.map((index) => index + 1);

export function datasetHealth(rows) {
  const active = rows.flatMap((row, index) =>
    row && row.decision !== 'skip' && typeof row.prompt === 'string' && typeof row.response === 'string' ? [{ row, index }] : [],
  );
  const findings = [];
  const add = (id, level, title, advice, indexes = []) => {
    if (indexes.length || level === 'tip') findings.push({ id, level, title, advice, rows: [...new Set(indexes)].sort((a, b) => a - b) });
  };
  const where = (test) => active.filter(({ row }) => test(row)).map(({ index }) => index);
  if (!active.length) return { score: null, label: 'Nothing to check yet', findings, flagged: new Map() };

  const audit = auditRows(rows);
  const details = new Map();
  for (const { row, index } of active) {
    const found = privateDetail([row.prompt, row.response, row.rejected || ''].join('\n'));
    if (found) details.set(index, found);
  }
  const kinds = [...new Set(details.values())];
  add('private', 'fix', `Private detail in ${details.size === 1 ? 'one example' : details.size + ' examples'}`,
    `Found ${kinds.slice(0, 3).join(', ')}. A trained model can repeat it, so replace it with a made-up value.`, [...details.keys()]);
  add('invalid', 'fix', 'Incomplete examples', 'Fill in the prompt and a distinct answer.',
    audit.flags.filter((flag) => flag.code === 'invalid').map((flag) => flag.index));
  add('leak', 'fix', 'Test questions resemble training questions', 'Move each similar group to one side, or the test score will look better than it is.',
    audit.overlaps.flatMap(({ train, hold }) => [...train, ...hold]));
  add('conflict', 'fix', 'Similar questions, different answers', 'Check which answer is right. Conflicting lessons teach guessing.',
    audit.pairs.filter((pair) => pair.conflict).flatMap((pair) => [pair.left, pair.right]));
  add('cut', 'fix', 'Answers that stop mid-sentence', 'Finish the answer, or the model learns to stop early.', where((row) => looksCutOff(row.response)));
  add('json', 'fix', 'Broken JSON answers', 'The question asks for JSON and the answer does not parse.', where(brokenJSON));
  add('placeholder', 'fix', 'Leftover placeholders', 'Replace the template text with a real value.', where((row) => PLACEHOLDER.test(row.prompt + '\n' + row.response)));
  add('persona', 'warn', 'Answers that mention being an AI', 'Remove the phrase unless you want every reply to say it.', where((row) => PERSONA.test(row.response)));
  add('refusal', 'warn', 'Refusals', 'Keep these only when refusing is the lesson.', where((row) => REFUSAL.test(row.response.trim())));
  add('repeat', 'warn', 'Repeated questions', 'Skip the repeats or change what they ask.',
    audit.pairs.filter((pair) => pair.kind === 'duplicate').flatMap((pair) => [pair.left, pair.right]));

  if (active.length >= 6) {
    const starts = new Map();
    for (const { row, index } of active) {
      const key = opening(row.response);
      if (key) starts.set(key, [...(starts.get(key) || []), index]);
    }
    const [phrase, same] = [...starts].sort((a, b) => b[1].length - a[1].length)[0] || ['', []];
    if (same.length >= 4 && same.length / active.length >= 0.4)
      add('opening', 'warn', `${same.length} answers open with “${phrase}”`, 'Vary the first words, or the model will copy the habit.', same);
    const sizes = active.map(({ row }) => row.response.length).sort((a, b) => a - b);
    const middle = sizes[sizes.length >> 1];
    const long = active.filter(({ row }) => row.response.length > Math.max(900, middle * 6)).map(({ index }) => index);
    add('length', 'warn', 'Much longer than the rest', 'Long answers carry more weight in training. Trim them if the extra length is not the lesson.', long);
  }
  const train = where((row) => row.decision === 'train').length,
    hold = where((row) => row.decision === 'hold').length,
    pending = active.length - train - hold;
  if (train && !hold) add('no-test', 'tip', 'No test questions yet', 'Hold out about one in five, so you can tell whether training helped.');
  else if (train + hold >= 10 && hold / (train + hold) > 0.5) add('big-test', 'tip', 'More test than training', 'Move some held-out examples to training.');
  if (!pending && train && train < 10) add('small', 'tip', `${train} training ${train === 1 ? 'example is' : 'examples are'} enough to practice`, 'For a lasting change in style or format, aim for a few dozen varied examples.');

  const cost = { fix: 9, warn: 4, tip: 3 };
  const lost = findings.reduce((sum, item) => {
    const share = item.rows.length / active.length;
    return sum + cost[item.level] + (item.level === 'tip' ? 0 : Math.min(1, share) * cost[item.level] * 3);
  }, 0);
  const score = Math.max(0, Math.round(100 - lost));
  const serious = findings.some((item) => item.level === 'fix');
  const flagged = new Map();
  for (const item of findings) for (const index of item.rows) flagged.set(index, [...(flagged.get(index) || []), item]);
  return {
    score,
    label: serious ? 'Fix a few things first' : score >= 90 ? 'Looking healthy' : 'Worth another look',
    findings,
    flagged,
    counts: { total: active.length, train, hold, pending },
  };
}
// A plain record for the exported manifest: no example text, only what was found.
export const healthRecord = ({ score, findings, counts }) => ({
  score,
  counts,
  findings: findings.map(({ id, level, title, rows }) => ({ id, level, title: id === 'opening' ? 'Repeated opening' : title, rows: numbers(rows) })),
});
