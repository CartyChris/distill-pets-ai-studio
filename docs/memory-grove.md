# A field trip from a notebook to a local model

Start in **Memory banks**. Choose **Try a nature notebook** or give a new bank a name. A bank is a collection of references and examples. A chip carries the instructions and examples that describe how a pet should work. You can take either with you.

## 1. Build the notebook

- **Library** accepts Markdown, plain text, CSV, JSON and JSONL. Attach several files at once or type a note. Use **Save as Q&A** for a question and its preferred answer. Text notes supply reference material. They only become training pairs when you supply or review an answer.
- For CSV, try columns named `prompt,response,rejected,source`. The last two are optional. JSON supports ordinary instruction/input/output rows, chat messages ending in an assistant answer, and chosen/rejected preferences. For example

```json
{"prompt":"What is a watershed?","response":"An area of land that drains to a common outlet.","rejected":"A building where water is stored.","source":"My field guide"}
```

- Find a question to preview relevant excerpts in the selected bank. **Share with pets** allows automatic keyword-based retrieval for pet tasks, conversations, teaching and outings. All enabled banks participate. Up to five matching excerpts are joined to a request, with an estimated budget of 700 tokens. Bank names and sources can travel with the text. The app does not send an entire bank for ordinary retrieval.
- Excerpts can reach online providers, including during a web outing. Keep secrets out of shared banks. Previously sent prompts remain with the provider under its terms. Turn sharing off to stop future retrieval. NPC chats and blind comparison calls skip automatic memory. Keep held-out evaluation tasks out of reference material and training files.
- New banks and imported workspace backups start with sharing off. Workspace saves and synced desktop folders include banks. Protect those files as you would the original data.
- The library fits 12 banks, 300 records or 75,000 serialized characters per bank, and 2 MB per input file. Oversized, invalid and duplicate records are reported. Split large datasets into smaller files. Browser storage has its own quota. Export your work before clearing storage or switching devices.

## 2. Make a dataset

Open **Make data**, describe a skill and choose a writer. Use the selected bank even with automatic sharing off, or choose **Research the web first**. Check the preview and confirm each request individually. A web search and the subsequent draft have separate confirmations. For a staged batch, use [Dataset Garden](dataset-garden.md) to import saved pairs or append bank excerpts.

The bank route uses up to ten matching excerpts or the first records when nothing matches, capped at 10,000 characters. The web route sends the goal to an OpenRouter researcher, then hands the research to your selected writer. A local writer works in the Mac app. Search requires internet, a key and a compatible provider. A result without provider citation links is rejected. Links are leads to check, and do not prove that each claim is supported.

Choose supervised answers or preference pairs. Read each draft and follow the sources before keeping it. Rejected alternatives are intentionally inferior answers. They are separated from the reference text. Switching banks or reloading drops unsaved drafts.

Use **Send to workshop** to review saved examples, run the learning core and create a chip. Workshop imports arrive unapproved. You can also import approved live workshop rows or voted comparison pairs back into a bank. Exported bank examples include user-supplied pairs without a workshop review requirement. For the stricter reviewed training bundle and validation split, use the [Teaching workshop](teaching-workshop.md).

## 3. Take it outside the studio

Open **Local kits** and choose a recipe. The ZIP is built locally. Each includes readable Python, a README, tests, a recipe list, and your selected bank in portable formats. The public release kits instead contain a single lighthouse example for testing.

| File | Use |
| --- | --- |
| memory.json | Reattach in another workspace or pass to the local text bridge. Includes sources and rejected alternatives. |
| notebook.md | Read the bank as a notebook. Treat imported Markdown as untrusted text. |
| chat.jsonl | Use conversation roles and preferred answers with another chat trainer. |
| examples.jsonl | Use plain prompt/response rows with optional rejected answers. Multi-turn prompts are flattened here. |
| preferences.jsonl | Text kit only. Rows with a rejected answer for direct preference optimization. |
| chip.txt and chip.json | Text kit only, if selected. Reuse reviewed live instructions as a system prompt and inspect the examples separately. |

For Python 3.12, extract a kit and open a terminal inside it. Use `python3` on macOS/Linux or `py -3` on Windows if needed.

```sh
python bridge.py inspect
python bridge.py train --model ./base-model --output adapter --dry-run
```

For an installed Ollama model, replace MODEL with its local name. Add `--system-file chip.txt` if you included a chip. A GGUF runtime can use `--backend gguf --model ./pet.gguf` after installing llama-cpp-python.

```sh
python bridge.py infer --backend ollama --model MODEL --memory memory.json --prompt "What is a watershed?"
```

**LoRA the Explora** and **DoRA the Sculptor** train adapters on compatible, unquantized causal models. **Pip’s picks** uses preference pairs. **The weight weaver** interpolates compatible floating-point checkpoints or adds a task vector. **Pack the saddle** merges an adapter into its exact base and invokes llama.cpp conversion for supported architectures. GGUF files serve inference here. Training starts with original trainable weights. See the [text kit](../bridge/README.md) for reproducibility, dependencies and device limits.

For pictures, start with the [image kit](../diffusion/README.md). **Lightning lantern** uses SDXL with a pretrained LCM-LoRA for fewer sampling steps. **Firefly express** runs FLUX.1-schnell. **Pocket painter** pairs your own local images with captions and can launch the SDXL LoRA trainer. A text adapter cannot be used as an image adapter.

```sh
python diffusion.py generate --profile sdxl-lcm --prompt "A lighthouse and a tiny red panda" --dry-run
```

A dry run checks the plan. Read each kit's README before installing dependencies or starting a full job. Model access, licenses, architecture, available RAM and GPU support determine which jobs you can run. Keep the original weights. Evaluate outputs on unseen tasks before deploying a changed model. No browser button rewrites hosted weights.
