type PlaygroundInput = {
  messages?: ReadonlyArray<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  kind?: string;
  learned?: boolean;
};

export function sample(input: PlaygroundInput) {
  const prompt =
    input.messages?.filter(m => m.role === 'user').at(-1)?.content || '';
  if (input.kind === 'learn-reference')
    return 'Playground teacher demonstration\n\nA rainbow forms when sunlight bends as it enters a raindrop, reflects inside it, and bends again as it leaves. Different colors bend by different amounts. With the sun behind you and rain ahead, many drops send those colors toward your eyes. A prism is a useful comparison, but a raindrop also reflects the light.\n\nTeaching technique: begin with the main idea, explain the mechanism, then state where the analogy stops. This is a prepared sample rather than a fresh answer to your task.';
  if (input.kind === 'learn-attempt')
    return 'Playground student first attempt\n\nA rainbow appears when sunlight meets rain. A raindrop acts a little like a tiny prism and spreads white light into colors.\n\nThis sample is intentionally brief so you can inspect the teaching loop. It leaves out the reflection inside the drop and the viewing direction. Real student responses depend on your selected model and task.';
  if (input.kind === 'learn-feedback')
    return 'Playground teacher feedback\n\nWhat worked: the first attempt starts simply and uses a concrete comparison.\nWhat needs attention: it omits reflection inside the drop and where the observer stands. A prism alone is not the full mechanism.\nTry this revision: explain bending, internal reflection, and bending again; mention the sun behind the observer; end with a small understanding check.\n\nFor your own task, judge the actual response against your rubric. This prepared feedback illustrates the process; it is not a live quality assessment.';
  if (input.kind === 'learn-revision')
    return 'Playground student revision\n\nSunlight looks white, but contains many colors. It bends when it enters a raindrop, reflects inside, and bends again as it leaves. Each color bends a little differently. With the sun behind you and rain in front, many drops can send a colorful arc toward your eyes.\n\nA raindrop is a little like a prism, with an extra reflection inside. Why do you think the sun needs to be behind you?\n\nThis is a prepared revision sample. Review its facts and your task requirements before approving it.';
  if (input.kind === 'forge-diagram')
    return 'flowchart LR\n  A["Choose a skill"] --> B["Teacher example"]\n  B --> C["Review chip"]\n  C --> D["Learner test"]';
  if (input.kind === 'forge-ui')
    return JSON.stringify({
      version: 1,
      title: 'Sample learning dashboard',
      description: 'Prepared playground sample',
      blocks: [
        { type: 'metric', label: 'Example goal', value: '1 tiny skill' },
        {
          type: 'notice',
          title: 'Practice mode',
          body: 'Illustrative sample. Review real model output before using it.',
          tone: 'info',
        },
      ],
    });
  if (input.kind === 'teach')
    return 'Start with a clear, friendly answer. Use everyday language and one concrete analogy. Break complex ideas into small steps. State uncertainties honestly. Finish with a useful next step or a gentle invitation to explore. Match the requested audience and format. Never invent facts or claim actions you did not perform.';
  if (input.kind === 'compare')
    return input.learned
      ? `Here is a friendly way to approach “${prompt.slice(0, 160)}”:\n\n1. Start with the big idea in one sentence.\n2. Make it concrete with an everyday analogy.\n3. Walk through the key steps without jargon.\n4. Check what is uncertain and invite a follow-up.\n\nThis is a sample of Nova applying a lesson. Run this with OpenRouter for an actual model response.`
      : `Task received: ${prompt.slice(0, 180)}\n\nI would answer directly, explain the main points, and include helpful details.\n\nThis is Nova’s sample baseline. Connect OpenRouter to compare real responses.`;
  if (/rainbow/i.test(prompt))
    return 'A rainbow is sunlight wearing all its colors!\n\nSunlight looks white, but it is made of many colors. When it enters a raindrop, it bends, bounces inside, and bends again as it leaves. Each color bends a little differently, spreading into a colorful arc.\n\nThink of a raindrop as a tiny glass prism. With the sun behind you and rain ahead, millions of drops can make a rainbow.\n\nWant to try making a tiny rainbow with a glass of water?';
  return `Let’s make this manageable.\n\nYour task: ${prompt.slice(0, 220)}\n\n• Define the outcome and who it is for.\n• Break the work into a few clear steps.\n• Use a concrete example to make the idea understandable.\n• Check facts and assumptions before sharing the result.\n\nThis is a prepared playground response. Connect OpenRouter for a real answer to your task.`;
}
