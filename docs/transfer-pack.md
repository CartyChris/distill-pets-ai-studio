# Transfer a reviewed lesson

Export the lesson after reviewing the instructions, training examples, and held-out references. Import the transfer ZIP or its `lesson.json` in Distill Pets to review it for another target. Each import requires fresh approval.

| File | Purpose |
| --- | --- |
| `lesson.json` | Full lesson, including the brief, attempt, critique, and review material |
| `system.txt` | Instructions to paste into a system prompt or pass to the Text Field Kit |
| `skill.md` | Skill instructions for compatible assistants |
| `Modelfile` | Ollama model instructions with a placeholder for an installed model tag |
| `reviewed.jsonl` | Reviewed training examples, including rejected answers where supplied |
| `heldout.jsonl` | Fresh prompts and reference responses for comparing target outputs |
| `START-HERE.md` | Steps for applying the lesson and checking target behavior |

Use the app-generated ZIP directly or choose the JSON file after unpacking. The importer accepts transfer ZIPs with stored entries and checks their directory, filenames, lengths, and checksums before reading the lesson. Input is limited to 4 MiB for the archive and 2 MiB for lesson JSON. The schema accepts at most 200 training examples and 200 held-out rows with distinct prompts across both files. Target, teacher, student, and domain labels are capped at 256 UTF-8 bytes each. Other text fields are capped at 16,000 UTF-8 bytes each.

A lesson can be applied as instructions in a cloud assistant or in a local Ollama or GGUF session. Before sending the archive or prompts to an external service, review what they contain. To check the transfer, ask the same held-out questions before and after applying the lesson and compare both sets of answers to the references. Keep references and held-out prompts separate from training and few-shot examples.

The archive includes validation commands for optional training with the existing Text Field Kit. See the kit's MLX and Transformers guides for compatible base checkpoints, adapter training, Safetensors output, and supported GGUF conversion. The archive contains lesson data and instructions. A training run, a model artifact, and an evaluation result each require the corresponding local workflow.
