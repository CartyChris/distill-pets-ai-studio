# Distill Pets AI Studio

Teach AI models with pixel pets. Build and review datasets, compare prompts on local GGUF models, and export training kits for MLX or Safetensors. Available for macOS, the web, and as a single HTML file.

[Download the latest release](https://github.com/CartyChris/distill-pets-ai-studio/releases/latest) · [Follow the orchard lesson](docs/dataset-garden.md) · [Explore the Wilds](docs/images/memory-grove-camp.png)

## Contributors

1. **[CartyChris](https://github.com/CartyChris)** — creator and product lead.
   Developed the concept and directed the design and features.
2. **[Codex](https://github.com/codex)** — implementation assistance.

## Get started

### New in 0.13.0 · Healthier datasets, a lighter studio

- **Dataset health.** Open **Dataset Garden → Review** for a score out of 100. It finds private details such as API keys, answers that stop mid-sentence, broken JSON, leftover placeholders, conflicting answers and test questions that leak into training. Everything is checked on your device, and you still decide.
- **Quicker review.** Look at examples one at a time, filter or search them, use the keyboard (**T** train, **H** hold out, **S** skip) and undo the last choice or a cleared batch.
- **Easier to get around.** Screens are grouped in the sidebar. On a phone, star the four you use most and open the rest with **More**. Your browser's Back button now works, and a reload stays on the same screen.
- **Faster.** With the built-in server, about 80% less is downloaded before the studio appears. The whole Wilds map draws several times faster, with a **Scenery detail** choice under **Open World → World**.

### New in 0.12.0 · Field passport

In **Open World**, talk to each of the seven guides and finish their field exercises. Collect stamps in this browser, then choose **Save lesson deck** to bring the unlocked questions and tips into Dataset Garden for review. Your private chats stay out of the deck.

Try **Paw Patterns** in Play, visit the changing Wilds scenery, or challenge yourself in **Dataset Garden → Flip Lab**. All three work offline in the standalone edition.

### New in 0.11.0 · Create datasets and train in Flip Lab

Open **All views → Dataset Garden → Create a dataset**. Bring a spreadsheet, Q/A cards, chat history, notes or a completed task. Grow variants from an approved answer, practice a student mistake or rank alternatives. Check related prompts before exporting training examples and separate tests.

For a quick offline experiment, open **Flip Lab → Train in browser**. Watch the model tackle two arithmetic questions where one changed number reverses the correct answer. Download the training lab to keep the data and model, run a CPU classifier or fine-tune a compatible GPT-2 checkpoint locally.

![A pair of number puzzles and the local training controls in Flip Lab](docs/images/flip-lab.png)

[Choose a dataset recipe](docs/dataset-recipes.md) · [See the phone layout](docs/images/dataset-builder-phone.png) · [CPU training](bridge/PAIRS.md) · [GPT-2 training](bridge/LATENT.md)

### Transfer Lab

Open **All views → Transfer Lab → Try a coding lesson** to see a worked example offline. For your own lesson, choose a teacher, a practice student and the model you want to improve. Mix [ChatGPT, Codex, OpenAI API, OpenRouter and local models](docs/course-providers.md) across roles.

![Milo and Nova introduce the three model roles in Transfer Lab](docs/images/transfer-lab.png)

1. Preview each turn. The teacher demonstrates a skill, the student tries it and the teacher corrects the attempt.
2. Review the examples and permissions. Give the target a fresh task with and without the lesson in separate conversations. Vote before revealing the labels. Save the report and repeat on other tasks.
3. [Transfer the lesson](docs/transfer-pack.md) as a chip, a private bank, a ZIP or training data. On another Mac, drop the ZIP into Transfer Lab, select your local target and review again. Use the [Codex handoff](bridge/PLAN.md) for a signed-in plan or a separate API key for direct calls.

This passes explicit instructions and examples. It does not copy model weights. Only train with data and models licensed for your use.

### Dataset Garden

Open **All views → Dataset Garden → Try an orchard lesson**. Pick two answers for training and hold one back to test the model. This short exercise works offline and needs no API key.

![The orchard lesson in Dataset Garden with two training examples and a separate test question.](docs/images/dataset-garden.png)

- **Build your own batch.** Paste a source or choose a private memory bank. Preview the exact request before asking a teacher to draft examples. A second model can suggest corrections. You approve each answer.
- **Choose a teacher.** Use OpenAI-compatible or Anthropic-compatible text APIs, Gemini, OpenRouter, NVIDIA NIM, local desktop models, Claude Code or a trusted command-line program. [Teacher setup](bridge/TEACHERS.md)
- **Choose what changes.** Compare prompts directly on a [GGUF file](bridge/GGUF.md), or train adapters and full models from compatible floating-point checkpoints using [MLX](bridge/MLX.md) or [Transformers](bridge/README.md). The Python tools run on your hardware. Model weights are separate downloads.

[See the phone layout](docs/images/dataset-garden-phone.png) · [Step-by-step dataset guide](docs/dataset-garden.md)

### Memory Grove and the Wilds

- Meet **Pip the Reviewer** and six other characters in **Open World → Meet characters**. Try a field exercise offline or choose a pet for a live conversation. The map now has 29 landmarks and eight passport trails.
- Create **Memory banks** for your team. Import files, choose when to share excerpts, and make supervised or preference datasets with a model of your choice. [Follow one example from notebook to model](docs/memory-grove.md)
- Download the [text kit](bridge/README.md) for LoRA, rsLoRA, DoRA, DPO, weight arithmetic, local inference and GGUF conversion. Try the [image kit](diffusion/README.md) for Stable Diffusion, LCM-LoRA, FLUX.1-schnell and SDXL adapter training. Both run in a terminal on your own hardware with compatible models.

[Get the HTML, Mac app and Python kits](https://github.com/CartyChris/distill-pets-ai-studio/releases/latest)

### Editions and companions

- **macOS edition** bundles the application and backend. Assign Ollama, Unsloth Studio, or OpenRouter to either companion. Use a folder in iCloud Drive or another file-sync service to keep your workspace current across Macs. [macOS guide](desktop/README.md)
- **Single-file HTML edition** opens directly from disk with the compiled Rust/WASM core, Playground, Wilds, diagram renderer, and code previews. OpenRouter live inference uses the network. [Single-file guide](standalone/README.md)
- **The red panda** joins the wardrobe with a Moss trail hat, Moonrise pin, and Golden rain cape. Try them in **Customize** or the Wilds **Field kit**.

**Import into v0:** use this repository’s `main` branch and repository root
(`package.json` is at the top level). Read [START_HERE.md](START_HERE.md), then ask
Astra to follow the [full upgrade prompt](handoff/ASTRA_PROMPT.md). The complete
working app is included.

### Find your way around

- Open **All views** or press **Ctrl+K** (**⌘K** on Mac) to find a tool by name or by what you want to do.
- In **Chip lab**, enter one criterion per line and rate each answer in a blind A/B comparison. Export the ratings with your experiment report.
- In **Wilds**, visit four biomes and inspect their landmarks to fill a 12-entry field guide. Discoveries stay in your browser between visits.

Meet **Milo, the teacher**, and **Nova, the student**. Each pet is a customizable
interface for a model you choose through OpenRouter. Give the teacher a task,
review a good answer, and turn its useful approach into a reusable **model chip**.
Equip that chip on a student and try a fresh task to see whether it helps.

While the models work, you can follow their companions through **the Wilds**:
a little open world with nature walks, classrooms, friendly characters, and
places to stop and learn. You can also keep the actual responses, generated
files, sources, and teacher–student messages open beside the adventure.

![Milo the fox teacher in a wizard hat and Nova the bunny student in a flower crown exploring the Wilds together.](docs/images/memory-grove-camp.png)

*Milo and Nova at Curiosity Camp. This is an actual screenshot from the free
Playground, with custom outfits and scenery. [See the phone view](docs/images/wilds-phone.png).*

## How it works

1. **Choose a job.** Try “explain rainbows to a child,” “write from my product FAQ,”
   or “build a tiny interactive garden.” Pick a model for each companion.
2. **Watch the teacher work.** Read the response directly, or follow an outing
   through the Wilds. Optional student questions and practice rounds make the
   teaching exchange visible. Send guidance to steer the next eligible step.
3. **Keep what worked.** Review the answer and click **Distill model chip**.
   Describe what you liked: perhaps the examples, structure, or tone.
4. **Review and equip the chip.** The chip stores reusable instructions and
   approved examples for a base model. It belongs to the model configuration,
   so you can move it between pets.
5. **Test a new task.** Compare the same learner with and without the chip on a
   fresh prompt. Keep, revise, or retire it based on the results.

New to distillation? Open **Distillation Trail** for a guided five-step experiment,
with visible model-call estimates and checks based on work you have completed.
**Try the playground** uses labeled prepared samples without an API key. Real
generation can use your own provider credentials or a connected local desktop model.

![Pip the Reviewer in a field exercise in the Wilds.](docs/images/pip-field-exercise.png)

*Talk to Pip in Open World to practice checking an answer. You can try the exercise offline.*

## Pets, chips, and Superpowers

| Part | What it means |
| --- | --- |
| **Pet** | Your companion and interface. Customize its species, outfit, personality, teaching voice, aura, and trail. |
| **Model** | The AI that answers the request. Choose an OpenRouter text model from the catalog or enter its model ID. Provider capabilities vary. |
| **Model chip** | A reviewed bundle of instructions and examples associated with a base model. Equip it on a pet to use that approach on later tasks. |
| **Superpower** | A custom workflow combining your instructions, reference data, success criteria, and bounded review layers. |
| **The Wilds** | An interactive visualization of tasks and teaching, with actual output available in the results and team-chat panels. |

Chips and reviewed workflow memory change the context sent to a model; **they do
not change hosted model weights**. For a separate compatible training workflow,
export approved live examples as JSONL. OpenRouter has no universal weight-training
API, and Playground samples are excluded from training exports.

You can use the studio as a focused chat workspace, a coding desk with a live
preview, a diagram workbench, or a place to build a small library of repeatable
workflows. The pets make that work visible and fun; you stay in control of what
gets approved and reused.

## New: little adventures together

Open **Open World → Play**, or **Pets → Open the play corner**. Milo and Nova
can gather for a picnic, dance, blow bubbles, share a story, high-five or watch
clouds. They keep their outfits, auras and proportions, and return to their
previous walking route after a break. Live AI work continues in its own panels.

Four nature trails offer twelve stops and four keepsake stamps. A visit counts
when a companion actually arrives; the field journal remembers visits and
completed play sessions on your device. You can download that journal as JSON.
These are scenic memories, separate from the teaching workshop’s real evidence.

The **postcard camera** frames the duo, hides the interface and exports an actual
PNG in landscape, square or portrait format. Pan, zoom, pose the pets, and add a
caption. Model responses and returned resource cards are excluded from the image.
The controls support touch, keyboards and reduced motion.

![Milo and Nova share a book on a picnic blanket at Curiosity Camp.](docs/images/wilds-story-postcard.png)

*An actual in-app postcard. The pets, outfits, book and landscape are drawn by
the app; this scene makes no model calls. See the [Play & postcard guide](docs/wilds-play.md).*

## A teaching workshop

Open **Teaching workshop** to let the student try first, receive feedback about
that actual attempt, then revise. Choose one to three practice tasks and reserve
different validation tasks. Choose **1–3 feedback/revision rounds**, with **3–24
planned calls** visible before launch; an optional teacher reference adds one call per task. Each returned stage
stays readable, and you can follow the session or send guidance in the Wilds.
Optional phrase, JSON and length checks help focus feedback. Early stopping
can skip unchanged revisions or stop after configured checks pass; review is
always your decision. Three curriculum starters and task suggestions help you begin.

Review a revision before approving it. The example basket supports bounded
JSON/JSONL imports, duplicate checks, approved live training exports, and a
separate export of reserved validation prompts. A local **Rust/WebAssembly** worker
checks dataset eligibility, overlap and similar prompts, with a JavaScript fallback.
Download a single training bundle with checksums and provenance, then audit it with
the included Python tools. Draft a chip from up to three
approved examples, review its rules, then send reserved tasks to Chip lab.

Chip lab can turn your reviews into feedback for the next immutable revision.
Those test prompts then become **development data**. Its human-confirmed
preference export is one ZIP containing response pairs and a provenance report,
with the different response-generation contexts explicitly recorded.

Read the [workshop guide](docs/teaching-workshop.md), [verification report](docs/research/upgrade-verification.md), or the
[current source/research review](docs/research/distillation-review-2026-10-24.md).
The [learning-core guide](docs/learning-core.md) describes the compiled WASM engine
and its bounded contract. The [optional Python trainer](training/README.md) can
train a real LoRA adapter on a compatible local/Hugging Face causal model. This
separate compute job does not change an OpenRouter model's hosted weights.

## Run it

Requires Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open the localhost address printed by Vite. Choose **Try the playground** for
labeled samples without a key. For actual inference, open **Settings**, enter
your OpenRouter key, choose model IDs, and select live mode. Dataset Garden
also accepts a separate key for a single request to a selected provider.
Review the destination before sending. Keys entered in the key fields are
excluded from saved workspaces and exports. Keep secrets out of prompts and URLs.

```sh
npm run build
npm start
```

The production server serves the built app and the same API routes on port 3000
by default. Use `PORT` to change it. Run your own HTTPS reverse proxy when serving
outside localhost. Safari's Share → Add to Home Screen installs the iPhone PWA;
supported Android browsers offer their usual install action.

## Explore

| View | What you can do |
| --- | --- |
| Workspace | Complete a task, review its output, and distill an approved example. |
| Memory banks | Share relevant notes, review datasets and pack local training kits. |
| Dataset Garden | Plan a batch, preview teacher requests, review each answer and export separate training and test sets. |
| Conversations | Continue bounded streamed threads with frozen model/chip settings. |
| Distillation Trail | Follow five evidence-based steps from a teaching goal to a fresh comparison. |
| Teaching workshop | Practice, receive teacher feedback, revise, curate examples, and reserve independent validation tasks. |
| Superpowers | Create custom workflows with instructions, reference data, review layers and exports. |
| Forge studio | Edit and render Mermaid diagrams; generate safe interactive UI from a component schema. |
| Wilds / Open World | Send companions on tasks, research, code and nature-walk teaching adventures. |
| Code studio | Inspect generated files, edit, search, restore snapshots and run a sandboxed browser preview. |
| Live room / Research | Watch actual output, public tutor messages, sources and activity as work arrives. |
| Model chips / Chip lab / Compare | Review portable instructions, curate approved examples and judge blind held-out comparisons. |
| Pets / Customize / Settings | Personalize species, outfits, teaching voices, colors, themes, controls and model choices. |

The open world is a seeded 6144×4096 Canvas scene with four biomes, landmarks,
workflow NPCs and scenic enemies. Walks illustrate activity. Completed requests,
returned files and citations create resources; animation timers do not complete
AI tasks. Guidance applies at the next eligible model step. Private provider
reasoning is excluded from visible and saved transcripts.

## Create a useful Superpower

Start with one narrow job: for example, turn support notes into a response using
your own approved product FAQ. Give it a name, instructions and observable success
criteria. Add reference text or import a small text/JSON/CSV file. Run a fresh task
with the chosen model and select a bounded number of critique/revision rounds.
Review each returned layer and its reference context before reusing the result.

Reference retrieval runs locally using a deterministic text-matching method.
Generation and review use the selected model. Reviewed memory is context supplied
to later calls. Markdown, JavaScript and Python exports make the workflow
inspectable and portable. They do not execute arbitrary user-supplied code in Distill Pets AI Studio.

**Model chips and workflow memory do not update hosted model weights.** A chip
stores reusable instructions and approved examples alongside a base-model ID.
Equipping it changes the context of later calls. OpenRouter does not expose a
universal model-training API. Approved live JSONL can be exported for a separate
compatible trainer; playground samples are excluded from training exports.

## Diagrams and generative UI

Mermaid source is parsed and rendered locally with the actual Mermaid library.
Invalid source shows a useful error. Source and rendered exports remain separate.
No remote diagram-rendering service receives your source.

The generative UI workbench is an original, constrained native renderer inspired
by component-catalog approaches. It is not an embedded OpenUI or JSON Render SDK.
Only allowlisted components and explicit actions are accepted; generated HTML and
scripts cannot execute in the parent app. See the dated [GitHub integration
review](docs/research/github-review-2026-10-19.md) for projects considered and the
precise integration decisions.

## Data, costs and recovery

Workspaces are saved in this browser. Export a backup in Settings before changing
devices or clearing browser data. Limits keep threads, examples, experiments and
review rounds bounded. Interrupted runs keep useful partial work and do not
automatically restart after reload. Stop prevents later steps; an already
submitted provider request may still be billed. Live costs depend on model,
tokens, retries, search and selected review rounds.

The PWA caches its public app shell, not API responses or keys. Saved work is
readable offline. Previously unused optional renderer assets and AI generation
need a connection. Mobile layouts include safe areas, 16px inputs, touch targets,
reduced motion and landscape handling.

## Verify

```sh
npm test
```

The portable runtime tests exercise real HTTP boundaries using prepared responses.
Additional regression scripts under `tests/` cover model-chip review, conversations,
world guidance, processing layers, diagram/schema validation, avatars and phone
layouts. Browser tests use Playwright and Chromium; see `docs/testing.md`.
Provider-intercepted tests verify request construction and failure handling, not
paid inference. Real OpenRouter verification requires your own key and credits.

## Source layout

`src/` contains the app and native Canvas world; `backend/index.ts` contains the
fixed OpenRouter routes. `portable/` provides the Node HTTP runtime and Vite build.
`public/` contains PWA assets. `tests/` contains regression scripts.

Download the complete [source release](https://github.com/CartyChris/distill-pets-ai-studio/releases/latest),
or choose Code → Download ZIP for the current branch. The archive includes the
app, portable server, dependency lockfile, PWA assets, tests, documentation, and
the screenshots above. No saved workspace data or credentials are included. Third-party code keeps its respective
license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The pet sprite engine
comes from the supplied Pixel Pets artwork and is identified separately there.
