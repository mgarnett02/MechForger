import type { AnyDesign } from './storage';
import { designKey, parseAny } from './storage';

/** File API provided by the desktop app (electron/preload.cjs). Absent in a plain browser. */
export interface DesktopFiles {
  save(suggestedName: string, text: string): Promise<string | null>;
  open(): Promise<{ name: string; text: string } | null>;
  // MechForger's own (themed) Save / Load dialogs.
  home?(): Promise<string>;
  list?(folder: string): Promise<FolderListing>;
  write?(folder: string, name: string, text: string, overwrite: boolean): Promise<{ saved?: string; exists?: boolean }>;
  used?(folder: string): Promise<void>;
  chooseFolder?(start: string): Promise<string | null>;
}

export interface FolderListing {
  folder: string;
  parent: string | null;
  folders: string[];
  files: { name: string; modified: number; text: string | null }[];
}

/** The subset of the browser File System Access API used here (Chrome and Edge). */
interface PickerWindow {
  showSaveFilePicker?: (o: object) => Promise<{ name: string; createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }>;
  showOpenFilePicker?: (o: object) => Promise<{ getFile(): Promise<File> }[]>;
}

export const desktop = (): DesktopFiles | undefined => (window as unknown as { mechforgerFiles?: DesktopFiles }).mechforgerFiles;
/** The desktop app offers MechForger's own Save / Load dialogs (older builds only have the system ones). */
export const hasFileDialogs = () => !!desktop()?.list;
const pickers = () => window as unknown as PickerWindow;
const PICKER_TYPES = [{ description: 'MechForger design', accept: { 'application/json': ['.json'] } }];

/** Suggested file name for a design, e.g. "Atlas AS7-D.json". */
export function designFileName(d: AnyDesign): string {
  return `${designKey(d).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim() || 'Unnamed'}.json`;
}

export const designText = (d: AnyDesign) => `${JSON.stringify(d, null, 2)}\n`;

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Save a design as its own JSON file. The desktop app and Chrome/Edge show a Save dialog;
 * other browsers download the file. Resolves to the file name, or null if cancelled.
 */
export async function saveDesignFile(d: AnyDesign): Promise<string | null> {
  const name = designFileName(d);
  const text = designText(d);
  const app = desktop();
  if (app) return app.save(name, text);
  const w = pickers();
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: name, types: PICKER_TYPES });
      const out = await handle.createWritable();
      await out.write(text);
      await out.close();
      return handle.name;
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  download(name, text);
  return name;
}

function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Parse a design file's text; throws if it is not a design. */
export function parseDesignText(name: string, text: string): AnyDesign {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${name} is not a MechForger design file`);
  }
  return parseAny(raw);
}

/** Ask for a design file and parse it. Resolves to null if cancelled; throws if the file is not a design. */
export async function loadDesignFile(): Promise<{ name: string; design: AnyDesign } | null> {
  let picked: { name: string; text: string } | null = null;
  const app = desktop();
  const w = pickers();
  if (app) {
    picked = await app.open();
  } else if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({ types: PICKER_TYPES });
      const file = await handle.getFile();
      picked = { name: file.name, text: await file.text() };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  } else {
    const file = await pickWithInput();
    if (file) picked = { name: file.name, text: await file.text() };
  }
  if (!picked) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(picked.text);
  } catch {
    throw new Error(`${picked.name} is not a MechForger design file`);
  }
  return { name: picked.name, design: parseAny(raw) };
}
