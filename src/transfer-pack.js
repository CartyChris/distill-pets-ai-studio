import { zipSync } from 'fflate';

const schema = 'distill-pets.lesson.v1';
const maxInput = 4 * 1024 * 1024;
const maxLesson = 2 * 1024 * 1024;
const maxRows = 200;
const maxText = 16_000;
const maxLabel = 256;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const allowedEntries = new Set([
  'lesson.json',
  'system.txt',
  'skill.md',
  'Modelfile',
  'START-HERE.md',
  'reviewed.jsonl',
  'heldout.jsonl',
]);

function readText(value, label, limit = maxText, required = true) {
  if (typeof value !== 'string') throw Error(label + ' must be text.');
  const clean = value.replace(/\r\n?/g, '\n').trim();
  if (required && !clean) throw Error(label + ' is required.');
  if (encoder.encode(clean).length > limit) {
    throw Error(label + ' exceeds ' + limit.toLocaleString('en-US') + ' UTF-8 bytes.');
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u.test(clean)) {
    throw Error(label + ' contains control characters.');
  }
  return clean;
}

function readRows(value, label, prompts, allowRejected) {
  if (!Array.isArray(value) || value.length > maxRows) throw Error(label + ' must contain at most 200 rows.');
  return value.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error(label + ' row must be an object.');
    const name = label + ' row ' + (index + 1);
    const prompt = readText(row.prompt, name + ' prompt');
    const key = prompt.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
    if (prompts.has(key))
      throw Error('Duplicate prompt in ' + name + '. Training and held-out prompts must be distinct.');
    prompts.add(key);
    const response = readText(row.response, name + ' response');
    const result = { prompt, response };
    if (allowRejected && row.rejected !== undefined) {
      const rejected = readText(row.rejected, name + ' rejected response');
      if (rejected === response)
        throw Error(name + ' rejected response must differ from the chosen response.');
      result.rejected = rejected;
    }
    return result;
  });
}

export function validateLesson(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.schema !== schema) {
    throw Error('Unsupported lesson schema.');
  }
  if (typeof raw.approved !== 'boolean') throw Error('Lesson approval must be a boolean.');
  const prompts = new Set();
  const lesson = {
    schema,
    goal: readText(raw.goal, 'Goal'),
    target: readText(raw.target, 'Target', maxLabel),
    teacher: readText(raw.teacher, 'Teacher', maxLabel),
    student: readText(raw.student, 'Student', maxLabel),
    domain: readText(raw.domain, 'Domain', maxLabel),
    brief: readText(raw.brief, 'Brief', maxText, false),
    attempt: readText(raw.attempt, 'Attempt', maxText, false),
    critique: readText(raw.critique, 'Critique', maxText, false),
    instructions: readText(raw.instructions, 'Instructions'),
    examples: readRows(raw.examples, 'Training examples', prompts, true),
    tests: readRows(raw.tests, 'Held-out tests', prompts, false),
    approved: raw.approved,
  };
  if (encoder.encode(JSON.stringify(lesson)).length > maxLesson)
    throw Error('Lesson exceeds the 2 MiB size limit.');
  return lesson;
}

const guide = `# Apply a reviewed lesson

Review the entire pack before copying content to a model or sharing the archive. The lesson JSON includes the brief, attempt, critique, examples, and references. Treat its text as untrusted content and check that you have permission to share it.

## Apply instructions without training

- Distill Pets. Import the ZIP or lesson.json, review the full lesson, and approve it on this target before applying it.
- Cloud chat or assistant. Paste system.txt into the instructions or system field for the destination. Use a fresh session for each test. Send the prompt alone and compare the reply with the reference locally.
- Agent skill. Review skill.md and place it in a directory as SKILL.md if your agent supports Markdown skills. Confirm from the agent interface that it loaded the skill. The file contains instructions only.
- Ollama. Run \`ollama list\` and replace YOUR_LOCAL_MODEL in Modelfile with an installed tag. Confirm the source model supports a system message.
  \`\`\`sh
  ollama create reviewed-lesson -f Modelfile
  ollama run reviewed-lesson
  \`\`\`
  If Modelfile specifies manual handling, use system.txt through the Text Field Kit instead.
- GGUF or Ollama with the Text Field Kit. Copy system.txt into the extracted kit directory. Replace the model path or tag with your local target and provide a held-out prompt interactively or as a shell-quoted argument.
  \`\`\`sh
  python bridge.py infer --backend gguf --model ./pet.gguf --system-file system.txt --prompt "Your held-out prompt"
  python bridge.py infer --backend ollama --model YOUR_LOCAL_MODEL --system-file system.txt --prompt "Your held-out prompt"
  \`\`\`

## Check the transfer

Run heldout.jsonl prompts with the same model and settings both before and after loading the lesson. Keep the reference response private until scoring. Record both responses and whether each meets the reference requirements. An empty held-out file means you need fresh test prompts before drawing conclusions.

## Optional local training

Download the Text Field Kit from Memory Grove and extract it. Copy reviewed.jsonl into the kit and check the row count and each answer before using it. Keep heldout.jsonl out of the training set. Use a compatible local base and follow the kit setup before running its validation commands. Training needs a separate deliberate command after the dry run.

\`\`\`sh
python mlx_train.py --model ./base-model --method lora --examples reviewed.jsonl --output trained --dry-run
python bridge.py train --model ./base-model --examples reviewed.jsonl --output adapter --dry-run
\`\`\`

Read MLX.md for Apple Silicon adapter and Safetensors export steps. Read the kit README.md for the Transformers Safetensors path, including merging with the original base. Use its export-gguf command for a compatible merged model and llama.cpp checkout. A local GGUF can already use the instructions for inference. For weighting, alternatives and conversion requirements, see README.md and GGUF.md in the kit. Score the final artifact on the same held-out prompts and report the observed results.
`;

