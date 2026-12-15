import { issueFor, promptKey } from './dataset-engine.js';

function shingles(key) {
  const words = key.match(/[\p{L}\p{N}]+/gu) || [];
  if (words.length < 5) return new Set();
  return new Set(words.slice(1).map((word, index) => words[index] + ' ' + word));
}

function similarity(left, right) {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const pair of left) if (right.has(pair)) shared++;
  return shared / (left.size + right.size - shared);
}

function rowIssue(row) {
  if (
    typeof row?.prompt !== 'string' ||
    typeof row.response !== 'string' ||
    (row.rejected !== undefined && typeof row.rejected !== 'string')
  )
    return 'Use text for the prompt and each answer.';
  if (row.prompt.length > 1500 || row.response.length > 4000 || (row.rejected || '').length > 4000)
    return 'Shorten the prompt or answer.';
  return issueFor(row);
}

export function auditRows(rows) {
  if (!Array.isArray(rows) || rows.length > 60) throw Error('Audit up to 60 Garden rows at a time.');
  const flags = [];
  const pairs = [];
  const parents = Array.from(rows, (_, index) => index);
  function root(index) {
    while (parents[index] !== index) index = parents[index];
    return index;
  }
  const groupOwners = new Map();
  const items = Array.from(rows, (row, index) => {
    if (row?.decision === 'skip') return null;
    const issue = rowIssue(row);
    if (issue) flags.push({ index, code: 'invalid', message: issue });
    if (row?.review?.score >= 1 && row.review.score <= 2)
      flags.push({ index, code: 'low-review', message: 'Check the answer against the review feedback.' });
    if (typeof row?.group === 'string' && row.group.length <= 240 && row.group.trim()) {
      const group = row.group.trim();
      if (groupOwners.has(group)) parents[index] = root(groupOwners.get(group));
      else groupOwners.set(group, index);
    }
    const key = typeof row?.prompt === 'string' && row.prompt.length <= 1500 ? promptKey(row.prompt) : '';
    const answer =
      typeof row?.response === 'string' && row.response.length <= 4000 ? promptKey(row.response) : '';
    return { key, answer, shingles: shingles(key) };
  });
  for (let left = 0; left < items.length; left++) {
    if (!items[left]?.key) continue;
    for (let right = left + 1; right < items.length; right++) {
      if (!items[right]?.key) continue;
      const exact = items[left].key === items[right].key;
      const score = exact ? 1 : similarity(items[left].shingles, items[right].shingles);
      if (score < 0.75) continue;
      const kind = exact ? 'duplicate' : 'near-duplicate';
      const conflict = Boolean(
        items[left].answer && items[right].answer && items[left].answer !== items[right].answer,
      );
      pairs.push({ left, right, similarity: score, kind, conflict });
      const message = conflict
        ? 'Similar prompts have different answers. Check whether both answers fit.'
        : exact
          ? 'This prompt repeats another row.'
          : 'This prompt is similar to another row. Keep them in the same split.';
      flags.push({ index: left, relatedIndex: right, code: kind, message });
      flags.push({ index: right, relatedIndex: left, code: kind, message });
      parents[root(right)] = root(left);
    }
  }
  const groupsByRoot = new Map();
  items.forEach((item, index) => {
    if (!item) return;
    const key = root(index);
    if (!groupsByRoot.has(key)) groupsByRoot.set(key, []);
    groupsByRoot.get(key).push(index);
  });
  const groups = Array.from(groupsByRoot.values());
  const overlaps = groups.flatMap((group) => {
    const train = group.filter((index) => rows[index]?.decision === 'train');
    const hold = group.filter((index) => rows[index]?.decision === 'hold');
    return train.length && hold.length ? [{ train, hold }] : [];
  });
  return { flags, pairs, groups, overlaps };
}

export function proposeSplit(rows, { holdoutFraction = 0.2 } = {}) {
  if (!Number.isFinite(holdoutFraction) || holdoutFraction < 0 || holdoutFraction > 1)
    throw Error('Use a holdout fraction from 0 to 1.');
  const audit = auditRows(rows);
  const blocked = new Set(audit.flags.filter(({ code }) => code === 'invalid').map(({ index }) => index));
  const train = [];
  const hold = [];
  const decisions = [];
  const free = [];
  for (const group of audit.groups) {
    const hasTrain = group.some((index) => rows[index]?.decision === 'train');
    const hasHold = group.some((index) => rows[index]?.decision === 'hold');
    const pending = [];
    const used = new Set();
    for (const index of group) {
      if (blocked.has(index)) continue;
      const { decision, prompt } = rows[index];
      if (decision === 'train' || decision === 'hold') {
        (decision === 'train' ? train : hold).push(index);
        used.add(promptKey(prompt));
      } else pending.push(index);
    }
    const eligible = pending.filter((index) => {
      const key = promptKey(rows[index].prompt);
      if ((hasTrain && hasHold) || used.has(key)) {
        blocked.add(index);
        return false;
      }
      used.add(key);
      return true;
    });
    if (!eligible.length) continue;
    if (hasTrain || hasHold) {
      const decision = hasTrain ? 'train' : 'hold';
      (hasTrain ? train : hold).push(...eligible);
      decisions.push(...eligible.map((index) => ({ index, decision })));
    } else free.push(eligible);
  }

  const total = train.length + hold.length + free.reduce((count, group) => count + group.length, 0);
  const targetHold = Math.round(total * holdoutFraction);
  // Keep one candidate assignment per attainable holdout size. At most 61 sizes exist.
  const choices = new Map([[0, []]]);
  free.forEach((group, index) => {
    for (const [size, selected] of Array.from(choices)) {
      if (!choices.has(size + group.length)) choices.set(size + group.length, [...selected, index]);
    }
  });
  const ranked = Array.from(choices).sort(([a], [b]) => {
    const distance = (extra) => {
      const size = hold.length + extra;
      const emptySplit = holdoutFraction > 0 && holdoutFraction < 1 && (size === 0 || size === total);
      return (emptySplit ? total + 1 : 0) + Math.abs(size - targetHold);
    };
    return distance(a) - distance(b) || a - b;
  });
  const heldGroups = new Set(ranked[0][1]);
  free.forEach((group, index) => {
    const decision = heldGroups.has(index) ? 'hold' : 'train';
    (decision === 'hold' ? hold : train).push(...group);
    decisions.push(...group.map((rowIndex) => ({ index: rowIndex, decision })));
  });
  const byIndex = (a, b) => a - b;
  return {
    decisions: decisions.sort((a, b) => a.index - b.index),
    train: train.sort(byIndex),
    hold: hold.sort(byIndex),
    targetHold,
    blocked: [...blocked].sort(byIndex),
    audit,
  };
}
