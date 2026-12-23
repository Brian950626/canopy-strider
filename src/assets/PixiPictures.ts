/** Loads and frees AssetLoader's pictures with Pixi's Assets. */
import { Assets, type Texture } from 'pixi.js';
import type { AssetIo } from './AssetLoader';

export const pixiPictures: AssetIo = {
  // Mipmaps: bark and leaves are drawn at a half to a quarter of their size, and would flicker as the camera moves.
  load: (url) => Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: true } }),

  async unload(url) {
    // Pixi keeps the bind group of everything it ever drew, and warns when a texture in one is
    // destroyed. Those groups are not drawn with again, so they need not hear of it.
    const { source } = Assets.get<Texture>(url);
    source.style.removeAllListeners('change');
    source.removeAllListeners('change');
    await Assets.unload(url);
  },
};
