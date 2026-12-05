'use strict';
// Research Tree: a folder of notes, each with `status` and `parent` in its top block, drawn as a tree you can
// pan and zoom like a canvas. Hover a line: the child note's References pop up. Click a dot: read its note on the
// right; Edit to change it there. Right-click a dot: edit, add a child idea, set its status.
const { Plugin, ItemView, MarkdownRenderer, Component, TFolder, TFile, Notice, Menu, debounce } = require('obsidian');

const VIEW_TYPE = 'research-tree-view';
const NS = 'http://www.w3.org/2000/svg';
const R = 22, DX = 230, DY = 120, LABEL_W = 190;
const NAME = { goal: 'goal', chosen: 'chosen by you', validated: 'validated', running: 'running', failed: 'failed', idea: 'idea, not run yet', pruned: 'pruned' };
const STATUSES = ['idea', 'running', 'validated', 'failed', 'chosen', 'pruned'];

function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function linkName(v) {
  if (!v) return '';
  if (Array.isArray(v)) v = v[0];
  return String(v).replace(/^\[\[|\]\]$/g, '').split('|')[0].trim();
}
async function renderMd(app, md, el, path, comp) {
  if (MarkdownRenderer.render) return MarkdownRenderer.render(app, md, el, path, comp);
  return MarkdownRenderer.renderMarkdown(md, el, path, comp);
}

