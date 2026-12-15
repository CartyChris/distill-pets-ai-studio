import { issueFor } from './dataset-engine.js';

export const DATASET_IMPORT_MAX_BYTES = 2_000_000;
const maxRows = 60;
const formats = new Set(['auto', 'csv', 'tsv', 'json', 'jsonl', 'qa', 'txt']);
const qaLabel = /^[ \t]*(q(?:uestion)?|a(?:nswer)?):[ \t]?/i;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const blank = (value) => typeof value === 'string' && !value.trim();

function jsonValue(text, where) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error(`Invalid JSON in ${where}.`);
  }
}

function* delimitedRecords(text, delimiter) {
  let fields = [],
    cell = '',
    state = 'start';
  let line = 1,
    startLine = 1;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    const newline = char === '\n' || char === '\r';
    if (state === 'quoted') {
      if (char === undefined) throw Error(`Unclosed quote on line ${startLine}.`);
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        state = 'closed';
      } else {
        cell += char;
        if (newline && !(char === '\r' && text[i + 1] === '\n')) line++;
      }
      continue;
    }
    if (char === delimiter || newline || char === undefined) {
      fields.push(cell);
      if (char !== delimiter) {
        if (fields.length > 1 || cell.trim() || state === 'closed') {
          yield { fields, line: startLine };
        }
        fields = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
        startLine = ++line;
      }
      cell = '';
      state = 'start';
    } else if (char === '"' && state === 'start') {
      state = 'quoted';
    } else if (char === '"' || state === 'closed') {
      throw Error(`Unexpected character near a quote on line ${line}.`);
    } else {
      cell += char;
      state = 'value';
    }
  }
}

export function* tableRows(text, delimiter) {
  let header;
  for (const { fields, line } of delimitedRecords(text, delimiter)) {
    if (!header) {
      header = fields.map((field) => field.trim().toLowerCase());
      if (header.length < 2 || header.some((key) => !key) || new Set(header).size !== header.length) {
        throw Error('Use distinct column headings such as prompt and response.');
      }
      continue;
    }
    if (fields.length !== header.length) {
      throw Error(`Line ${line} has ${fields.length} fields. Expected ${header.length}.`);
    }
    const row = Object.fromEntries(header.flatMap((key, i) => (blank(fields[i]) ? [] : [[key, fields[i]]])));
    for (const key of ['messages', 'conversations', 'history']) {
      if (row[key]?.trim()) row[key] = jsonValue(row[key], `${key} on line ${line}`);
    }
    yield [row, `Line ${line}`];
  }
}

function* qaRows(text) {
  let row, field, startLine;
  for (const [i, line] of text.split(/\r\n|\r|\n/).entries()) {
    const label = qaLabel.exec(line);
    if (label?.[1].toLowerCase().startsWith('q')) {
      if (row) {
        if (row.answer !== undefined) row.answer = row.answer.trimEnd();
        yield [row, `Card on line ${startLine}`];
      }
      row = { question: line.slice(label[0].length) };
      field = 'question';
      startLine = i + 1;
    } else if (label) {
      if (!row || field === 'answer') throw Error(`Expected a question before the answer on line ${i + 1}.`);
      row.answer = line.slice(label[0].length);
      field = 'answer';
    } else if (row) {
      row[field] += '\n' + line;
    } else if (line.trim()) {
      throw Error(`Start the card on line ${i + 1} with Q: or Question:.`);
    }
  }
  if (row) {
    if (row.answer !== undefined) row.answer = row.answer.trimEnd();
    yield [row, `Card on line ${startLine}`];
  }
}

function* jsonRows(value) {
  const rows = Array.isArray(value) ? value : Array.isArray(value?.rows) ? value.rows : [value];
  for (const [i, row] of rows.entries()) yield [row, `Row ${i + 1}`];
}

function* jsonLines(text) {
  for (const [i, line] of text.split(/\r\n|\r|\n/).entries()) {
    if (line.trim()) yield [jsonValue(line, `line ${i + 1}`), `Line ${i + 1}`];
  }
}

