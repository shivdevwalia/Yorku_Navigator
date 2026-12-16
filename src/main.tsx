import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { decideMode } from './ui/settings/settings';
import { loadSettings } from './ui/settings/settings';
import { initSettings } from './ui/settings/settingsStore';
import './index.css';
import './ui/settings/settings.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

let plainMap = false;
try {
  plainMap = loadSettings(window.localStorage).plainMap;
} catch {
  // storage blocked: default to 3D
}
// Likely 3D (the usual case): start the 3D scene chunk and the campus data in parallel with the app chunk, before
// the WebGL probe below (creating a context can take hundreds of ms on slow GPUs). `load()` is idempotent, so the
// App's own call is then a no-op. A visitor who ends up in 2D mode (no WebGL) wastes this one download.
if (!plainMap && !/[?&]mode=2d(?![\w])/.test(window.location.search)) {
  void import('./world/GameCanvas');
  void import('./world/worldStore').then((m) => m.useWorldStore.getState().load());
}
const decision = decideMode({ search: window.location.search, plainMap, webgl: hasWebGL() });
initSettings();
document.documentElement.dataset.appMode = decision.mode;

// Each app is its own chunk: 2D mode never downloads three.js.
const load = decision.mode === '2d' ? import('./map2d/Map2DApp') : import('./App');
void load.then((m) => {
  const Component = 'Map2DApp' in m ? m.Map2DApp : m.App;
  createRoot(root).render(
    <StrictMode>
      <Component />
    </StrictMode>,
  );
});
