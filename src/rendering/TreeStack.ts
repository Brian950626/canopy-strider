/**
 * The tree as a stack of chunks, one TreeRenderer each (endless mode streams them; the classic
 * climb is a stack of one). A chunk is drawn once when it arrives and destroyed when it is
 * recycled, so streaming never redraws the whole tree. Only chunk 0 draws the swamp. Zoom,
 * hidden anchors and anchor visibility apply to every chunk, also ones drawn later.
 */
import { Container } from 'pixi.js';
import type { GroundConfig, RenderConfig } from '../config';
import type { TreeData } from '../world/TreeGenerator';
import type { TreePictureSource } from './TreePictures';
import { prepareCrowns, TreeRenderer, type PaletteAt } from './TreeRenderer';

export interface StackedChunk {
  index: number;
  tree: TreeData;
  /** The top of its tree: draw a crown there. Never for a chunk of an endless tree. */
  crown?: boolean;
}

interface Layer {
  tree: TreeData;
  renderer: TreeRenderer;
}

export class TreeStack {
  readonly view = new Container({ label: 'trees' });
  private readonly layers = new Map<number, Layer>();
  private zoom = 1;
  private hidden: ReadonlySet<number> = new Set();
  private anchorsVisible = true;

  /** Without `pictures` every chunk is drawn. */
  constructor(
    private readonly style: RenderConfig,
    private readonly pictures: TreePictureSource | null = null,
  ) {}

  /** Chunk indices drawn, bottom first. */
  get indices(): number[] {
    return [...this.layers.keys()].sort((a, b) => a - b);
  }

  treeOf(index: number): TreeData | undefined {
    return this.layers.get(index)?.tree;
  }

  /** Show exactly these chunks: draw the new ones, keep the rest, destroy those gone. */
  sync(chunks: readonly StackedChunk[], paletteAt: PaletteAt, ground: GroundConfig): void {
    const wanted = new Set(chunks.map((c) => c.index));
    for (const [index, layer] of this.layers) {
      if (wanted.has(index)) continue;
      layer.renderer.destroy();
      this.layers.delete(index);
    }
    for (const c of chunks) if (!this.layers.has(c.index)) this.add(c, paletteAt, ground);
    this.order();
  }

  /** Redraw every chunk (colours, style or a regenerated tree). */
  redraw(chunks: readonly StackedChunk[], paletteAt: PaletteAt, ground: GroundConfig): void {
    prepareCrowns(this.style);
    for (const layer of this.layers.values()) layer.renderer.destroy();
    this.layers.clear();
    this.sync(chunks, paletteAt, ground);
  }

  setZoom(zoom: number): void {
    this.zoom = zoom;
    for (const layer of this.layers.values()) layer.renderer.setZoom(zoom);
  }

  setHiddenAnchors(ids: ReadonlySet<number>): void {
    this.hidden = ids;
    for (const layer of this.layers.values()) layer.renderer.setHiddenAnchors(ids);
  }

  set showAnchors(visible: boolean) {
    this.anchorsVisible = visible;
    for (const layer of this.layers.values()) layer.renderer.showAnchors = visible;
  }

  private add(c: StackedChunk, paletteAt: PaletteAt, ground: GroundConfig): void {
    const renderer = new TreeRenderer(this.style, this.pictures);
    renderer.setZoom(this.zoom);
    renderer.setHiddenAnchors(this.hidden);
    renderer.showAnchors = this.anchorsVisible;
    renderer.draw(c.tree, paletteAt, ground, { ground: c.index === 0, crown: c.crown });
    this.layers.set(c.index, { tree: c.tree, renderer });
  }

  /** Children bottom chunk first, so a higher chunk's seam bars draw over the one below. */
  private order(): void {
    this.view.removeChildren();
    for (const index of this.indices) this.view.addChild(this.layers.get(index)!.renderer.view);
  }
}
