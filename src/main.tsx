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
