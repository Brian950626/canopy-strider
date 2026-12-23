// @ts-expect-error the project has no @types/node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
// @ts-expect-error the project has no @types/node
import { tmpdir } from 'node:os';
import type { ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import files from 'virtual:asset-files';
import { assetFiles, readAssetFiles } from '../../plugins/assetFiles';

/** Has pictures in biomes/root-swamp and species/banyan, and a text file. */
const FIXTURE = 'tests/fixtures/public';

/** A public folder of its own for each test, to change files in. */
let changing: string;
const write = (path: string, content: string) => writeFileSync(`${changing}/assets/${path}`, content);

beforeEach(() => {
  changing = mkdtempSync(`${tmpdir()}/asset-files-`);
  mkdirSync(`${changing}/assets`);
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(changing, { recursive: true });
});

describe('readAssetFiles', () => {
  it('lists the pictures under assets/ with forward slashes, whatever the case of their type', () => {
    expect(Object.keys(readAssetFiles(FIXTURE)).sort()).toEqual(['biomes/root-swamp/far.webp', 'species/banyan/trunk.PNG']);
  });

  it('gives each a version that can go into a URL', () => {
    for (const version of Object.values(readAssetFiles(FIXTURE))) expect(version).toMatch(/^[a-z0-9-]+$/);
  });

  it('is empty, not an error, when there is no such folder', () => {
    expect(readAssetFiles('tests/fixtures/nowhere')).toEqual({});
  });

  it('leaves out a picture without content, which is still being written', () => {
    write('far.webp', '');
    expect(readAssetFiles(changing)).toEqual({});
  });

  it('leaves out a picture that is gone again by the time it is looked at', () => {
    write('far.webp', 'a picture');
    symlinkSync(`${changing}/nowhere`, `${changing}/assets/mid.webp`, 'junction'); // listed, but nothing there
    expect(Object.keys(readAssetFiles(changing))).toEqual(['far.webp']);
  });
});

describe('assetFiles plugin', () => {
  it('is what the game imports as virtual:asset-files, for its own public folder', () => {
    expect(files).toEqual(readAssetFiles('public'));
  });

  /** The parts of a dev server the plugin uses; `touch` is what the watcher does on a change. */
  function serve(publicDir = FIXTURE) {
    const listeners = new Map<string, (path: string) => void>();
    const send = vi.fn();
    const server = {
      watcher: { on: (event: string, listener: (path: string) => void) => void listeners.set(event, listener) },
      ws: { send },
      moduleGraph: { getModuleById: () => undefined, invalidateModule: vi.fn() },
    };
    const plugin = assetFiles();
    (plugin.configResolved as (config: unknown) => void)({ publicDir });
    (plugin.configureServer as (server: ViteDevServer) => void)(server as unknown as ViteDevServer);
    /** What a page that opens now imports. */
    const open = (): unknown => JSON.parse((plugin.load as (id: string) => string)('\0virtual:asset-files').replace('export default ', ''));
    return { send, open, touch: (event: string, path: string) => listeners.get(event)!(path) };
  }

  it('sends open pages the new list once a picture was added, changed or removed', () => {
    vi.useFakeTimers();
    for (const event of ['add', 'change', 'unlink']) {
      const { send, touch } = serve();
      touch(event, `${FIXTURE}/assets/biomes/root-swamp/far.webp`.replaceAll('/', '\\')); // as Windows reports it
      touch('change', `${FIXTURE}/assets/biomes/root-swamp/far.webp`); // a big file is still being written
      vi.runAllTimers();
      expect(send, event).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith('asset-files', readAssetFiles(FIXTURE));
    }
  });

  it('has pages keep the old picture while the new one is being written over it', () => {
    vi.useFakeTimers();
    write('far.webp', 'the old picture');
    const before = readAssetFiles(changing);
    const { send, open, touch } = serve(changing);
    expect(open()).toEqual(before);
    const save = (content: string) => {
      write('far.webp', content);
      touch('change', `${changing.replaceAll('\\', '/')}/assets/far.webp`);
      vi.runAllTimers();
    };
    save(''); // an editor empties the file first, then works out the new content
    expect(send).toHaveBeenLastCalledWith('asset-files', before);
    save('the new and longer picture');
    expect(send).toHaveBeenLastCalledWith('asset-files', readAssetFiles(changing));
    expect(readAssetFiles(changing)).not.toEqual(before);
  });

  it('leaves pages alone when any other file changes', () => {
    vi.useFakeTimers();
    const { send, touch } = serve();
    for (const path of [`${FIXTURE}/assets/notes.txt`, `${FIXTURE}/favicon.png`, 'src/main.ts']) touch('change', path);
    vi.runAllTimers();
    expect(send).not.toHaveBeenCalled();
  });
});
