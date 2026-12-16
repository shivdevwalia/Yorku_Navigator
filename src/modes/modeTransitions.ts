/** Pure movement-mode state machine: walk, bike, fly (drone). */

export type GroundMode = 'walk' | 'bike';
export type Mode = GroundMode | 'fly';
export type ModeAction = 'toggleBike' | 'toggleFly' | 'dismount' | 'exitFly';

export interface ModeState {
  mode: Mode;
  /** The ground mode that `fly` returns to. */
  ground: GroundMode;
}

export function nextMode(s: ModeState, action: ModeAction): ModeState {
  switch (action) {
    case 'toggleBike':
      if (s.mode === 'bike') return { mode: 'walk', ground: 'walk' };
      return { mode: 'bike', ground: 'bike' }; // from walk, or from fly (lands on the bike)
    case 'toggleFly':
      if (s.mode === 'fly') return { mode: s.ground, ground: s.ground };
      return { mode: 'fly', ground: s.mode };
    case 'dismount':
      return s.mode === 'bike' ? { mode: 'walk', ground: 'walk' } : s;
    case 'exitFly':
      return s.mode === 'fly' ? { mode: s.ground, ground: s.ground } : s;
  }
}
