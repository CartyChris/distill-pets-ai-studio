# Implementation map

The source parser, review audit and export mappings live in src/dataset-sources.js, src/dataset-curation.js and src/garden-tools.js. The Garden and workshop views share the same review actions. The app never evaluates pasted examples as code.

The browser experiment lives in src/pair-engine.js. The Python classifier and the separate GPT-2 trainer have different features and saved files. See [PAIRS.md](../../../bridge/PAIRS.md) and [LATENT.md](../../../bridge/LATENT.md). The kit includes the exact source used for local runs.
