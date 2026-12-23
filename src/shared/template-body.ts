import type { App, BasesView, TFile } from 'obsidian';
import { getFrontMatterInfo, moment, Notice } from 'obsidian';

/** Obsidian has no public accessor for the Base's `newItemTemplate`, so read it defensively. */
interface NativeCreation {
  queryController?: { newItemMenu?: { query?: { newItemTemplate?: unknown } } };
}

function templateFile(view: BasesView, app: App): TFile | null {
  const path = (view as unknown as NativeCreation).queryController?.newItemMenu?.query
    ?.newItemTemplate;
  return typeof path === 'string' && path ? app.vault.getFileByPath(path) : null;
}

/** The same variables as Obsidian's core Templates plugin. */
export function fillTemplate(body: string, title: string, now = moment()): string {
  return body.replace(
    /\{\{\s*(title|date|time)\s*(?::([^}]*))?\}\}/gi,
    (_match, name: string, format?: string) => {
      const key = name.toLowerCase();
      if (key === 'title') return title;
      return now.format(format?.trim() || (key === 'date' ? 'YYYY-MM-DD' : 'HH:mm'));
    },
  );
}

/** Bases copies only a template's properties. Add its text, unless the note already has some. */
export async function insertTemplateBody(view: BasesView, file: TFile): Promise<void> {
  const { app } = view;
  try {
    const template = templateFile(view, app);
    if (!template) return;
    const source = await app.vault.cachedRead(template);
    const body = source.slice(getFrontMatterInfo(source).contentStart);
    if (!body.trim()) return;
    const text = fillTemplate(body, file.basename);
    await app.vault.process(file, (data) => {
      if (data.slice(getFrontMatterInfo(data).contentStart).trim()) return data;
      return `${data}${data && !data.endsWith('\n') ? '\n' : ''}${text}`;
    });
  } catch (error) {
    console.error(error);
    new Notice('The note was created, but its template text could not be added.');
  }
}
