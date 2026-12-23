/** Per-channel product of two 0xRRGGBB colours: what a Pixi tint makes of a picture's colour. */
export function multiplyColor(a: number, b: number): number {
  const channel = (shift: number) => Math.round((((a >> shift) & 0xff) * ((b >> shift) & 0xff)) / 255) << shift;
  return channel(16) | channel(8) | channel(0);
}

/** WCAG 2 contrast of two 0xRRGGBB colours: 1 (the same) to 21 (black on white). */
export function contrastRatio(a: number, b: number): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: number): number {
  const linear = (shift: number) => {
    const c = ((color >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0);
}
