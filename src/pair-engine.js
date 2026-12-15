const families = ['race', 'balance'];
const maxOperand = 99;
const templates = {
  race: ([a, b, c, d]) =>
    `Red starts at ${a} and gains ${b}. Blue starts at ${c} and gains ${d}. Is Red ahead?`,
  balance: ([a, b, c, d]) => `Start at ${a}. Add ${b}. Subtract ${c}. Is the result above ${d}?`,
};

function randomSource(seed) {
  const modulus = 2147483647;
  let state = ((seed - 1) % (modulus - 1)) + 1;
  return () => {
    state = (state * 48271) % modulus;
    return state / modulus;
  };
}

function shuffle(values, random) {
  for (let index = values.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [values[index], values[other]] = [values[other], values[index]];
  }
  return values;
}

export function makePairs({ seed, count, family }) {
  if (!Number.isSafeInteger(seed) || seed < 1) throw new RangeError('Seed must be a positive safe integer.');
  if (!Number.isInteger(count) || count < 20 || count > 1000)
    throw new RangeError('Count must be an integer from 20 to 1000.');
  if (family !== 'mixed' && !families.includes(family))
    throw new RangeError('Family must be race, balance, or mixed.');

  const random = randomSource(seed);
  const integer = (limit) => Math.floor(random() * limit);
  const seen = new Set();
  const pairs = [];
  while (pairs.length < count) {
    const kind = family === 'mixed' ? families[pairs.length % families.length] : family;
    const changing = integer(4);
    const signs = [1, 1, -1, -1];
    const operands = Array.from({ length: 4 }, () => integer(maxOperand + 1));
    operands[changing] = 0;
    const fixedDifference = operands.reduce((sum, value, index) => sum + signs[index] * value, 0);
    const positiveSlope = signs[changing] > 0;
    const threshold = positiveSlope ? 1 - fixedDifference : fixedDifference;
    if (threshold < 1 || threshold > maxOperand) continue;

    const low = [...operands];
    const high = [...operands];
    low[changing] = integer(threshold);
    high[changing] = threshold + integer(maxOperand - threshold + 1);
    const keys = [low, high].flatMap((numbers) =>
      numbers.map((_, index) =>
        [kind, index, ...numbers.filter((_, position) => position !== index)].join(':'),
      ),
    );
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));

    const examples = [
      { prompt: templates[kind](low), label: positiveSlope ? 'no' : 'yes' },
      { prompt: templates[kind](high), label: positiveSlope ? 'yes' : 'no' },
    ];
    const [a, b] = shuffle(examples, random);
    pairs.push({ id: `${kind}-${pairs.length + 1}`, family: kind, a, b });
  }
  shuffle(pairs, random);
  const boundary = Math.floor(pairs.length * 0.8);
  return { train: pairs.slice(0, boundary), heldout: pairs.slice(boundary) };
}

const promptPatterns = [
  /^Red starts at (\d{1,2}) and gains (\d{1,2})\. Blue starts at (\d{1,2}) and gains (\d{1,2})\. Is Red ahead\?$/,
  /^Start at (\d{1,2})\. Add (\d{1,2})\. Subtract (\d{1,2})\. Is the result above (\d{1,2})\?$/,
];

function inputFor(prompt) {
  const match = promptPatterns[0].exec(prompt) ?? promptPatterns[1].exec(prompt);
  if (!match) throw new TypeError('Expected a race or balance prompt.');
  return match.slice(1).map((value) => (Number(value) / maxOperand) * 2 - 1);
}

function dot(weights, input) {
  let sum = weights[input.length];
  for (let index = 0; index < input.length; index++) sum += weights[index] * input[index];
  return sum;
}

function forward(model, input) {
  const hidden = model.hidden.map((weights) => Math.tanh(dot(weights, input)));
  return { hidden, score: dot(model.output, hidden) };
}

export function predict(model, prompt) {
  return forward(model, inputFor(prompt)).score >= 0 ? 'yes' : 'no';
}

function examplesFor(split) {
  if (!Array.isArray(split) || !split.length)
    throw new RangeError('Each split must contain at least one pair.');
  return split.map(({ a, b }) =>
    [a, b].map(({ prompt, label }) => {
      if (label !== 'yes' && label !== 'no') throw new TypeError('Pair labels must be yes or no.');
      return { input: inputFor(prompt), target: Number(label === 'yes') };
    }),
  );
}

function metrics(model, pairs) {
  let hits = 0;
  let strict = 0;
  let flips = 0;
  for (const [a, b] of pairs) {
    const first = Number(forward(model, a.input).score >= 0);
    const second = Number(forward(model, b.input).score >= 0);
    hits += Number(first === a.target) + Number(second === b.target);
    strict += Number(first === a.target && second === b.target);
    flips += Number(first !== second);
  }
  return { accuracy: hits / (2 * pairs.length), strict: strict / pairs.length, flip: flips / pairs.length };
}

function update(weights, input, gradient) {
  for (let index = 0; index < input.length; index++) weights[index] -= gradient * input[index];
  weights[input.length] -= gradient;
}

export function trainPairs({ train, heldout }) {
  const training = examplesFor(train);
  const evaluation = examplesFor(heldout);
  const random = randomSource(4831);
  const weights = (length) => Array.from({ length }, () => (random() - 0.5) * 0.6);
  const model = { hidden: Array.from({ length: 6 }, () => weights(5)), output: weights(7) };
  const before = metrics(model, evaluation);
  const history = [metrics(model, training).accuracy];
  // Teach larger perturbations first. The schedule and dataset ordering use
  // training examples alone and never use the classifier's target calculation.
  const perturbation = ([a, b]) =>
    Math.max(...a.input.map((value, index) => Math.abs(value - b.input[index])));
  const ordered = training.slice().sort((a, b) => perturbation(b) - perturbation(a));

  for (let epoch = 0; epoch < 160; epoch++) {
    const fraction = Math.min(1, 0.5 + epoch / 60);
    const batch = shuffle(ordered.slice(0, Math.ceil(ordered.length * fraction)), random);
    const rate = epoch < 100 ? 0.035 : 0.012;
    for (const pair of batch) {
      for (const { input, target } of shuffle(pair.slice(), random)) {
        const { hidden, score } = forward(model, input);
        const gradient = rate * (1 / (1 + Math.exp(-score)) - target);
        for (let index = 0; index < hidden.length; index++) {
          update(model.hidden[index], input, gradient * model.output[index] * (1 - hidden[index] ** 2));
        }
        update(model.output, hidden, gradient);
      }
    }
    if ((epoch + 1) % 10 === 0) history.push(metrics(model, training).accuracy);
  }
  return { before, after: metrics(model, evaluation), model, history };
}
