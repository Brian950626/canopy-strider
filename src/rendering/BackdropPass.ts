/**
 * Everything behind the tree (sky, silhouettes, pictures, light, haze) is painted into a texture of
 * its own first and shown as one sprite. All of it has soft edges, so it needs no antialiasing, and
 * that is what costs most: painted straight to the screen, these many see-through layers would each
 * be blended at four samples per pixel. The picture is the same, for about half the work.
 *
 * `render.display.backdropResolution`: 1 as sharp as the screen, less is cheaper and softer.
 */
import { Container, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import type { RenderConfig } from '../config';
import { clamp } from '../core/MathUtils';

const MIN_RESOLUTION = 0.25;

/** What it needs of the renderer. */
export type BackdropTarget = Pick<Renderer, 'screen' | 'resolution'> & { render(options: { container: Container; target: RenderTexture }): void };

export class BackdropPass {
  /** Shows the painted backdrop; the bottom layer of the stage. */
  readonly view = new Sprite({ label: 'backdrop', texture: Texture.EMPTY });
  private readonly scene = new Container({ label: 'backdrop-scene' });
  private texture: RenderTexture | null = null;

  /** `layers`: back to front. They live here and not on the stage. */
  constructor(
    private readonly style: RenderConfig['display'],
    ...layers: Container[]
  ) {
    this.scene.addChild(...layers);
  }

  /** Paint this frame's backdrop; call it after the layers are up to date and before the stage is drawn. */
  render(renderer: BackdropTarget): void {
    const { width, height } = renderer.screen;
    if (!(width > 0 && height > 0)) return; // a window with no size (minimised)
    const resolution = renderer.resolution * clamp(this.style.backdropResolution, MIN_RESOLUTION, 1);
    if (!this.texture) {
      this.texture = RenderTexture.create({ width, height, resolution, antialias: false });
      this.view.texture = this.texture;
    } else {
      const { source } = this.texture;
      if (source.width !== width || source.height !== height || source.resolution !== resolution) this.texture.resize(width, height, resolution);
    }
    this.view.setSize(width, height);
    renderer.render({ container: this.scene, target: this.texture });
  }
}
