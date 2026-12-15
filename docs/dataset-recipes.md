# Choose a dataset recipe

Open **All views → Dataset Garden → Create a dataset**. Work in batches of up to 60 editable examples or use Flip Lab for 20 to 1,000 generated puzzle pairs.

| What you have | Where to start | What to check |
| --- | --- | --- |
| Nothing yet | **Flip Lab → Train in browser** | Watch one number change. Test whether the model answers both versions correctly. |
| Notes or an article | **Notes or a document** | Append Markdown or plain text. Review the exact prompt before sharing it with a teacher. Verify every answer against the source. |
| A spreadsheet | **Turn a table into questions** | Paste CSV or TSV with column names. Use patterns such as `Where is {city}?` and `{country}`. Each row creates a pair offline. |
| A conversation or old dataset | **Choose a dataset** or paste the text | Use JSON/JSONL, chat messages, ShareGPT, Alpaca, CSV, TSV or Q/A cards. Check that the final assistant answer is the response you want. |
| A completed task or approved chip | **Reuse a completed task or chip** | Check the original context and rights. Playground tasks are excluded. |
| A private memory bank | **Seeds → Review its pairs** or **Append notes** | Inspect the excerpts before sending them to a teacher. |
| One strong answer | **Review → Train → Grow variants** | Confirm the changed facts and answers. Related variants stay with their parent on export. |
| A student's development mistake | **A student mistake** | Paste the unsuccessful attempt and a verified correction. Ask for fresh practice, keeping final test questions private. |
| A preference | **A design brief** or import a prompt with chosen and rejected answers | Verify that you actually prefer the selected answer for this prompt. Prefer genuine human rankings over generated negatives. |

Use **Teacher → Use ChatGPT or paste** to work without a provider key. Copy the request to a chat you control and paste the returned JSON. The model sees only what you send it. The app cannot verify the chat model's identity. Other routes include direct API calls, local Mac models and the terminal kit. Review data licenses and provider restrictions before using outputs for training.

## Review and export

**Review → Suggest a split** looks for similar wording and shared example families. It preserves decisions already made and targets 20% held out when possible. It groups prompts with five or more words at a word-bigram Jaccard similarity of at least 0.75. These settings are heuristics. Check manually for paraphrases, close relatives and answers that reveal the test. A split warning calls for inspection. A shared explicit family cannot cross the split.

After review, **Export → Download dataset only** saves chat JSONL, Alpaca, reviewed rows, preference rows, a private manifest and separate test examples. The training files overlap. Use one representation per training job. **Download reviewed kit** includes the Python tools. See the [training guide](dataset-garden.md).

## What the video inspired

[Sophontic AI's demonstration](https://youtu.be/DiklpJYqHH8) compares answers on counterfactual pairs. The [public research repository](https://github.com/SophonticAI/Geometric-Reasoner-124M) describes its 124M-parameter model and a task-specific evaluation. Paper 11, section 2, explicitly withholds the exact geometric gradient, quantities and schedule. Paper 14, section 6.7, describes progressive training, an answer head and hidden-state feedback. Distill Pets implements its own small experiments with newly generated puzzles. It includes no frozen evaluation records, proprietary training rule or author checkpoints.

- **Browser** fits a 37-parameter neural classifier to the four numbers in each question. Larger changes are introduced first. The ZIP includes a Node prediction script when downloaded after training.
- **Python CPU** uses a separate classifier with hand-designed numeric differences and a ranking loss. See [PAIRS.md](../bridge/PAIRS.md).
- **Optional GPT-2** feeds back four hidden vectors, removes written hints over three stages and trains the language model and an answer head jointly. Use the saved readout with the runner. See [LATENT.md](../bridge/LATENT.md).

The browser model correctly answered both sides of 391 of 400 held-out pairs after fitting, compared with 1 of 400 at initialization. To reproduce the check, use mixed puzzles, 200 pairs per run and seeds 1 through 10. Each run uses 160 training and 40 test pairs. Per-run totals after fitting were 38, 36, 40, 38, 40, 40, 40, 40, 39 and 40. Both puzzle families use the same numeric relation. A direct arithmetic rule would solve them exactly. The experiment shows a small network learning that relation. It does not measure a language model's general intelligence or isolate the effect of the curriculum.

## Research behind the choices

- [Self-Instruct](https://aclanthology.org/2023.acl-long.754/) describes generating examples from seeds and filtering candidates.
- [Active synthetic data experiments](https://arxiv.org/html/2512.00884v2) inform the development-mistake recipe. The app uses manual selection, whereas the paper evaluates repeated training on math and logic.
- [s1](https://arxiv.org/html/2501.19393v2) motivated varying difficulty alongside quality and coverage. Its benchmark results do not set a universal sample size.
- [Dataset deduplication](https://aclanthology.org/2022.acl-long.577/) and [group-aware splitting](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupShuffleSplit.html) inform the leakage checks.
- [NeMo Data Designer](https://github.com/NVIDIA-NeMo/DataDesigner), [LLaMA Factory formats](https://github.com/hiyouga/LLaMA-Factory/blob/main/data/README.md) and [TRL dataset formats](https://github.com/huggingface/trl/blob/main/docs/source/dataset_formats.md) inform the review stages and portable formats.