class ResearchTreeView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.folderPath = '';
    this.selected = null;
    this.editing = false;
    this.cam = null;
    this.redraw = debounce(() => this.refresh(), 250, true);
  }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return this.folderPath ? 'Tree: ' + this.folderPath.split('/').pop() : 'Research tree'; }
  getIcon() { return 'git-fork'; }
  getState() { return { folder: this.folderPath }; }
  async setState(state, result) {
    if (state && typeof state.folder === 'string' && state.folder !== this.folderPath) {
      this.folderPath = state.folder; this.cam = null; this.fitted = false; this.selected = null; this.editing = false;
    }
    await this.refresh();
    if (this.leaf.updateHeader) this.leaf.updateHeader();
    return super.setState(state, result);
  }
  async onOpen() {
    const touch = (f, old) => { if (this.inFolder(f) || (old && this.folderPath && old.startsWith(this.folderPath + '/'))) this.redraw(); };
    this.registerEvent(this.app.metadataCache.on('changed', (f) => touch(f)));
    this.registerEvent(this.app.vault.on('create', (f) => touch(f)));
    this.registerEvent(this.app.vault.on('delete', (f) => touch(f)));
    this.registerEvent(this.app.vault.on('rename', (f, old) => touch(f, old)));
    this.build();
    await this.refresh();
  }
  async onClose() {
    if (this.saveEdit) await this.saveEdit();
    if (this.noteComp) this.noteComp.unload();
    if (this.tipComp) this.tipComp.unload();
    if (this.tip) this.tip.remove();
    if (this.ro) this.ro.disconnect();
  }
  inFolder(f) { return !!(f && f.path && this.folderPath && f.path.startsWith(this.folderPath + '/')); }

  // ---------- the frame: tree pane (pan and zoom) + side pane ----------
  build() {
    const root = this.contentEl;
    root.empty();
    root.addClass('rt-root');
    const wrap = root.createDiv('rt-wrap');
    this.treeEl = wrap.createDiv('rt-tree');
    this.side = wrap.createDiv('rt-side');
    this.svg = svgEl('svg', { class: 'rt-svg' });
    this.treeEl.appendChild(this.svg);
    this.world = svgEl('g', { class: 'rt-world' }, this.svg);
    this.head = this.treeEl.createDiv('rt-head');
    this.emptyEl = this.treeEl.createDiv('rt-empty');
    const ctl = this.treeEl.createDiv('rt-zoom');
    for (const [t, label, f] of [['+', 'Zoom in', () => this.zoomBy(1.25)], ['−', 'Zoom out', () => this.zoomBy(0.8)], ['⤢', 'Fit to view', () => this.fit()]]) {
      const b = ctl.createEl('button', { text: t });
      b.setAttribute('aria-label', label); b.setAttribute('title', label);
      b.addEventListener('click', f);
    }
    // Scroll pans; pinch or Cmd/Ctrl + scroll zooms at the cursor; drag the background to move.
    this.svg.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      if (!this.cam) return;
      if (ev.ctrlKey || ev.metaKey) {
        const r = this.svg.getBoundingClientRect();
        this.zoomAt(Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
      } else { this.cam.tx -= ev.deltaX; this.cam.ty -= ev.deltaY; this.applyCam(); }
    }, { passive: false });
    this.svg.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !this.cam || (ev.target.closest && ev.target.closest('.rt-dot'))) return;
      this.drag = { x: ev.clientX, y: ev.clientY, tx: this.cam.tx, ty: this.cam.ty };
      if (this.svg.setPointerCapture) this.svg.setPointerCapture(ev.pointerId);
      this.svg.classList.add('rt-grabbing');
    });
    this.svg.addEventListener('pointermove', (ev) => {
      if (!this.drag) return;
      this.cam.tx = this.drag.tx + ev.clientX - this.drag.x;
      this.cam.ty = this.drag.ty + ev.clientY - this.drag.y;
      this.applyCam();
    });
    const end = () => { this.drag = null; this.svg.classList.remove('rt-grabbing'); };
    this.svg.addEventListener('pointerup', end);
    this.svg.addEventListener('pointercancel', end);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => { if (!this.fitted && this.bounds) this.fit(); });
      this.ro.observe(this.treeEl);
    }
    this.tip = (this.contentEl.ownerDocument || document).body.createDiv('rt-tip');
    this.tip.addEventListener('mouseenter', () => clearTimeout(this.hideT));
    this.tip.addEventListener('mouseleave', () => this.hideTip());
    this.linkClicks(this.tip, () => this.tipPath || '');
    this.sideHint();
  }

  sideHint() {
    this.side.empty();
    this.side.createEl('p', { text: 'Click a dot to read its note. Right-click a dot to edit it, add a child idea or change its status.', cls: 'rt-hint' });
    this.side.createEl('p', { text: 'Scroll to move around, pinch or Cmd/Ctrl + scroll to zoom, drag the background to pan.', cls: 'rt-hint' });
  }

  // ---------- camera ----------
  applyCam() {
    const c = this.cam;
    if (!c) return;
    this.world.setAttribute('transform', `translate(${c.tx} ${c.ty}) scale(${c.s})`);
    this.treeEl.style.backgroundSize = `${40 * c.s}px ${40 * c.s}px`;
    this.treeEl.style.backgroundPosition = `${c.tx}px ${c.ty}px`;
  }
  fit() {
    const r = this.treeEl.getBoundingClientRect(), b = this.bounds;
    if (!b || r.width < 50 || r.height < 50) { if (b && !this.cam) this.cam = { s: 1, tx: 40, ty: 70 }; this.applyCam(); return; }
    this.fitted = true;
    const top = 64, s = Math.max(0.2, Math.min(1.4, (r.width - 60) / b.w, (r.height - top - 30) / b.h));
    this.cam = { s, tx: (r.width - b.w * s) / 2 - b.x * s, ty: top + (r.height - top - 20 - b.h * s) / 2 - b.y * s };
    this.applyCam();
  }
  zoomAt(f, x, y) {
    const c = this.cam;
    if (!c) return;
    const s = Math.min(4, Math.max(0.15, c.s * f)), k = s / c.s;
    c.tx = x - (x - c.tx) * k; c.ty = y - (y - c.ty) * k; c.s = s;
    this.applyCam();
  }
  zoomBy(f) { const r = this.treeEl.getBoundingClientRect(); this.zoomAt(f, r.width / 2, r.height / 2); }

  // ---------- data ----------
  collect() {
    const folder = this.app.vault.getAbstractFileByPath(this.folderPath);
    if (!(folder instanceof TFolder)) return null;
    const nodes = {};
    for (const f of folder.children) {
      if (!(f instanceof TFile) || f.extension !== 'md') continue;
      const cache = this.app.metadataCache.getFileCache(f) || {};
      const fm = cache.frontmatter;
      if (!fm || !fm.status) continue;
      const h1 = (cache.headings || []).find((h) => h.level === 1);
      nodes[f.basename] = {
        file: f, status: String(fm.status).trim().toLowerCase(), parentName: linkName(fm.parent),
        novelty: fm.novelty ? String(fm.novelty).trim().toLowerCase() : '', title: h1 ? h1.heading : f.basename,
      };
    }
    for (const n of Object.values(nodes)) {
      if (n.parentName && !nodes[n.parentName]) {
        const d = this.app.metadataCache.getFirstLinkpathDest(n.parentName, n.file.path);
        if (d && nodes[d.basename]) n.parentName = d.basename;
      }
    }
    return nodes;
  }
  layout(nodes) {            // tidy tree: leaves left to right, each parent centred over its children
    const kids = {}, roots = [], seen = new Set();
    for (const k of Object.keys(nodes)) kids[k] = [];
    for (const [k, n] of Object.entries(nodes)) {
      if (n.parentName && nodes[n.parentName] && n.parentName !== k) kids[n.parentName].push(k); else roots.push(k);
    }
    Object.values(kids).forEach((a) => a.sort()); roots.sort();
    let col = 0;
    const place = (k, d) => {
      if (seen.has(k)) return;
      seen.add(k);
      const n = nodes[k], ks = kids[k].filter((c) => !seen.has(c));
      if (!ks.length) { n.x = col * DX; col++; }
      else { ks.forEach((c) => place(c, d + 1)); const xs = ks.map((c) => nodes[c].x); n.x = (Math.min(...xs) + Math.max(...xs)) / 2; }
      n.y = d * DY;
    };
    roots.forEach((r) => place(r, 0));
    Object.keys(nodes).forEach((k) => place(k, 0));
  }

  // ---------- drawing ----------
  async refresh() {
    if (!this.treeEl) this.build();
    this.head.empty(); this.world.replaceChildren(); this.emptyEl.empty();
    if (!this.folderPath) { this.emptyEl.createEl('p', { text: 'Right-click a project folder and choose "Open as research tree".', cls: 'rt-hint' }); return; }
    this.head.createEl('h3', { text: this.folderPath.split('/').pop() });
    const key = this.head.createDiv('rt-key');
    for (const [st, label] of [['chosen', 'chosen'], ['validated', 'validated'], ['running', 'running'], ['failed', 'failed ×'], ['idea', 'not run yet'], ['pruned', 'pruned']]) {
      const s = key.createSpan();
      s.createSpan('rt-sw rt-st-' + st);
      s.appendText(label);
    }
    const nodes = this.collect();
    if (!nodes) { this.emptyEl.createEl('p', { text: 'Folder not found: ' + this.folderPath, cls: 'rt-hint' }); return; }
    this.nodes = nodes;
    if (!Object.keys(nodes).length) {
      this.emptyEl.createEl('p', { text: 'No dots yet: no note here has a "status" line.', cls: 'rt-hint' });
      const b = this.emptyEl.createEl('button', { text: 'Create the goal note', cls: 'mod-cta' });
      b.addEventListener('click', () => this.newNote('00 Goal', 'goal', null));
      return;
    }
    this.layout(nodes);
    this.draw(nodes);
    if (!this.cam) this.fit(); else this.applyCam();
    if (this.pendingEdit && nodes[this.pendingEdit]) { const p = this.pendingEdit; this.pendingEdit = null; await this.editNote(p); return; }
    if (this.editing) return;                       // never pull the text out from under the editor
    if (this.selected && nodes[this.selected]) await this.showNote(this.selected);
    else { this.selected = null; this.sideHint(); }
  }

  draw(nodes) {
    const world = this.world;
    this.lines = {}; this.dots = {};
    const xs = Object.values(nodes).map((n) => n.x), ys = Object.values(nodes).map((n) => n.y);
    this.bounds = { x: Math.min(...xs) - R - 12, y: Math.min(...ys) - R - 16, w: Math.max(...xs) - Math.min(...xs) + 2 * R + LABEL_W + 24, h: Math.max(...ys) - Math.min(...ys) + 2 * R + 40 };
    for (const n of Object.values(nodes)) {          // lines first, so the dots sit on top
      const p = nodes[n.parentName];
      if (!p || p === n) continue;
      const r1 = p.status === 'goal' ? R + 6 : R, my = (p.y + n.y) / 2;
      const d = `M${p.x} ${p.y + r1} C${p.x} ${my} ${n.x} ${my} ${n.x} ${n.y - R}`;
      const line = svgEl('path', { d, class: 'rt-line' + (n.status === 'chosen' ? ' rt-trunk' : '') + (n.status === 'pruned' ? ' rt-faded' : '') }, world);
      const hit = svgEl('path', { d, class: 'rt-hit' }, world);
      this.lines[n.file.basename] = line;
      hit.addEventListener('mousemove', (ev) => { if (!this.drag) this.showTip(n, ev); });
      hit.addEventListener('mouseleave', () => this.hideTip());
    }
    for (const [k, n] of Object.entries(nodes)) {
      const st = NAME[n.status] ? n.status : 'idea', r = st === 'goal' ? R + 6 : R;
      const g = svgEl('g', { class: 'rt-dot rt-st-' + st + (k === this.selected ? ' rt-sel' : ''), transform: `translate(${n.x} ${n.y})` }, world);
      svgEl('circle', { class: 'rt-ring', r: r + 8 }, g);
      svgEl('circle', { class: 'rt-body', r }, g);
      if (st === 'failed') svgEl('path', { class: 'rt-x', d: 'M-8 -8 L8 8 M8 -8 L-8 8' }, g);
      const lines = [''];
      for (const w of n.title.split(' ')) {
        const cur = lines[lines.length - 1], next = (cur + ' ' + w).trim();
        if (next.length > 20 && cur) lines.push(w); else lines[lines.length - 1] = next;
      }
      lines.forEach((t, i) => { const tx = svgEl('text', { x: r + 10, y: 5 + (i - (lines.length - 1) / 2) * 16 }, g); tx.textContent = t; });
      g.addEventListener('click', async () => { if (this.saveEdit) await this.saveEdit(); this.editing = false; await this.showNote(k); });
      g.addEventListener('dblclick', () => this.app.workspace.getLeaf('tab').openFile(n.file));
      g.addEventListener('contextmenu', (ev) => this.dotMenu(ev, k));
      this.dots[k] = g;
    }
  }

  dotMenu(ev, k) {
    ev.preventDefault();
    const n = this.nodes[k];
    const m = new Menu();
    m.addItem((i) => i.setTitle('Edit note').setIcon('pencil').onClick(() => this.editNote(k)));
    m.addItem((i) => i.setTitle('Add child idea').setIcon('plus-circle').onClick(() => this.newNote('New idea', 'idea', k)));
    m.addItem((i) => i.setTitle('Open in new tab').setIcon('file-text').onClick(() => this.app.workspace.getLeaf('tab').openFile(n.file)));
    m.addSeparator();
    for (const st of STATUSES) {
      m.addItem((i) => { i.setTitle('Status: ' + NAME[st]).onClick(() => this.app.fileManager.processFrontMatter(n.file, (fm) => { fm.status = st; })); if (i.setChecked) i.setChecked(n.status === st); });
    }
    m.showAtMouseEvent(ev);
  }

  async newNote(base, status, parentKey) {
    let name = base, i = 2;
    while (this.app.vault.getAbstractFileByPath(`${this.folderPath}/${name}.md`)) name = `${base} ${i++}`;
    const fm = ['---', `status: ${status}`];
    if (parentKey) fm.push(`parent: "[[${this.nodes[parentKey].file.basename}]]"`, 'novelty: new');
    fm.push('---');
    const body = status === 'goal'
      ? ['# The question', '', '**References**', '- ', '', '**Success metric:** ']
      : [`# ${name}`, '', '**References**', '- ', '', '**Plan**', '- Idea: ', '- Math: ', '- Numerics: ', '- Pass if: '];
    await this.app.vault.create(`${this.folderPath}/${name}.md`, fm.concat(body).join('\n') + '\n');
    this.selected = name; this.pendingEdit = name;
    this.redraw();
  }

  linkClicks(el, pathFn) {
    el.addEventListener('click', (ev) => {
      const a = ev.target.closest && ev.target.closest('a.internal-link');
      if (!a) return;
      ev.preventDefault();
      this.app.workspace.openLinkText(a.getAttribute('data-href') || a.getAttribute('href'), pathFn(), ev.ctrlKey || ev.metaKey);
    });
  }

  // ---------- hover: references on a line ----------
  async refsOf(file) {
    const text = await this.app.vault.cachedRead(file);
    const m = text.match(/\*\*References\*\*[^\n]*\n((?:[ \t]*[-*] .*(?:\n|$))+)/);
    return m ? m[1] : '';
  }
  async showTip(n, ev) {
    clearTimeout(this.hideT);
    const tip = this.tip;
    tip.classList.add('rt-show');
    tip.style.left = Math.min(ev.clientX + 14, window.innerWidth - 400) + 'px';
    tip.style.top = Math.min(ev.clientY + 14, window.innerHeight - 160) + 'px';
    for (const [k, l] of Object.entries(this.lines)) l.classList.toggle('rt-hot', k === n.file.basename);
    if (this.tipFor === n.file.path) return;
    this.tipFor = n.file.path; this.tipPath = n.file.path;
    tip.empty();
    if (n.novelty) tip.createSpan({ text: n.novelty === 'known' ? 'Known in the literature' : 'New step', cls: 'rt-badge ' + (n.novelty === 'known' ? 'rt-known' : 'rt-new') });
    const p = this.nodes[n.parentName];
    tip.createDiv({ text: (p ? p.title : '') + ' → ' + n.title, cls: 'rt-tip-title' });
    const body = tip.createDiv('rt-tip-body');
    if (this.tipComp) this.tipComp.unload();
    this.tipComp = new Component(); this.tipComp.load();
    const md = await this.refsOf(n.file);
    if (this.tipFor !== n.file.path) return;
    if (md.replace(/[-*\s]/g, '')) await renderMd(this.app, md, body, n.file.path, this.tipComp);
    else body.createDiv({ text: 'No references yet. Add them under **References** in the note.', cls: 'rt-hint' });
  }
  hideTip() {
    clearTimeout(this.hideT);
    this.hideT = setTimeout(() => {
      if (this.tip) this.tip.classList.remove('rt-show');
      this.tipFor = null;
      Object.values(this.lines || {}).forEach((l) => l.classList.remove('rt-hot'));
    }, 250);
  }

  // ---------- side pane: read and edit ----------
  topBar(n, label, buttons) {
    const top = this.side.createDiv('rt-side-top');
    top.createSpan({ text: label, cls: 'rt-pill rt-pill-' + (NAME[n.status] ? n.status : 'idea') });
    const acts = top.createDiv('rt-actions');
    for (const [t, f, cta] of buttons) { const b = acts.createEl('button', { text: t }); if (cta) b.addClass('mod-cta'); b.addEventListener('click', f); }
  }
  markSel(k) { for (const [id, g] of Object.entries(this.dots || {})) g.classList.toggle('rt-sel', id === k); }

  async showNote(k) {
    const n = this.nodes[k];
    if (!n) return;
    this.selected = k; this.editing = false; this.saveEdit = null;
    this.markSel(k);
    this.side.empty();
    if (this.noteComp) this.noteComp.unload();
    this.noteComp = new Component(); this.noteComp.load();
    this.topBar(n, NAME[n.status] || n.status, [['Edit', () => this.editNote(k), true], ['Open', () => this.app.workspace.getLeaf('tab').openFile(n.file)]]);
    const body = this.side.createDiv('rt-note markdown-rendered');
    this.linkClicks(body, () => n.file.path);
    const text = (await this.app.vault.cachedRead(n.file)).replace(/^---\n[\s\S]*?\n---\n?/, '');
    await renderMd(this.app, text, body, n.file.path, this.noteComp);
  }

  async editNote(k) {
    const n = this.nodes[k];
    if (!n) return;
    if (this.saveEdit) await this.saveEdit();
    this.selected = k; this.editing = true;
    this.markSel(k);
    const file = n.file;
    this.side.empty();
    const done = async () => { await save(); this.editing = false; this.saveEdit = null; await this.showNote(k); };
    this.topBar(n, 'editing', [['Done', done, true], ['Open', () => this.app.workspace.getLeaf('tab').openFile(file)]]);
    const ta = this.side.createEl('textarea', { cls: 'rt-edit' });
    ta.value = await this.app.vault.read(file);
    let last = ta.value, timer = null;
    const save = async () => {
      clearTimeout(timer);
      if (ta.value !== last) { last = ta.value; await this.app.vault.modify(file, ta.value); }
    };
    this.saveEdit = save;
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 700); });
    ta.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 's') { ev.preventDefault(); save(); }
      if (ev.key === 'Escape') { ev.preventDefault(); done(); }
    });
    this.side.createDiv({ text: 'Saves as you type. Esc or Done shows the note again. The top block sets status, parent, novelty.', cls: 'rt-hint rt-small' });
    ta.focus();
  }
}

