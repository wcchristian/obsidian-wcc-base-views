import type { App, HoverParent } from 'obsidian';
import { Keymap } from 'obsidian';
import { propertyLinks } from './list-properties';

interface LinkHost extends HoverParent {
  app: App;
}

/** Render links inside a property value with Obsidian's open, new-tab, and preview behavior. */
export function renderPropertyLinks(
  host: LinkHost,
  parent: HTMLElement,
  raw: string,
  sourcePath: string,
  short: boolean,
) {
  for (const part of propertyLinks(raw, short)) {
    if (!part.target) {
      parent.createSpan({ text: part.text });
      continue;
    }
    const link = parent.createEl('a', {
      cls: part.internal ? 'internal-link' : 'external-link',
      text: part.text,
      href: part.target,
    });
    link.draggable = false;
    link.title = part.target;
    if (part.internal) {
      link.dataset.href = part.target;
      link.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        void host.app.workspace.openLinkText(part.target!, sourcePath, Keymap.isModEvent(e));
      };
      link.onauxclick = (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        void host.app.workspace.openLinkText(part.target!, sourcePath, 'tab');
      };
      link.onmouseover = (e) =>
        host.app.workspace.trigger('hover-link', {
          event: e,
          source: 'bases',
          hoverParent: host,
          targetEl: link,
          linktext: part.target,
          sourcePath: sourcePath,
        });
    } else {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.onclick = (e) => e.stopPropagation();
    }
  }
}

/** Group headings use note names, while grouping and saved settings keep the original key. */
export function renderGroupHeading(
  host: LinkHost,
  parent: HTMLElement,
  key: string,
  sourcePath = '',
) {
  renderPropertyLinks(host, parent, key, sourcePath, true);
}
