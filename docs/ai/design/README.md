# Dataset design

Dataset Garden owns the review state. An import is atomic and rows start pending. Prompts are limited to 1,500 characters and answers to 4,000. Optional preference rows carry a separate rejected answer. Related variants share a group, and the splitter rejects a group assigned to two partitions.

Flip Lab is isolated from the editable Garden. Its seeded generator assigns paired originals and edits together. Both sides of a pair must be correct for a point. Only a training split can update parameters.
