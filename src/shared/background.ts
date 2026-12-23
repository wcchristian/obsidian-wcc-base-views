import type { App } from 'obsidian';
import { TFile } from 'obsidian';

interface BackgroundConfig {
  get(key: string): unknown;
}

/** Accept a URL, a vault path, a bare filename, or a wikilink with or without an alias. */
export function resolveImage(app: App, raw: string, sourcePath: string): string | null {
  const wiki = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(raw.trim());
  const path = (wiki ? wiki[1] : raw).trim();
  if (!path) return null;
  if (/^(https?:|data:|app:|file:)/i.test(path)) return path;
  const file =
    app.metadataCache.getFirstLinkpathDest(path, sourcePath) ??
    app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? app.vault.getResourcePath(file) : null;
}

export function backgroundUrl(app: App, raw: string): string {
  return resolveImage(app, raw, '') ?? raw.trim();
}

/** One renderer keeps image defaults consistent across all five views. */
export function createBackground(
  parent: HTMLElement,
  app: App,
  config: BackgroundConfig,
  className: string,
): HTMLElement | null {
  const raw = config.get('bgImage');
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const layer = parent.createDiv(className);
  layer.setCssStyles({ backgroundImage: `url(${JSON.stringify(backgroundUrl(app, raw))})` });
  const fit = config.get('bgFit');
  layer.setCssStyles({
    backgroundSize:
      fit === 'stretch' ? '100% 100%' : typeof fit === 'string' && fit ? fit : 'cover',
  });
  const blur = config.get('bgBlur');
  if (typeof blur === 'number' && blur > 0) layer.setCssStyles({ filter: `blur(${blur}px)` });
  const opacity = config.get('bgOpacity');
  layer.setCssStyles({ opacity: String(typeof opacity === 'number' ? opacity : 0.3) });
  return layer;
}

/**
 * Hold the image outside a scrolling view so it stays put while the content moves.
 * Returns the function that redraws it.
 */
export function backgroundFrame(parent: HTMLElement, className: string) {
  const frame = parent.createDiv('wcc-bg-frame');
  let layer: HTMLElement | null = null;
  return {
    frame,
    update(app: App, config: BackgroundConfig) {
      layer?.remove();
      layer = createBackground(frame, app, config, className);
      if (layer) frame.prepend(layer);
    },
  };
}
