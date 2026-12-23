import type { App, TFile, BasesPropertyId } from 'obsidian';
import { parsePropertyId } from 'obsidian';
import { replaceDay } from './drag-dates';

export type PropWriteValue = string | number | boolean | string[] | null;

/**
 * Write a single frontmatter property using Obsidian's canonical YAML writer.
 * An empty string clears the value (serialized as an empty/null YAML entry),
 * matching how Bases treats "no value" when grouping.
 */
export async function writeProp(
  app: App,
  file: TFile,
  pid: BasesPropertyId,
  value: PropWriteValue,
): Promise<void> {
  const { name } = parsePropertyId(pid);
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    fm[name] = value === '' ? null : value;
  });
}

/** Change only the day of a date property, keeping any time already stored with it. */
export async function writeDay(
  app: App,
  file: TFile,
  pid: BasesPropertyId,
  date: Date,
): Promise<void> {
  const { name } = parsePropertyId(pid);
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    fm[name] = replaceDay(fm[name], date);
  });
}
