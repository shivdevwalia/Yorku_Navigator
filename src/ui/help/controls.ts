export interface ControlGroup {
  title: string;
  rows: [keys: string, what: string][];
}

/** Everything the app can do, for the help sheet. Keep in sync with the key handlers. */
export const KEYBOARD_CONTROLS: ControlGroup[] = [
  {
    title: 'Move',
    rows: [
      ['W A S D / arrows', 'Walk'],
      ['Shift', 'Run'],
      ['Space', 'Jump'],
      ['Drag · wheel', 'Look around · zoom'],
      ['B', 'Bike on / off'],
      ['V', 'Fly (drone) on / off'],
    ],
  },
  {
    title: 'Fly mode (V)',
    rows: [
      ['W A S D', 'Fly'],
      ['E / Space', 'Up'],
      ['Q / Ctrl', 'Down'],
      ['Drag', 'Look'],
      ['Shift', 'Faster'],
      ['Esc', 'Land'],
    ],
  },
  {
    title: 'Views',
    rows: [
      ['M', 'Big map'],
      ['O', 'Overview camera'],
      ['N', 'Mute / unmute'],
      ['F3', 'Performance stats'],
    ],
  },
  {
    title: 'Panels',
    rows: [
      ['/', 'Search'],
      ['C', 'My classes'],
      ['Q', 'Quests'],
      ['P', 'Progress'],
      ['? or H', 'This help'],
      ['Esc', 'Close a panel'],
    ],
  },
];

export const TOUCH_CONTROLS: ControlGroup[] = [
  {
    title: 'Move',
    rows: [
      ['Joystick', 'Walk (push far to run)'],
      ['Drag screen', 'Look around'],
      ['Jump button', 'Jump'],
      ['Pinch', 'Zoom'],
      ['🚲 Bike / 🛸 Fly', 'Bottom-centre buttons switch mode'],
      ['▲ ▼', 'Fly up / down (while flying)'],
    ],
  },
  {
    title: 'Map & panels',
    rows: [
      ['Minimap', 'Tap a building for its name'],
      ['Minimap buttons', 'Zoom, rotate, big map'],
      ['🔍 bar', 'Search and Go'],
      ['My classes · 🧭 · 🏆', 'Classes, quests, progress'],
      ['?', 'This help'],
    ],
  },
];
