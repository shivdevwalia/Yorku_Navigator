import { addAfterEffect, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { create } from 'zustand';
import { modeSwitchUrl } from '../ui/settings/settings';
import { useSettingsStore } from '../ui/settings/settingsStore';
import { allBlack, CHECK_EVERY_S, feedBlack, sampleRow } from './blackFrame';
import { useQualityStore } from './quality';
import { useWorldStore } from './worldStore';

type Notice = 'lost' | 'stuck' | 'restored' | 'black-low' | 'black' | null;

const useNotice = create<{ notice: Notice }>(() => ({ notice: null }));
const show = (notice: Notice) => useNotice.setState({ notice });

/** How long (ms) to wait for the browser to restore a lost context before offering a reload. */
const RESTORE_WAIT_MS = 5000;

/**
 * Inside the Canvas. Two safety nets for a broken 3D view:
 *  - WebGL context loss (driver reset, GPU hang, too many contexts): shows a notice; if the browser
 *    restores the context the scene comes back by itself, otherwise the notice offers a reload, Low
 *    quality or the 2D map (QA UI-06).
 *  - Black-frame watchdog: every 2 s one row of canvas pixels is copied into a pixel-pack buffer and read
 *    back a frame or more later once a fence says the GPU is done, so it never stalls the pipeline.
 *    Pure black across the row three times in a row means the view is broken (QA PERF-01): High drops
 *    to Low (which has no post-fx), and if Low is black too the notice offers the 2D map.
 */
export function GraphicsGuard() {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    let timer = 0;
    const lost = () => {
      show('lost');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (useNotice.getState().notice === 'lost') show('stuck');
      }, RESTORE_WAIT_MS);
    };
    const restored = () => {
      window.clearTimeout(timer);
      show('restored');
      timer = window.setTimeout(() => {
        if (useNotice.getState().notice === 'restored') show(null);
      }, 3000);
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl]);

  useEffect(() => {
    const ctx = gl.getContext();
    if (typeof WebGL2RenderingContext === 'undefined' || !(ctx instanceof WebGL2RenderingContext))
      return; // WebGL1: no async readback; the context-loss notice still works
    const g = ctx;
    let out = new Uint8Array(0);
    const streak = { count: 0 };
    let pbo: WebGLBuffer | null = null;
    let fence: WebGLSync | null = null;
    let last = 0;
    let acted = false;

    const drop = () => {
      if (fence) g.deleteSync(fence);
      fence = null;
      if (pbo) g.deleteBuffer(pbo);
      pbo = null;
    };

    const onBlack = () => {
      if (acted) return;
      const q = useQualityStore.getState();
      if (q.quality === 'high') {
        q.setQuality('low', false);
        useQualityStore.setState({ autoNote: 'watchdog: black frames, switched to Low' });
        show('black-low');
        streak.count = 0;
      } else {
        acted = true;
        show('black');
      }
    };

    const unsubscribe = addAfterEffect((t) => {
      if (g.isContextLost()) {
        fence = null;
        pbo = null;
        return;
      }
      if (fence) {
        const status = g.clientWaitSync(fence, 0, 0);
        if (status === g.TIMEOUT_EXPIRED) return;
        g.deleteSync(fence);
        fence = null;
        if (status === g.WAIT_FAILED) return;
        g.bindBuffer(g.PIXEL_PACK_BUFFER, pbo);
        g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, out);
        g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
        if (feedBlack(streak, allBlack(out))) onBlack();
        return;
      }
      if (t - last < CHECK_EVERY_S * 1000) return;
      last = t;
      // Only judge the live game view: not behind the loading screen, not in a hidden tab.
      if (!useWorldStore.getState().rendered || document.visibilityState !== 'visible') return;
      const w = g.drawingBufferWidth;
      if (!pbo || out.length !== w * 4) {
        if (pbo) g.deleteBuffer(pbo);
        out = new Uint8Array(w * 4);
        pbo = g.createBuffer();
        g.bindBuffer(g.PIXEL_PACK_BUFFER, pbo);
        g.bufferData(g.PIXEL_PACK_BUFFER, out.byteLength, g.STREAM_READ);
        g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
      }
      gl.setRenderTarget(null); // read the canvas (keeps three's framebuffer cache in sync)
      g.bindBuffer(g.PIXEL_PACK_BUFFER, pbo);
      g.readPixels(0, sampleRow(g.drawingBufferHeight), w, 1, g.RGBA, g.UNSIGNED_BYTE, 0);
      g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
      fence = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    });
    return () => {
      unsubscribe();
      if (!g.isContextLost()) drop();
    };
  }, [gl]);

  return null;
}

const reload = () => window.location.reload();
const switchToLow = () => {
  useSettingsStore.getState().set('quality', 'low');
  reload();
};
const switchTo2d = () => {
  useSettingsStore.getState().set('plainMap', true);
  const { search, hash, pathname } = window.location;
  window.location.href = modeSwitchUrl(search, hash, pathname, '2d');
};

const TEXT: Record<Exclude<Notice, null>, string> = {
  lost: 'The graphics were reset by the browser. Trying to restore the 3D view…',
  stuck: 'The 3D view stopped (the browser reset the graphics).',
  restored: '3D view restored.',
  'black-low': 'The 3D view went black, so graphics were switched to Low quality.',
  black: 'The 3D view is not drawing on this device.',
};

/** DOM notice for `GraphicsGuard` (outside the Canvas). */
export function GraphicsNotice() {
  const notice = useNotice((s) => s.notice);
  if (!notice) return null;
  const offer = notice === 'stuck' || notice === 'black';
  return (
    <div className="gfx-notice" role="alert">
      <span>{TEXT[notice]}</span>
      {offer && (
        <>
          <button type="button" onClick={reload}>
            Reload
          </button>
          <button type="button" onClick={switchToLow}>
            Use Low quality
          </button>
          <button type="button" onClick={switchTo2d}>
            2D map
          </button>
        </>
      )}
      {notice === 'black-low' && (
        <button type="button" onClick={switchTo2d}>
          2D map
        </button>
      )}
      {notice !== 'lost' && (
        <button type="button" aria-label="Dismiss" onClick={() => show(null)}>
          ✕
        </button>
      )}
    </div>
  );
}
