import { Texture, TextureSource } from 'pixi.js';
import type { PictureSource } from '../../src/assets/AssetLoader';
import { renderModeOf } from '../../src/assets/AssetManifest';
import type { AssetsConfig } from '../../src/config';

export function picture(width = 64, height = 64): Texture {
  return new Texture({ source: new TextureSource({ width, height }) });
}

/** Pictures as AssetLoader hands them out, for the slots in `ready` (which may change later). */
export function pictureSource(config: AssetsConfig, ready: Record<string, Texture> = {}): PictureSource & { ready: Record<string, Texture> } {
  return {
    config,
    ready,
    get mode() {
      return renderModeOf(config);
    },
    get active() {
      return this.mode === 'hybrid' && Object.keys(this.ready).length > 0;
    },
    texture(id) {
      return this.mode === 'hybrid' ? (this.ready[id] ?? null) : null;
    },
  };
}
