/** Selectable characters (Kenney "Mini Characters", CC0). See public/models/characters/LICENSES.md. */

export interface CharacterInfo {
  id: string;
  name: string;
  file: string;
  /** Colour used for the picker swatch. */
  color: string;
}

export const CHARACTERS: readonly CharacterInfo[] = [
  { id: 'maya', name: 'Maya', file: 'character-female-a.glb', color: '#e8728a' },
  { id: 'alex', name: 'Alex', file: 'character-male-a.glb', color: '#4a90d9' },
  { id: 'bolt', name: 'Bolt', file: 'character-robot.glb', color: '#9aa5b1' },
  { id: 'knight', name: 'Knight', file: 'character-knight.glb', color: '#d9a441' },
];

export const DEFAULT_CHARACTER_ID = 'maya';

export function characterUrl(info: CharacterInfo): string {
  return `${import.meta.env.BASE_URL}models/characters/${info.file}`;
}

export function isCharacterId(id: unknown): id is string {
  return typeof id === 'string' && CHARACTERS.some((c) => c.id === id);
}

/** Height (m) the Kenney mini characters are scaled up to (their models are ~0.67 m tall). */
export const CHARACTER_HEIGHT = 1.75;
export const CHARACTER_MODEL_HEIGHT = 0.67;
export const CHARACTER_SCALE = CHARACTER_HEIGHT / CHARACTER_MODEL_HEIGHT;

let prefetched = false;
/** Warms the HTTP cache with the other characters (called when the picker opens), so switching is instant. */
export function prefetchCharacters(): void {
  if (prefetched || typeof fetch !== 'function') return;
  prefetched = true;
  for (const c of CHARACTERS) void fetch(characterUrl(c)).catch(() => undefined);
}

/**
 * Starts downloading the chosen character's GLB right away (a `preload` hint), in parallel with the campus
 * data and the 3D chunk, instead of after the scene mounts. three's loader reuses the in-flight request.
 */
export function preloadChosenCharacter(id: string): void {
  if (typeof document === 'undefined') return;
  const info = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'fetch';
  link.crossOrigin = 'anonymous';
  link.href = characterUrl(info);
  document.head.appendChild(link);
}