module.exports = class ResearchTreePlugin extends Plugin {
  async onload() {
    this.registerView(VIEW_TYPE, (leaf) => new ResearchTreeView(leaf, this));
    this.addRibbonIcon('git-fork', 'Open research tree', () => this.openForActive());
    this.addCommand({ id: 'open-for-current-folder', name: "Open research tree for the current note's folder", callback: () => this.openForActive() });
    this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
      const folder = file instanceof TFolder ? file : (file instanceof TFile ? file.parent : null);
      if (!folder || (folder.isRoot && folder.isRoot())) return;
      menu.addItem((item) => (item.setSection ? item.setSection('open') : item).setTitle(file instanceof TFolder ? 'Open as research tree' : 'Open its folder as research tree')
        .setIcon('git-fork').onClick(() => this.openTree(folder.path)));
    }));
  }
  openForActive() {
    const f = this.app.workspace.getActiveFile();
    if (!f || !f.parent || f.parent.path === '/') { new Notice('Open a note inside a project folder first, or right-click the folder.'); return; }
    this.openTree(f.parent.path);
  }
  async openTree(path) {
    const ex = this.app.workspace.getLeavesOfType(VIEW_TYPE).find((l) => l.view && l.view.folderPath === path);
    if (ex) { this.app.workspace.revealLeaf(ex); return; }
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { folder: path } });
    this.app.workspace.revealLeaf(leaf);
  }
};
