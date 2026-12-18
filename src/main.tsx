import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { decideMode, loadSettings } from './ui/settings/settings';
import { initSettings } from './ui/settings/settingsStore';
import './index.css';
import './ui/settings/settings.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    // Free the probe context right away (browsers cap the number of live WebGL contexts).
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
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
// Decide 2D/3D first (the WebGL probe), and only then start the 3D scene chunk and the campus data, in
// parallel with the app chunk. A device without WebGL then never downloads three.js / R3F / the scene
// (QA MAP-05). `load()` is idempotent, so the App's own call is a no-op.
const decision = decideMode({ search: window.location.search, plainMap, webgl: hasWebGL() });
if (decision.mode === '3d') {
  void import('./world/GameCanvas');
  void import('./world/worldStore').then((m) => m.useWorldStore.getState().load());
}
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
