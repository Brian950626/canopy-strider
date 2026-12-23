/**
 * Vite plugin: `virtual:asset-files` lists the pictures in `public/assets/`, so the game knows
 * which ones exist without asking for the rest. (Asking would log an error in the browser for
 * every picture that is not there yet, and the dev server answers with index.html instead.)
 *
 * The list is made when the game is built, served or tested. While the dev server runs, adding,
 * replacing or deleting a picture also sends the new list to open pages (an 'asset-files'
 * event), which then load just that picture: no page reload, so the climb goes on.
 */
// @ts-expect-error the project has no @types/node, and these two calls are all of Node it uses
import { readdirSync, statSync } from 'node:fs';
import type { Plugin } from 'vite';

const ID = 'virtual:asset-files';
/** Vite's convention for a module that is not a file. */
const RESOLVED = `\0${ID}`;
const PICTURE = /\.(webp|avif|png|jpe?g)$/i;
/** A big picture is reported while it is still being copied: wait until it was quiet this long. */
const SETTLE_MS = 200;

const slashes = (path: string) => path.replaceAll('\\', '/');

/**
 * Path under `<publicDir>/assets/` -> a version that changes with the file. Empty without that folder.
 * A picture without content is still being written: it keeps its version from `before`, if it had one.
 */
export function readAssetFiles(publicDir: string, before: Record<string, string> = {}): Record<string, string> {
  const folder = `${publicDir}/assets`;
  let paths: string[];
  try {
    paths = readdirSync(folder, { recursive: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return {};
    throw error;
  }
  const files: Record<string, string> = {};
  for (const path of paths.filter((p) => PICTURE.test(p)).sort()) {
    const file = slashes(path);
    let stat: { size: number; mtimeMs: number };
    try {
      stat = statSync(`${folder}/${path}`);
    } catch {
      continue; // gone again since it was listed
    }
    const version = stat.size > 0 ? `${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}` : before[file];
    if (version) files[file] = version;
  }
  return files;
}

export function assetFiles(): Plugin {
  let publicDir = '';
  /** The list open pages have. */
  let files: Record<string, string> = {};
  const readAgain = () => (files = readAssetFiles(publicDir, files));
  return {
    name: 'asset-files',
    configResolved(config) {
      publicDir = slashes(config.publicDir);
    },
    resolveId: (id) => (id === ID ? RESOLVED : undefined),
    load: (id) => (id === RESOLVED ? `export default ${JSON.stringify(readAgain())}` : undefined),
    configureServer(server) {
      let settled: ReturnType<typeof setTimeout> | undefined;
      const onFile = (path: string) => {
        if (!slashes(path).startsWith(`${publicDir}/assets/`) || !PICTURE.test(path)) return;
        clearTimeout(settled);
        settled = setTimeout(() => {
          // Pages opened from now on import the new list too.
          const module = server.moduleGraph.getModuleById(RESOLVED);
          if (module) server.moduleGraph.invalidateModule(module);
          server.ws.send('asset-files', readAgain());
        }, SETTLE_MS);
      };
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, onFile);
    },
  };
}
