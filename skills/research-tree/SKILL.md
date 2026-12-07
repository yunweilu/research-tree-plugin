---
name: research-tree
description: Set up and use Research Tree, an Obsidian plugin that draws a folder of notes as a research tree (goal, ideas, tests, results; hover a line for references, click a dot to read or edit the note). Use when the user wants to install Obsidian or the Research Tree plugin, make or open a research tree, add a step / idea / result to one, change a step's status, or turn a research plan into tree notes.
---

# Research Tree (Obsidian plugin)

`<skill-dir>` below = this skill's own folder (the "Base directory for this skill" shown when it loads; quote it if it
contains spaces). Helper: `python3 <skill-dir>/scripts/research_tree.py vaults | check | install | sample` (standard
library only; `--help` for details).

## Set up (Obsidian + plugin + a first tree)
Go step by step and check each one; the user clicks in Obsidian, you do the files.
1. **Obsidian installed?** macOS: `/Applications/Obsidian.app`. If missing, offer `brew install --cask obsidian` (ask
   first) or the download page https://obsidian.md/download (Windows: `winget install Obsidian.Obsidian`; Linux:
   AppImage, Flatpak `md.obsidian.Obsidian` or Snap).
2. **A vault?** `research_tree.py vaults` lists the vaults and which is open. None: the user opens Obsidian and picks
   "Create new vault" (or "Open folder as vault"). Ask which vault to use when there are several.
3. **Community plugins on?** Only the user can do this: Settings → Community plugins → "Turn on community plugins"
   (leaves Restricted mode). Ask them to do it and say when done.
4. **Install Research Tree.** Preferred, from the official directory, with Obsidian open:
   macOS `open "obsidian://show-plugin?id=research-tree"` (Windows `start "" "obsidian://show-plugin?id=research-tree"`,
   Linux `xdg-open …`), then the user clicks **Install** and **Enable**.
   Fallback when that page doesn't show it (old cached list, no network in the app):
   `research_tree.py install --vault VAULT` downloads the latest GitHub release into
   `VAULT/.obsidian/plugins/research-tree/` and marks it enabled. Best with Obsidian quit; if it was running, the user
   switches Research Tree on under Settings → Community plugins (or restarts Obsidian).
5. **Check:** `research_tree.py check --vault VAULT` (installed version, enabled, latest release).
6. **First tree:** `research_tree.py sample --vault VAULT` writes an 8-note example (every status) to
   `VAULT/Research tree example/`, or build the user's own (next section). Open it: right-click the folder →
   **Open as research tree** (or open a note in it and click the branch icon in the left ribbon).
7. Tell the user what they see: scroll/drag to move, pinch or Cmd/Ctrl+scroll to zoom, hover a line for the
   references of the step it leads to, click a dot to read or edit the note, right-click a dot to add a child idea or
   set its status.

Updates: Settings → Community plugins → "Check for updates" (installed from the directory), or run `install` again.

## Write and grow a tree
A tree is **one folder** of notes. Only notes directly in it count (not subfolders), and it can't be the vault's top
folder. Every note with a `status` in its properties is a dot; the rest are ignored.

```markdown
---
status: idea                          # goal (the root) | idea | running | validated | failed | chosen | pruned
parent: "[[01 Semiclassical rate]]"   # the step this grows from: note name, quoted wiki-link; omit for the goal
novelty: new                          # known (already in the literature) | new
---
# Strong-drive correction              ← first # heading = the dot's label

**References**                         ← the list right under this line pops up on the line into the dot
- Builds on: [Koch et al. 2007](https://doi.org/10.1103/PhysRevA.76.042319)

**Plan**
- Idea / Math / Numerics / Pass if: …

(results, figures ![[plot.png]], formulas $…$, code links: an ordinary note)
```

Statuses and colours: **goal** (root, large dot); **chosen** = part of the accepted story, dark green, thick trunk
line; **validated** = passed its checks, awaiting a decision, light green; **running** = purple; **failed** = white
with ×, say why in the note; **pruned** = faded grey; **idea** = white, not run yet.

Rules:
- File names must be unique in the folder; `parent` uses the file name without `.md`. Number them (`00 Goal`,
  `01 …`) so the folder sorts like the tree.
- Exactly one `goal`. A note whose parent is missing becomes another root: check spelling.
- `**References**` must be followed directly by `- ` bullets (no blank line), or the popup says "No references yet".
  Use real citations with DOI/arXiv links; never invent one: leave `- ` empty and tell the user.
- To add a step: new note with `status: idea`, `parent`, `novelty`, an H1, References, Plan. To record an outcome:
  change `status` and add the result (and for `failed`, why). When a branch becomes the story, mark its steps
  `chosen` from the goal down.
- Editing the notes on disk while Obsidian is open is fine: the tree redraws itself when a note changes.
- Turning a plan into a tree: one note per step, the goal first, ask the user which steps are already done/known
  rather than guessing statuses.
