import type { App } from 'obsidian';
import { parseFrontMatterAliases } from 'obsidian';

export interface Suggestion {
  /** Text placed in the editor when chosen. */
  insert: string;
  label: string;
  /** Secondary text, such as a folder or the note behind an alias. */
  note?: string;
}

export interface SuggestToken {
  kind: 'link' | 'value';
  start: number;
  end: number;
  query: string;
}

const LIMIT = 50;

/** An unclosed `[[` before the caret wins; otherwise complete the value (or list line). */
export function tokenAt(text: string, caret: number, isList: boolean): SuggestToken {
  const link = /\[\[([^[\]|\n]*)$/.exec(text.slice(0, caret));
  if (link) {
    const end = text.startsWith(']]', caret) ? caret + 2 : caret;
    return { kind: 'link', start: link.index, end, query: link[1].trim() };
  }
  if (!isList) return { kind: 'value', start: 0, end: text.length, query: text.trim() };
  const start = text.lastIndexOf('\n', caret - 1) + 1;
  const next = text.indexOf('\n', caret);
  const end = next === -1 ? text.length : next;
  return { kind: 'value', start, end, query: text.slice(start, end).trim() };
}

/** Exact, prefix, substring, then all words anywhere. Ties keep their incoming order. */
export function rankSuggestions(items: readonly Suggestion[], query: string): Suggestion[] {
  const needle = query.toLowerCase();
  if (!needle) return items.slice(0, LIMIT);
  const words = needle.split(/\s+/);
  const score = (item: Suggestion) => {
    const label = item.label.toLowerCase();
    if (label === needle) return 0;
    if (label.startsWith(needle)) return 1;
    if (label.includes(needle)) return 2;
    const all = `${label} ${item.note?.toLowerCase() ?? ''}`;
    return words.every((word) => all.includes(word)) ? 3 : 4;
  };
  return items
    .map((item) => ({ item, rank: score(item) }))
    .filter(({ rank }) => rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, LIMIT)
    .map(({ item }) => item);
}

/** Text values used for a property anywhere in the vault, after any preferred values. */
export function propertyValues(
  app: App,
  name: string,
  preferred: readonly string[] = [],
): Suggestion[] {
  const key = name.toLowerCase();
  const found = new Set<string>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter: Record<string, unknown> | undefined =
      app.metadataCache.getFileCache(file)?.frontmatter;
    if (!frontmatter) continue;
    for (const [property, raw] of Object.entries(frontmatter)) {
      if (property.toLowerCase() !== key) continue;
      for (const value of Array.isArray(raw) ? (raw as unknown[]) : [raw])
        if (typeof value === 'string' && value.trim() && !value.includes('\n'))
          found.add(value.trim());
    }
  }
  const sorted = [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [...new Set([...preferred, ...sorted])].map((value) => ({ insert: value, label: value }));
}

/** Notes and attachments, most recently changed first, with aliases as separate choices. */
export function linkSuggestions(app: App, sourcePath: string): Suggestion[] {
  const files = [...app.vault.getFiles()].sort((a, b) => b.stat.mtime - a.stat.mtime);
  return files.flatMap((file) => {
    const link = app.metadataCache.fileToLinktext(file, sourcePath, true);
    const label = file.extension === 'md' ? file.basename : file.name;
    const folder = file.parent?.path;
    const aliases =
      parseFrontMatterAliases(app.metadataCache.getFileCache(file)?.frontmatter ?? null) ?? [];
    return [
      { insert: `[[${link}]]`, label, note: folder && folder !== '/' ? folder : undefined },
      ...aliases.map((alias) => ({
        insert: `[[${link}|${alias}]]`,
        label: alias,
        note: file.path,
      })),
    ];
  });
}

interface SuggestOptions {
  isList: boolean;
  values(): Suggestion[];
  links(): Suggestion[];
  /** Save after choosing a complete single value. Links and list entries keep editing. */
  onComplete(): void;
}

let nextId = 0;

/**
 * Suggestions for the inline property editor. The editor keeps ownership of Enter, Escape,
 * and blur, and offers each key here first. Obsidian's AbstractInputSuggest does not support
 * textareas and replaces the whole field.
 */
export class PropertySuggest {
  private popup: HTMLElement | null = null;
  private items: Suggestion[] = [];
  private rows: HTMLElement[] = [];
  private selected = -1;
  private token: SuggestToken | null = null;
  private values: Suggestion[] | null = null;
  private links: Suggestion[] | null = null;
  private observer: MutationObserver | null = null;
  private readonly id = `wcc-suggest-${nextId++}`;
  private readonly place = () => this.position();

  constructor(
    private input: HTMLInputElement | HTMLTextAreaElement,
    private options: SuggestOptions,
  ) {
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-autocomplete', 'list');
    input.addEventListener('input', () => this.refresh());
    input.addEventListener('click', () => {
      if (this.popup) this.refresh();
    });
  }

  /** Before typing, offer every value instead of only those matching the current one. */
  start() {
    const token = this.currentToken();
    if (this.options.isList && token.query) return;
    this.show({ ...token, query: '' });
  }

  close() {
    this.observer?.disconnect();
    this.observer = null;
    this.popup?.remove();
    this.popup = null;
    this.rows = [];
    this.items = [];
    this.selected = -1;
    const view = this.input.ownerDocument.defaultView;
    view?.removeEventListener('scroll', this.place, true);
    view?.removeEventListener('resize', this.place);
    this.input.removeAttribute('aria-controls');
    this.input.removeAttribute('aria-activedescendant');
  }

  /** Returns true when the suggestion list consumed the key. */
  handleKey(event: KeyboardEvent): boolean {
    if (!this.popup || event.isComposing) return false;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = this.selected < 0 && step < 0 ? 0 : this.selected;
        this.select((from + step + this.items.length) % this.items.length);
        break;
      }
      case 'Enter':
      case 'Tab':
        if (this.selected < 0 || event.ctrlKey || event.metaKey || event.shiftKey) return false;
        this.choose(this.items[this.selected]);
        break;
      case 'Escape':
        this.close();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'Home':
      case 'End':
        this.close();
        return false;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  }

  private currentToken() {
    const caret = this.input.selectionStart ?? this.input.value.length;
    return tokenAt(this.input.value, caret, this.options.isList);
  }

  private refresh() {
    this.show(this.currentToken());
  }

  private show(token: SuggestToken) {
    this.token = token;
    let source: Suggestion[];
    if (token.kind === 'link') source = this.links ??= this.options.links();
    else {
      source = this.values ??= this.options.values();
      if (this.options.isList) {
        const { value } = this.input;
        const others = `${value.slice(0, token.start)}\n${value.slice(token.end)}`;
        const used = new Set(others.split('\n').map((line) => line.trim().replace(/^#/, '')));
        source = source.filter((item) => !used.has(item.insert.replace(/^#/, '')));
      }
    }
    const items = rankSuggestions(source, token.query);
    const complete = items.length === 1 && items[0].insert === token.query;
    if (!items.length || complete) {
      this.close();
      return;
    }
    this.items = items;
    this.render();
    // Enter must not change an untouched value, so preselect only once something is typed.
    this.select(token.query || token.kind === 'link' ? 0 : -1);
  }

  private render() {
    const doc = this.input.ownerDocument;
    if (!this.popup) {
      this.popup = doc.body.createDiv('suggestion-container wcc-property-suggest');
      // Pressing anywhere in the list, including its scrollbar, must not blur and save.
      this.popup.addEventListener('mousedown', (event) => event.preventDefault());
      doc.defaultView?.addEventListener('scroll', this.place, true);
      doc.defaultView?.addEventListener('resize', this.place);
      // A data refresh can replace the card without closing its editor.
      this.observer = new MutationObserver(() => {
        if (!this.input.isConnected) this.close();
      });
      this.observer.observe(doc.body, { childList: true, subtree: true });
    }
    this.popup.empty();
    const list = this.popup.createDiv({
      cls: 'suggestion',
      attr: { role: 'listbox', id: this.id },
    });
    this.input.setAttribute('aria-controls', this.id);
    this.rows = this.items.map((item, index) => {
      const row = list.createDiv({
        cls: 'suggestion-item',
        attr: { role: 'option', id: `${this.id}-${index}` },
      });
      row.createDiv({ cls: 'wcc-property-suggest-label', text: item.label });
      if (item.note) row.createDiv({ cls: 'wcc-property-suggest-note', text: item.note });
      row.addEventListener('click', (event) => {
        event.stopPropagation();
        this.choose(item);
      });
      return row;
    });
    this.position();
  }

  private select(index: number) {
    this.selected = index;
    this.rows.forEach((row, i) => {
      row.toggleClass('is-selected', i === index);
      row.setAttribute('aria-selected', String(i === index));
    });
    if (index < 0) {
      this.input.removeAttribute('aria-activedescendant');
      return;
    }
    this.input.setAttribute('aria-activedescendant', `${this.id}-${index}`);
    this.rows[index].scrollIntoView({ block: 'nearest' });
  }

  private choose(item: Suggestion) {
    const { token, input } = this;
    if (!token) return;
    this.close();
    input.value = input.value.slice(0, token.start) + item.insert + input.value.slice(token.end);
    const caret = token.start + item.insert.length;
    input.setSelectionRange(caret, caret);
    if (token.kind === 'value' && !this.options.isList) this.options.onComplete();
  }

  /** Prefer below the field; flip above when there is more room there. */
  private position() {
    const view = this.input.ownerDocument.defaultView;
    if (!this.popup || !view) return;
    const field = this.input.getBoundingClientRect();
    const gap = 4;
    const below = view.innerHeight - field.bottom - gap * 2;
    const above = field.top - gap * 2;
    const flip = below < 200 && above > below;
    const width = Math.min(Math.max(field.width, 220), view.innerWidth - gap * 2);
    this.popup.setCssStyles({
      width: `${width}px`,
      left: `${Math.max(gap, Math.min(field.left, view.innerWidth - width - gap))}px`,
      top: flip ? 'auto' : `${field.bottom + gap}px`,
      bottom: flip ? `${view.innerHeight - field.top + gap}px` : 'auto',
      maxHeight: `${Math.max(80, Math.min(300, flip ? above : below))}px`,
    });
  }
}
