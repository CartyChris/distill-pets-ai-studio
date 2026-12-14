import { buildPrompt, domains, parseCoaching } from './course-engine.js';
import { validateLesson } from './transfer-pack.js';
import { appendRows, splitRows } from './dataset-engine.js';
export const routes = {
  chat: 'ChatGPT',
  codex: 'Codex plan',
  openai: 'OpenAI API',
  openrouter: 'OpenRouter',
  local: 'Local Mac',
  manual: 'Copy / paste',
};
export const names = {
  teacher: 'Teacher',
  student: 'Student',
  coach: 'Teacher feedback',
  baseline: 'Original target',
  target: 'Target with lesson',
};
export const actor = (r) => (r === 'coach' ? 'teacher' : r === 'baseline' ? 'target' : r);
export const blank = () => ({
  goal: '',
  domain: 'code',
  teacher: '',
  student: '',
  target: '',
  teacherVia: 'chat',
  studentVia: 'chat',
  targetVia: 'manual',
  source: '',
  brief: '',
  attempt: '',
  critique: '',
  instructions: '',
  examples: [],
  tests: [],
  challenge: '',
  baseline: '',
  targetAnswer: '',
  approved: false,
  demo: false,
  verdict: '',
  notes: '',
  flipped: false,
});
export function cleanFlow(raw) {
  const s = blank();
  if (!raw || typeof raw !== 'object') return s;
  for (const k of Object.keys(s)) {
    if (typeof s[k] === 'string' && typeof raw[k] === 'string')
      s[k] = raw[k].slice(0, ['teacher', 'student', 'target'].includes(k) ? 200 : 32000);
    if (typeof s[k] === 'boolean') s[k] = raw[k] === true;
  }
  for (const k of ['teacherVia', 'studentVia', 'targetVia'])
    if (!Object.hasOwn(routes, s[k])) s[k] = 'manual';
  if (!Object.hasOwn(domains, s.domain)) s.domain = 'custom';
  if (raw.instructions)
    try {
      const lesson = validateLesson({
        ...s,
        schema: 'distill-pets.lesson.v1',
        examples: raw.examples,
        tests: raw.tests,
      });
      Object.assign(s, lesson);
    } catch {
      s.instructions = '';
      s.approved = false;
    }
  if (!s.instructions || s.demo) s.approved = false;
  return s;
}
export function lessonFrom(s) {
  return validateLesson({ ...s, schema: 'distill-pets.lesson.v1' });
}
export function review(s) {
  const lesson = lessonFrom(s);
  if (!lesson.examples.length || !lesson.tests.length)
    throw Error('Review at least one example and one independent test.');
  if (s.demo) throw Error('Practice content stays in the example. Start a new lesson for transfer.');
  s.approved = true;
}
export function deliver(s) {
  if (!s.approved || s.demo) throw Error('Read the lesson and approve its use first.');
  return lessonFrom(s);
}
export function requestFor(s, role) {
  if (!Object.hasOwn(names, role) || s.demo) throw Error('Start a new live lesson first.');
  const model = s[actor(role)].trim();
  if (!model || !s.goal.trim()) throw Error('Enter your goal and the model for this step.');
  if ((role === 'student' && !s.brief.trim()) || (role === 'coach' && (!s.brief.trim() || !s.attempt.trim())))
    throw Error('Complete the earlier step first.');
  if (role === 'baseline' || role === 'target') {
    deliver(s);
    if (!s.challenge.trim()) throw Error('Add a new challenge first.');
    buildPrompt('target', s);
  }
  const prompt = buildPrompt(role, s);
  return { schema: 'distill-pets.request.v1', role, model, prompt };
}
export function verifyReply(req, data) {
  if (
    data?.schema !== 'distill-pets.reply.v1' ||
    !Object.entries(req).every(([k, v]) => data.request?.[k] === v) ||
    typeof data.text !== 'string' ||
    !data.text.trim()
  )
    throw Error('Reply does not match the request. Return the matching reply.json.');
  return data.text;
}
export function clearTest(s) {
  s.baseline = s.targetAnswer = s.verdict = s.notes = '';
  s.flipped = !!(crypto.getRandomValues(new Uint8Array(1))[0] % 2);
}
export function accept(s, request, text) {
  const role = request.role;
  if (JSON.stringify(requestFor(s, role)) !== JSON.stringify(request))
    throw Error('This request has changed. Preview it again.');
  if (typeof text !== 'string' || !text.trim()) throw Error('A complete written answer is needed.');
  if (role === 'baseline' || role === 'target') {
    if (text.length > 32000) throw Error('Ask for a shorter response (32,000 characters maximum).');
    s[role === 'target' ? 'targetAnswer' : 'baseline'] = text.trim();
    s.verdict = '';
    return;
  }
  if (role === 'coach') {
    const next = parseCoaching(text);
    lessonFrom({ ...s, ...next });
    Object.assign(s, next);
    s.challenge = s.tests[0].prompt;
  } else {
    if (new TextEncoder().encode(text).length > 16000)
      throw Error('Shorten this answer to 16,000 UTF-8 bytes or fewer.');
    if (role === 'teacher') {
      s.brief = text.trim();
      s.attempt = '';
    } else s.attempt = text.trim();
    s.critique = s.instructions = s.challenge = '';
    s.examples = [];
    s.tests = [];
  }
  s.approved = false;
  clearTest(s);
}
export function applyGarden(s, garden) {
  const lesson = deliver(s);
  const copy = structuredClone(garden);
  const tagged = (r, decision) => ({ ...r, source: ('Transfer · ' + s.target).slice(0, 240), decision });
  const rows = [
    ...lesson.examples.map((r) => tagged(r, 'train')),
    ...lesson.tests.map((r) => tagged(r, 'hold')),
  ];
  appendRows(copy, rows);
  for (let i = 0; i < rows.length; i++) copy.rows[garden.rows.length + i].decision = rows[i].decision;
  splitRows(copy);
  if (!copy.goal) copy.goal = s.goal.slice(0, 900);
  return copy;
}
