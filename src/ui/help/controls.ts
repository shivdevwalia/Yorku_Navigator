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
    title: 'Bike (B)',
    rows: [
      ['W / ↑', 'Pedal'],
      ['S / ↓', 'Brake, then reverse'],
      ['A D / ← →', 'Steer'],
      ['Shift', 'Boost'],
    ],
  },
  {
    title: 'Fly mode (V)',
    rows: [
      ['W / ↑', 'Fly forward (level, the way you look)'],
      ['S / ↓', 'Fly back'],
      ['A D / ← →', 'Fly left / right'],
      ['Space / E', 'Up'],
      ['Q', 'Down'],
      ['Shift', 'Faster'],
      ['Drag', 'Look around'],
      ['Wheel', 'Forward / back along the view'],
      ['V / Esc', 'Land'],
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
      [',', 'Settings'],
      ['? or H', 'This help (press again to close)'],
      ['Esc', 'Close a panel'],
      ['Tab', 'Move between buttons'],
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
      ['🚲 Bike / 🛸 Fly', 'Mode buttons at the bottom of the screen'],
      ['▲ ▼', 'Fly up / down (while flying)'],
      ['Pinch (flying)', 'Fly forward / back'],
      ['Pull joystick back (bike)', 'Brake, then reverse'],
    ],
  },
  {
    title: 'Map & panels',
    rows: [
      ['Minimap', 'Tap a building for its name'],
      ['Minimap buttons', 'Zoom, rotate, big map'],
      ['🔍 bar', 'Search and Go'],
      ['My classes · 🧭 · 🏆', 'Classes, quests, progress'],
      ['⚙', 'Settings (text size, contrast, quality)'],
      ['?', 'This help'],
      ['Tap outside a sheet', 'Close it'],
    ],
  },
];