function messages(value) {
  if (!Array.isArray(value) || !value.length) throw Error('Expected a conversation with text messages.');
  return value.map((message) => {
    const rawRole = message?.role ?? message?.from;
    const role = rawRole === 'human' ? 'user' : rawRole === 'gpt' ? 'assistant' : rawRole;
    const content = message?.content ?? message?.value;
    if (
      !['system', 'developer', 'user', 'assistant'].includes(role) ||
      typeof content !== 'string' ||
      blank(content) ||
      message.tool_calls != null ||
      message.function_call != null ||
      message.truncated === true ||
      message.error ||
      (message.status && message.status !== 'complete')
    ) {
      throw Error(
        'Use complete text-only system, developer, user and assistant messages without tool calls.',
      );
    }
    return { role, content };
  });
}

function promptText(context) {
  if (context.at(-1)?.role !== 'user') throw Error('A conversation prompt must end with a user message.');
  if (context.length === 1) return context[0].content;
  return context.map(({ role, content }) => `${role}: ${content}`).join('\n\n');
}

function answerPart(value) {
  if (!Array.isArray(value)) return { answer: value, context: [] };
  const turns = messages(value);
  if (turns.at(-1).role !== 'assistant')
    throw Error('A conversation answer must end with an assistant message.');
  return { answer: turns.at(-1).content, context: turns.slice(0, -1) };
}

function preference(raw) {
  if (raw.prompt !== undefined && typeof raw.prompt !== 'string' && !Array.isArray(raw.prompt)) {
    throw Error('Provide a text or conversation prompt for the preference pair.');
  }
  const chosen = answerPart(raw.chosen);
  const rejected = answerPart(raw.rejected);
  const context = Array.isArray(raw.prompt)
    ? messages(raw.prompt)
    : typeof raw.prompt === 'string'
      ? [{ role: 'user', content: raw.prompt }]
      : chosen.context;
  if (raw.prompt === undefined && (!chosen.context.length || !rejected.context.length)) {
    throw Error('Add an explicit prompt or use a shared conversation in both alternatives.');
  }
  for (const alternate of [chosen, rejected]) {
    if (alternate.context.length && JSON.stringify(alternate.context) !== JSON.stringify(context)) {
      throw Error('Chosen and rejected answers must share the same conversation prompt.');
    }
  }
  return { prompt: promptText(context), response: chosen.answer, rejected: rejected.answer };
}

function alpacaPrompt(raw) {
  for (const key of ['input', 'system']) {
    if (raw[key] != null && typeof raw[key] !== 'string') throw Error(`Expected text in ${key}.`);
  }
  const prompt = [raw.instruction, raw.input].filter((value) => value && !blank(value)).join('\n\n');
  const context = [];
  if (raw.system && !blank(raw.system)) context.push({ role: 'system', content: raw.system });
  if (raw.history != null && !blank(raw.history)) {
    if (
      !Array.isArray(raw.history) ||
      raw.history.some(
        (pair) =>
          !Array.isArray(pair) ||
          pair.length !== 2 ||
          pair.some((part) => typeof part !== 'string' || blank(part)),
      )
    ) {
      throw Error('Alpaca history must contain two-text prompt and answer pairs.');
    }
    for (const [user, assistant] of raw.history) {
      context.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
    }
  }
  return promptText([...context, { role: 'user', content: prompt }]);
}