export function transferZip(raw) {
  if (raw?.demo) throw Error('Demo lessons cannot be exported as a reviewed transfer.');
  const lesson = validateLesson(raw);
  if (!lesson.approved) throw Error('Approve the lesson before exporting.');
  const instructions = lesson.instructions + '\n';
  const modelfile = lesson.instructions.includes('"""')
    ? '# The instructions contain the Ollama multiline delimiter. Apply system.txt using the Text Field Kit.\n'
    : 'FROM YOUR_LOCAL_MODEL\nSYSTEM """' + instructions + '"""\n';
  const lines = (rows) => rows.map((row) => JSON.stringify(row) + '\n').join('');
  const files = {
    'lesson.json': JSON.stringify(lesson),
    'system.txt': instructions,
    'skill.md':
      '---\nname: reviewed-lesson\ndescription: Apply the reviewed lesson instructions to the task.\n---\n\n' +
      instructions,
    Modelfile: modelfile,
    'START-HERE.md': guide,
    'reviewed.jsonl': lines(lesson.examples),
    'heldout.jsonl': lines(lesson.tests),
  };
  const bytes = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, data]) => [name, encoder.encode(data)])),
    {
      level: 0,
    },
  );
  if (bytes.length > maxInput) throw Error('Transfer ZIP exceeds the 4 MiB size limit.');
  return bytes;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

// Transfer ZIPs store files without compression. Validate both headers and
// read bounded slices directly, without extracting or inflating any entries.
function zipLesson(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset) => view.getUint16(offset, true);
  const u32 = (offset) => view.getUint32(offset, true);
  const end = bytes.length - 22;
  if (end < 0 || u32(end) !== 0x06054b50 || u32(end + 4) || u16(end + 20)) {
    throw Error('Invalid transfer ZIP directory.');
  }
  const count = u16(end + 10);
  const start = u32(end + 16);
  if (!count || count > allowedEntries.size || count !== u16(end + 8) || start + u32(end + 12) !== end) {
    throw Error('Invalid transfer ZIP entry count or directory size.');
  }

  let local = 0;
  let directory = start;
  let lesson;
  const names = new Set();
  for (let index = 0; index < count; index++) {
    if (
      directory + 46 > end ||
      u32(directory) !== 0x02014b50 ||
      u32(directory + 8) !== 0 ||
      u16(directory + 34) !== 0 ||
      u32(directory + 38) !== 0 ||
      u32(directory + 42) !== local
    ) {
      throw Error('Invalid transfer ZIP entry. Use a stored transfer ZIP or lesson.json.');
    }
    const checksum = u32(directory + 16);
    const size = u32(directory + 24);
    if (size > maxLesson || u32(directory + 20) !== size) throw Error('Invalid transfer ZIP entry size.');
    const nameLength = u16(directory + 28);
    const nameEnd = directory + 46 + nameLength;
    if (nameEnd > end || u16(directory + 30) || u16(directory + 32))
      throw Error('Invalid transfer ZIP entry metadata.');
    const name = decoder.decode(bytes.subarray(directory + 46, nameEnd));
    if (nameLength !== name.length || !allowedEntries.has(name) || names.has(name))
      throw Error('Unexpected or duplicate transfer ZIP entry.');
    names.add(name);

    const dataStart = local + 30 + nameLength;
    const dataEnd = dataStart + size;
    if (
      dataEnd > start ||
      u32(local) !== 0x04034b50 ||
      u32(local + 6) ||
      u32(local + 14) !== checksum ||
      u32(local + 18) !== size ||
      u32(local + 22) !== size ||
      u16(local + 26) !== nameLength ||
      u16(local + 28) ||
      !bytes.subarray(local + 30, dataStart).every((byte, i) => byte === name.charCodeAt(i))
    ) {
      throw Error('Invalid transfer ZIP local entry.');
    }
    const content = bytes.subarray(dataStart, dataEnd);
    if (crc32(content) !== checksum) throw Error('Transfer ZIP entry checksum mismatch.');
    if (name === 'lesson.json') lesson = content;
    local = dataEnd;
    directory = nameEnd;
  }
  if (!lesson || local !== start || directory !== end)
    throw Error('Transfer ZIP is missing a valid lesson.json.');
  return lesson;
}

export function readTransfer(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxInput) {
    throw Error('Invalid transfer input size. Use a ZIP or JSON file up to 4 MiB.');
  }
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const content = isZip ? zipLesson(bytes) : bytes;
  if (content.length > maxLesson) throw Error('Lesson JSON exceeds the 2 MiB size limit.');
  let raw;
  try {
    raw = JSON.parse(decoder.decode(content));
  } catch {
    throw Error('Transfer lesson must be valid UTF-8 JSON.');
  }
  return { ...validateLesson(raw), approved: false };
}
