import { create } from 'zustand';
import { loadClasses, saveClasses } from '../../core/schedule';
import type { ClassEntry, ParsedClass } from '../../core/schedule';
import { parseRoom } from '../../core/room';
import type { ParsedRoom } from '../../core/room';
import { getNavContext, useRouteStore } from '../../route/routeStore';
import { resolveBuildingCode } from '../../route/classResolve';
import type { WorldBuilding } from '../../world/worldData';

interface ClassesState {
  classes: ClassEntry[];
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (c: Omit<ClassEntry, 'id'>) => void;
  update: (c: ClassEntry) => void;
  remove: (id: string) => void;
  addParsed: (parsed: readonly ParsedClass[]) => void;
}

let counter = 0;
const newId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

export const useClassesStore = create<ClassesState>((set, get) => {
  const commit = (classes: ClassEntry[]) => {
    set({ classes });
    saveClasses(classes);
  };
  return {
    classes: loadClasses(),
    open: false,
    setOpen: (open) => set({ open }),
    add: (c) => commit([...get().classes, { ...c, id: newId() }]),
    update: (c) => commit(get().classes.map((x) => (x.id === c.id ? c : x))),
    remove: (id) => commit(get().classes.filter((x) => x.id !== id)),
    addParsed: (parsed) =>
      commit([...get().classes, ...parsed.map((p) => ({ ...p, id: newId() }))]),
  };
});

/** Parses a class location against the loaded campus (building is null until the world is ready). */
export function resolveLocation(location: string): ParsedRoom<WorldBuilding> {
  const c = getNavContext();
  return parseRoom(location, (code) => (c ? resolveBuildingCode(c, code) : null));
}

/** Routes to a class's building (rooms are inside; the usual best entrance). Returns false if unknown. */
export function goToClass(location: string): boolean {
  const p = resolveLocation(location);
  if (!p.building) return false;
  useRouteStore.getState().setDestination(p.building.id, p.room || undefined);
  useClassesStore.getState().setOpen(false);
  return true;
}