function normalizedRow(raw) {
  if (!record(raw)) throw Error('Expected an object with a prompt and an answer.');
  if (raw.truncated === true || raw.error || (raw.status && raw.status !== 'complete')) {
    throw Error('The row is marked incomplete.');
  }
  if (['images', 'videos', 'audios', 'tools'].some((key) => raw[key]?.length)) {
    throw Error('Use text-only rows without media or tools.');
  }
  let row;
  const conversations = raw.messages ?? raw.conversations;
  if (conversations != null && !blank(conversations)) {
    const { answer, context } = answerPart(conversations);
    if (raw.system != null && !blank(raw.system)) {
      if (typeof raw.system !== 'string') throw Error('Expected text in system.');
      context.unshift({ role: 'system', content: raw.system });
    }
    row = { prompt: promptText(context), response: answer };
    if (raw.rejected != null && !blank(raw.rejected)) row.rejected = raw.rejected;
  } else if (Array.isArray(raw.prompt) || Array.isArray(raw.chosen) || Array.isArray(raw.rejected)) {
    row = preference(raw);
  } else {
    row = {
      prompt:
        raw.prompt ??
        raw.question ??
        (typeof raw.instruction === 'string' && !blank(raw.instruction) ? alpacaPrompt(raw) : raw.input),
      response: raw.chosen ?? raw.response ?? raw.answer ?? raw.completion ?? raw.output,
    };
    if (raw.rejected != null && !blank(raw.rejected)) row.rejected = raw.rejected;
  }
  if (raw.chosen != null && !blank(raw.chosen) && (row.rejected == null || blank(row.rejected))) {
    throw Error('A chosen answer needs a rejected alternative.');
  }
  if (
    typeof row.prompt !== 'string' ||
    blank(row.prompt) ||
    typeof row.response !== 'string' ||
    blank(row.response)
  ) {
    throw Error('Provide a text prompt and a text answer.');
  }
  if (row.rejected !== undefined && typeof row.rejected !== 'string')
    throw Error('Provide a text rejected answer.');
  if (row.prompt.length > 1500 || row.response.length > 4000 || (row.rejected?.length ?? 0) > 4000) {
    throw Error('Prompts must fit 1,500 characters and answers 4,000 characters.');
  }
  const issue = issueFor(row);
  if (issue) throw Error(issue);
  if (raw.source != null && !blank(raw.source)) {
    if (typeof raw.source !== 'string' || raw.source.length > 240)
      throw Error('Source must be text up to 240 characters.');
    row.source = raw.source;
  }
  return row;
}

function* candidates(text, format) {
  if (format === 'auto') {
    const start = text.trimStart();
    if (start.startsWith('[') || start.startsWith('{')) {
      let value;
      try {
        value = JSON.parse(text);
      } catch {
        if (start.startsWith('[')) throw Error('Invalid JSON array.');
        yield* jsonLines(text);
        return;
      }
      yield* jsonRows(value);
      return;
    }
    if (qaLabel.test(start)) format = 'qa';
    else {
      const header = start.split(/\r\n|\r|\n/, 1)[0];
      if (header.includes('\t')) format = 'tsv';
      else if (header.includes(',')) format = 'csv';
      else throw Error('Use CSV or TSV with headings, JSON or JSONL rows, or Q:/A: cards.');
    }
  }
  if (format === 'json') yield* jsonRows(jsonValue(text, 'the dataset'));
  else if (format === 'jsonl') yield* jsonLines(text);
  else if (format === 'qa' || format === 'txt') yield* qaRows(text);
  else yield* tableRows(text, format === 'tsv' ? '\t' : ',');
}

export function parseDataset(text, format = 'auto') {
  if (!formats.has(format)) throw Error('Unknown dataset format.');
  if (typeof text !== 'string') throw Error('Provide dataset text.');
  if (
    text.length > DATASET_IMPORT_MAX_BYTES ||
    new TextEncoder().encode(text).length > DATASET_IMPORT_MAX_BYTES
  ) {
    throw Error('Use a dataset up to 2 MB.');
  }
  const rows = [];
  for (const [raw, where] of candidates(text.replace(/^\uFEFF/, ''), format)) {
    if (rows.length === maxRows) throw Error('Import up to 60 rows at a time.');
    try {
      rows.push(normalizedRow(raw));
    } catch (error) {
      throw Error(`${where}: ${error.message}`);
    }
  }
  if (!rows.length) throw Error('Add at least one prompt and answer.');
  return rows;
}
