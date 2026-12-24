/**
 * Whether a run was played by the shipped rules. Endless records stay in the browser for good,
 * so a run on gameplay numbers changed in the DevPanel must not set them, however long ago the
 * change was made. Compare a config's signature with that of a fresh createConfig().
 */
import type { GameConfig } from '../config';

/**
 * Every setting that makes a climb easier or harder, as text. Left out: what the player chooses
 * (seed, first tree, tide on or off), the camera, and looks, feel and sound.
 */
export function gameplaySignature(config: GameConfig): string {
  const { seed: _seed, archetype: _archetype, camera: _camera, endless, ...world } = config.world;
  const { feel: _feel, energyBar: _energyBar, ...abilities } = config.abilities;
  const { enabled: _enabled, ...tide } = endless.tide;
  return JSON.stringify([config.physics, config.weather, world, { ...endless, tide }, abilities, config.survival, config.hazards, config.buffs]);
}
