# Reproducing checks

With Node 22+, npm dependencies, Playwright Chromium and Python 3.10+ available, run these from the repository root.

```sh
node tests/dataset-sources.mjs
node tests/dataset-curation.mjs
node tests/garden-tools.mjs
node tests/pair-engine.mjs
npm run build:standalone
node tests/nursery-browser.mjs
python3 bridge/test_pair_lab.py
python3 bridge/test_latent_lesson.py
```

The optional checkpoint test needs the training dependencies documented in bridge/LATENT.md. It uses random initialization to check gradient flow and equality after save and reload. Judge generalization separately with a fresh task family.
