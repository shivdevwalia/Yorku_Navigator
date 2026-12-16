import { resolveSeason, seasonLook } from './season';
import type { Season, SeasonLook } from './season';

/**
 * The active season and shared shader uniforms. Materials reuse these uniform objects so a change
 * needs no per-material work. Mutable singleton (like `lightingState`).
 */
function initialSeason(): Season {
  try {
    return resolveSeason(window.location.search, new Date());
  } catch {
    return 'summer';
  }
}

export const seasonState: { season: Season; look: SeasonLook } = (() => {
  const season = initialSeason();
  return { season, look: seasonLook(season) };
})();

/** Uniform objects shared by the ground, building and tree shaders. */
export const seasonUniforms = {
  uSnow: { value: seasonState.look.snow },
  uLeaves: { value: seasonState.look.leaves },
  uFoliage: { value: [...seasonState.look.foliage] as [number, number, number] },
  uFoliageRecolor: { value: seasonState.look.foliageRecolor },
  uGrassTint: { value: [...seasonState.look.grass] as [number, number, number] },
};

export function setSeason(season: Season): void {
  seasonState.season = season;
  seasonState.look = seasonLook(season);
  seasonUniforms.uSnow.value = seasonState.look.snow;
  seasonUniforms.uLeaves.value = seasonState.look.leaves;
  seasonUniforms.uFoliage.value = [...seasonState.look.foliage] as [number, number, number];
  seasonUniforms.uFoliageRecolor.value = seasonState.look.foliageRecolor;
  seasonUniforms.uGrassTint.value = [...seasonState.look.grass] as [number, number, number];
}
