# Research Tree

Turn a folder of notes into a research tree you can explore like a canvas. Each note is one step of the research:
an idea, a test, a result. Its top block says how far it got and which step it grows from. The plugin draws the
tree, shows each step's references when you hover the line leading to it, and lets you read and edit every step
in place.

## Install

**In Obsidian:** Settings → Community plugins → Browse, search for **Research Tree**, Install, Enable.

**With Claude Code:** the `research-tree` skill in this repo walks you through installing Obsidian and the plugin,
makes an example tree, and writes and grows your step notes for you. In Claude Code:

```
/plugin install research-tree --marketplace yunweilu/research-tree-plugin
```

(older Claude Code: `/plugin marketplace add yunweilu/research-tree-plugin`, then
`/plugin install research-tree@research-tree`). Then ask, e.g. "set up Research Tree in Obsidian for me", "make a
research tree for this plan", "add a step under Strong-drive correction", "mark Floquet numerics as validated".

## Use

- Right-click a folder → **Open as research tree** (or click the branch icon in the left ribbon while a note in
  that folder is open).
- **Move around:** scroll or drag the background. **Zoom:** pinch, Cmd/Ctrl + scroll, or the + / − / fit buttons.
- **Hover a line:** the references of the step it leads to pop up, marked *known in the literature* or *new step*.
- **Click a dot:** its note opens in the side panel. **Edit** changes it there and saves as you type.
- **Right-click a dot:** edit, add a child idea, open in a new tab, or set its status.
- The tree redraws itself whenever a note in the folder changes.

## A step (note)

Any note in the folder with a `status` line in its properties becomes a dot:

```markdown
---
status: chosen                       # idea, running, validated, failed, chosen, pruned (goal for the root)
parent: "[[01 Semiclassical rate]]"  # the step this one grows from
novelty: new                         # known (already in the literature) or new
---
# Strong-drive correction

**References**
- Builds on: [Koch et al. 2007](https://doi.org/10.1103/PhysRevA.76.042319)

![[leakage_vs_drive.png]]

**Formula:** $\Gamma = \Gamma_0 (\Omega/\Delta)^2$
**Code:** [fit.py](https://github.com/you/repo/blob/main/fit.py)
```

The **References** list is what pops up on the line into the dot. Everything else is an ordinary note: figures,
formulas and links render as usual.

## Colours

| Dot | Status |
| --- | --- |
| dark green | chosen: part of the accepted story (the trunk), and the goal |
| light green | validated: passed its checks, waiting for a decision |
| purple | running |
| white with × | failed: the note says why |
| faded grey | pruned |
| white | idea, not run yet |

## Install by hand

Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/research-tree/`, then enable
**Research Tree** under Settings → Community plugins.

## License

MIT
