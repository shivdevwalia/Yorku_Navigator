import { matches } from './catalog';
import type { BuildingMatcher } from './catalog';
import type { GameSave } from './save';
import type { GameBuilding } from './types';

export interface QuestStep {
  text: string;
  match: BuildingMatcher;
}

export interface QuestDef {
  id: string;
  title: string;
  blurb: string;
  steps: QuestStep[];
}

export const QUESTS: readonly QuestDef[] = [
  {
    id: 'registrar',
    title: "Find the Registrar's Office",
    blurb: 'Enrolment, transcripts and forms are at the Bennett Centre for Student Services.',
    steps: [
      { text: 'Walk to the Bennett Centre for Student Services', match: { codes: ['BCSS'] } },
    ],
  },
  {
    id: 'coffee',
    title: 'Get coffee at York Lanes',
    blurb: 'The campus mall is where the cafés are.',
    steps: [{ text: 'Walk into York Lanes', match: { codes: ['YL'] } }],
  },
  {
    id: 'library',
    title: 'Visit the library',
    blurb: 'Scott is the main library; Steacie is the science one.',
    steps: [
      { text: 'Visit Scott Library', match: { codes: ['SCL'] } },
      { text: 'Then visit Steacie Library', match: { codes: ['STL'] } },
    ],
  },
  {
    id: 'subway',
    title: 'Catch the subway',
    blurb: 'The Line 1 station is on the east side of campus.',
    steps: [{ text: 'Go to York University station', match: { name: '^York University$' } }],
  },
  {
    id: 'lecture-hall',
    title: 'Find your first lecture hall',
    blurb: 'Curtis Lecture Halls (CLH) host many first-year classes.',
    steps: [{ text: 'Find Curtis Lecture Halls', match: { codes: ['CLH'] } }],
  },
];

export function questById(id: string, defs: readonly QuestDef[] = QUESTS): QuestDef | undefined {
  return defs.find((q) => q.id === id);
}

/** Start (or restart) a quest at its first step. */
export function startQuest(
  save: GameSave,
  id: string,
  defs: readonly QuestDef[] = QUESTS,
): GameSave {
  if (!questById(id, defs)) return save;
  return { ...save, activeQuest: { id, step: 0 } };
}

export function stopQuest(save: GameSave): GameSave {
  return { ...save, activeQuest: null };
}

export interface QuestEvent {
  type: 'step' | 'quest';
  quest: QuestDef;
  /** Index of the step just finished. */
  step: number;
}

/**
 * Applies a building visit to the active quest. Finishing a step moves to the next one; finishing
 * the last step completes the quest.
 */
export function applyVisit(
  save: GameSave,
  building: GameBuilding,
  defs: readonly QuestDef[] = QUESTS,
): { save: GameSave; event: QuestEvent | null } {
  const aq = save.activeQuest;
  const quest = aq ? questById(aq.id, defs) : undefined;
  if (!aq || !quest) return { save, event: null };
  const step = quest.steps[aq.step];
  if (!step || !matches(building, step.match)) return { save, event: null };
  if (aq.step + 1 < quest.steps.length) {
    return {
      save: { ...save, activeQuest: { id: aq.id, step: aq.step + 1 } },
      event: { type: 'step', quest, step: aq.step },
    };
  }
  const questsDone = save.questsDone.includes(quest.id)
    ? save.questsDone
    : [...save.questsDone, quest.id];
  return {
    save: { ...save, questsDone, activeQuest: null },
    event: { type: 'quest', quest, step: aq.step },
  };
}

/** The building to route to for a step: the match with the most entrances. */
export function stepTarget(
  buildings: readonly GameBuilding[],
  step: QuestStep,
): GameBuilding | null {
  let best: GameBuilding | null = null;
  for (const b of buildings) {
    if (!matches(b, step.match) || b.entrances.length === 0) continue;
    if (!best || b.entrances.length > best.entrances.length) best = b;
  }
  return best;
}
