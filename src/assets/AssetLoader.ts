/**
 * Loads the pictures the manifest names, each on its own. A slot whose file is missing, broken
 * or still on its way has no texture, and its renderer draws it instead. Nothing waits for a
 * picture and nothing here rejects, so the game runs the same with none, some or all of them.
 *
 * Files are known beforehand (virtual:asset-files), so a missing one is never requested.
 */
import type { Texture } from 'pixi.js';
import type { AssetsConfig } from '../config';
import { fileFor, manifestOf, renderModeOf, urlOf, type AssetFiles, type PictureSlot, type RenderMode } from './AssetManifest';

/** missing: no such file; broken: there is one, but it would not load. */
export type AssetState = 'missing' | 'loading' | 'ready' | 'broken';

/** What a renderer needs to know about pictures. */
export interface PictureSource {
  /** How pictures are drawn, and what they cover. */
  readonly config: AssetsConfig;
  readonly mode: RenderMode;
  /** At least one picture is in use. */
  readonly active: boolean;
  /** The slot's picture, or null: then draw it. */
  texture(id: string): Texture | null;
}

/** Where pictures come from and go back to: Pixi's Assets, in the game. */
export interface AssetIo {
  load(url: string): Promise<Texture | null>;
  unload(url: string): Promise<void>;
}

interface Entry {
  readonly slot: PictureSlot;
  /** The URL this slot asked for last (an answer to an earlier one is out of date); null: no file. */
  wanted: string | null;
  /** That URL would not load. */
  broken: boolean;
  /** The picture in use: the wanted one, or during a reload still the one before. */
  shown: { readonly url: string; readonly texture: Texture } | null;
}

export class AssetLoader implements PictureSource {
  /** Goes up whenever a picture arrives or goes, so that what is drawn only once can be redrawn. */
  version = 0;
  private readonly entries: ReadonlyMap<string, Entry>;
  /** URLs of pictures that were replaced or removed, but may still be on screen. */
  private readonly retired = new Set<string>();
  private reloads = 0;

  /** `files`: the pictures that exist. `config.renderMode` is read live. */
  constructor(
    readonly config: AssetsConfig,
    private files: AssetFiles,
    private readonly io: AssetIo,
  ) {
    this.entries = new Map(manifestOf(config).map((slot) => [slot.id, { slot, wanted: null, broken: false, shown: null }]));
  }

  get slots(): PictureSlot[] {
    return [...this.entries.values()].map((entry) => entry.slot);
  }

  get mode(): RenderMode {
    return renderModeOf(this.config);
  }

  get active(): boolean {
    return this.mode === 'hybrid' && [...this.entries.values()].some((entry) => entry.shown);
  }

  /** Files that are there but that no slot asks for, most likely misnamed. */
  get unused(): string[] {
    const used = new Set(this.slots.map((slot) => fileFor(slot.path, this.files)));
    return Object.keys(this.files).filter((file) => !used.has(file));
  }

  texture(id: string): Texture | null {
    return this.mode === 'hybrid' ? (this.entries.get(id)?.shown?.texture ?? null) : null;
  }

  state(id: string): AssetState {
    const entry = this.entries.get(id);
    if (!entry || entry.wanted === null) return 'missing';
    if (entry.broken) return 'broken';
    return entry.shown?.url === entry.wanted ? 'ready' : 'loading';
  }

  /** The slot's file under `public/assets/`; null when there is none. */
  file(id: string): string | null {
    const entry = this.entries.get(id);
    return entry ? fileFor(entry.slot.path, this.files) : null;
  }

  /** Real size of the slot's picture, in every render mode; null when none has loaded. */
  size(id: string): { width: number; height: number } | null {
    const texture = this.entries.get(id)?.shown?.texture;
    return texture ? { width: texture.width, height: texture.height } : null;
  }

  /** Fetch every picture that is there; resolves once each has loaded or failed. */
  async load(): Promise<void> {
    await Promise.all([...this.entries.values()].map((entry) => this.fetch(entry)));
  }

  /** Fetch every picture again, past the browser's cache. The old ones stay in use meanwhile. */
  async reload(): Promise<void> {
    this.reloads++;
    await this.load();
  }

  /** Pictures were added, replaced or deleted: fetch what is new, let go of what is gone. */
  async setFiles(files: AssetFiles): Promise<void> {
    this.files = files;
    await this.load();
  }

  /** Free the pictures no slot uses any more. Call it once everything is redrawn without them. */
  releaseRetired(): void {
    if (this.retired.size === 0) return;
    const used = new Set([...this.entries.values()].flatMap((entry) => [entry.wanted, entry.shown?.url]));
    for (const url of this.retired) {
      if (used.has(url)) continue; // shared with another slot, which retires it again when it is done
      this.io.unload(url).catch((error) => console.warn(`[assets] ${url} could not be freed.`, error));
    }
    this.retired.clear();
  }

  private async fetch(entry: Entry): Promise<void> {
    const { id, path } = entry.slot;
    const file = fileFor(path, this.files);
    const url = file === null ? null : urlOf(file, this.files[file]!) + (this.reloads > 0 ? `&r=${this.reloads}` : '');
    if (url === entry.wanted) return;
    entry.wanted = url;
    entry.broken = false;
    if (url === null) {
      this.show(entry, null);
      return;
    }
    let texture: Texture | null = null;
    let reason: unknown = 'not a picture Pixi can read';
    try {
      texture = await this.io.load(url);
    } catch (error) {
      reason = error;
    }
    if (entry.wanted !== url) {
      if (texture) this.retired.add(url); // it came too late: another one was asked for since
      return;
    }
    if (!texture) {
      entry.broken = true;
      console.warn(`[assets] ${file} would not load, so "${id}" is drawn instead.`, reason);
    }
    this.show(entry, texture && { url, texture });
  }

  private show(entry: Entry, next: Entry['shown']): void {
    if (!entry.shown && !next) return;
    if (entry.shown) this.retired.add(entry.shown.url);
    entry.shown = next;
    this.version++;
  }
}
