/** Icon shapes as SVG path data in a 24 x 24 box, filled: one drawing for the HUD (DOM) and the world (Pixi). */
import type { BuffId } from '../config';

export type IconId = BuffId | 'hp' | 'stamina' | 'wind' | 'leech' | 'rest' | 'potion' | 'sound' | 'muted' | 'stick' | 'arrows' | 'vine' | 'jump' | 'dash' | 'pause';

export const ICONS: Readonly<Record<IconId, string>> = {
  hp: 'M12 21 C4 15 2 11 2 7.5 C2 4.5 4.3 2.5 7 2.5 C9 2.5 11 3.6 12 5.5 C13 3.6 15 2.5 17 2.5 C19.7 2.5 22 4.5 22 7.5 C22 11 20 15 12 21 Z',
  stamina: 'M3 21 C3 10 9 3 21 3 C21 15 14 20 6.5 18.5 L4.5 21 Z',
  wind: 'M2 8 L14 8 C16 8 17 6.8 17 5.5 C17 4 15.8 3 14.4 3 C13 3 12 4 12 5 L9.8 5 C9.8 2.6 11.8 1 14.4 1 C17.2 1 19.2 3 19.2 5.5 C19.2 8 17.2 10 14 10 L2 10 Z M2 13 L18 13 C20.4 13 22 14.8 22 17 C22 19.4 20.2 21 18 21 C15.8 21 14.2 19.6 14.2 17.6 L16.4 17.6 C16.4 18.4 17.1 19 18 19 C19 19 19.8 18.2 19.8 17 C19.8 15.8 19 15 18 15 L2 15 Z',
  amberShield: 'M12 2 L21 5.5 L21 12 C21 17.5 17 20.5 12 22.5 C7 20.5 3 17.5 3 12 L3 5.5 Z',
  dewFlask: 'M12 2 C16 8 19 11.5 19 15.5 C19 19.4 15.9 22.5 12 22.5 C8.1 22.5 5 19.4 5 15.5 C5 11.5 8 8 12 2 Z',
  longHook: 'M13.5 2 L17 2 L17 14 C17 18.4 14 21.5 10.2 21.5 C6.4 21.5 3.6 18.6 3.6 14.6 L1.5 14.6 L5.6 7.5 L9.7 14.6 L7.4 14.6 C7.4 16.6 8.5 17.9 10.2 17.9 C12.1 17.9 13.5 16.4 13.5 14 Z',
  featherLift: 'M21.5 2.5 C12 3 5 9 5 16 L2.5 21.5 L5 21.5 L7.2 18 C15 18 20.5 12 21.5 2.5 Z',
  lightningCharm: 'M13.5 1.5 L4 14 L11 14 L9.5 22.5 L20 9.5 L13 9.5 Z',
  leech: 'M3 14 C3 9 8 9 10 12 C12 15 15 15 16 11 C17 7 21.5 7 21.5 10.5 C21.5 17 15 20 11 17.4 C8 15.4 7.4 17.5 5.2 17.5 C4 17.5 3 16 3 14 Z',
  potion: 'M9 1 L15 1 L15 3.6 L9 3.6 Z M9.6 4.8 L9.6 8.7 C6.7 9.7 4.6 12.4 4.6 15.6 C4.6 19.7 7.9 23 12 23 C16.1 23 19.4 19.7 19.4 15.6 C19.4 12.4 17.3 9.7 14.4 8.7 L14.4 4.8 Z M10.8 12.2 L13.2 12.2 L13.2 14.6 L15.6 14.6 L15.6 17 L13.2 17 L13.2 19.4 L10.8 19.4 L10.8 17 L8.4 17 L8.4 14.6 L10.8 14.6 Z',
  sound: 'M2.5 9 L7 9 L12.5 4.5 L12.5 19.5 L7 15 L2.5 15 Z M15 8.2 C17.1 10.2 17.1 13.8 15 15.8 L16.4 17.2 C19.3 14.4 19.3 9.6 16.4 6.8 Z M18 5.2 C21.7 9 21.7 15 18 18.8 L19.4 20.2 C24 15.6 24 8.4 19.4 3.8 Z',
  muted: 'M2.5 9 L7 9 L12.5 4.5 L12.5 19.5 L7 15 L2.5 15 Z M15 9.9 L16.4 8.5 L18.5 10.6 L20.6 8.5 L22 9.9 L19.9 12 L22 14.1 L20.6 15.5 L18.5 13.4 L16.4 15.5 L15 14.1 L17.1 12 Z',
  rest: 'M12 2 L22 11 L19 11 L19 21 L14.5 21 L14.5 14.5 L9.5 14.5 L9.5 21 L5 21 L5 11 L2 11 Z',
  // Touch controls. A hole runs round the other way than its shape.
  stick: 'M12 2 C17.5 2 22 6.5 22 12 C22 17.5 17.5 22 12 22 C6.5 22 2 17.5 2 12 C2 6.5 6.5 2 12 2 Z M12 4.4 C7.8 4.4 4.4 7.8 4.4 12 C4.4 16.2 7.8 19.6 12 19.6 C16.2 19.6 19.6 16.2 19.6 12 C19.6 7.8 16.2 4.4 12 4.4 Z M12 8 C14.2 8 16 9.8 16 12 C16 14.2 14.2 16 12 16 C9.8 16 8 14.2 8 12 C8 9.8 9.8 8 12 8 Z',
  arrows: 'M12 1.8 L14.4 5 L9.6 5 Z M22.2 12 L19 14.4 L19 9.6 Z M12 22.2 L9.6 19 L14.4 19 Z M1.8 12 L5 9.6 L5 14.4 Z',
  vine: 'M12 1.5 C14.5 1.5 16.5 3.5 16.5 6 C16.5 8.1 15.1 9.8 13.2 10.3 C13.4 13 16.4 14 16.4 17.4 C16.4 19.8 15 21.8 12.8 22.8 L11.6 20.8 C13 20.1 13.9 18.9 13.9 17.4 C13.9 15 10.9 14 10.7 10.3 C8.9 9.8 7.5 8.1 7.5 6 C7.5 3.5 9.5 1.5 12 1.5 Z M12 4 C10.9 4 10 4.9 10 6 C10 7.1 10.9 8 12 8 C13.1 8 14 7.1 14 6 C14 4.9 13.1 4 12 4 Z',
  jump: 'M12 2.5 L21 12 L15.5 12 L15.5 21 L8.5 21 L8.5 12 L3 12 Z',
  dash: 'M2.5 4 L7 4 L13.5 12 L7 20 L2.5 20 L9 12 Z M10.5 4 L15 4 L21.5 12 L15 20 L10.5 20 L17 12 Z',
  pause: 'M5.5 3.5 L10 3.5 L10 20.5 L5.5 20.5 Z M14 3.5 L18.5 3.5 L18.5 20.5 L14 20.5 Z',
};

/** The icon as an inline SVG element for the DOM, in the text's colour. */
export function iconElement(id: IconId): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[id]);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}
