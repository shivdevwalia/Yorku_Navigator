import { useEffect, useMemo, useState } from 'react';
import { ACHIEVEMENTS } from '../../game/achievements';
import { TOAST_MS, useGameStore } from '../../game/gameStore';
import type { Toast } from '../../game/gameStore';
import { completion } from '../../game/progress';
import { QUESTS, questById } from '../../game/quests';
import { useIntroStore } from '../../intro/introState';
import { GameDriver } from './GameDriver';
import { useModeStore } from '../../modes/modeStore';
import { useRouteStore } from '../../route/routeStore';
import { useClassesStore } from '../classes/classesStore';
import { useHelpStore } from '../help/helpStore';
import { useSettingsStore } from '../settings/settingsStore';
import { clearQuestRoute, routeTo } from './routeTo';
import './game.css';

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

/** One toast; its own timer starts when it is shown and removes it for good (GAME-06). */
function ToastItem({ t, dismiss }: { t: Toast; dismiss: (id: number) => void }) {
  useEffect(() => {
    const id = window.setTimeout(() => dismiss(t.id), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [t.id, dismiss]);
  return (
    <div className="game-toast" onClick={() => dismiss(t.id)}>
      <span className="game-toast-icon">{t.icon}</span>
      <span>
        <b>{t.title}</b>
        <br />
        <span className="game-toast-text">{t.text}</span>
      </span>
    </div>
  );
}

/**
 * Toasts sit at the top (under the icons on desktop, under the search bar on phones), never over
 * the character, and wait while a panel, the big map or the destination card is open (GAME-07).
 */
function Toasts() {
  const toasts = useGameStore((s) => s.toasts);
  const dismiss = useGameStore((s) => s.dismissToast);
  const gamePanel = useGameStore((s) => s.panel !== 'none');
  const blocked = useGameStore((s) => Object.keys(s.toastBlockers).length > 0);
  const classes = useClassesStore((s) => s.open);
  const help = useHelpStore((s) => s.panel !== 'none');
  const settings = useSettingsStore((s) => s.open);
  const card = useRouteStore((s) => !!s.destination && !s.started && s.status !== 'arrived');
  const navigating = useRouteStore((s) => s.started && !!s.destination);
  if (gamePanel || blocked || classes || help || settings || card) return null;
  return (
    <div className={`game-toasts${navigating ? ' below-hud' : ''}`} aria-live="polite">
      {toasts.map((t) => (
        <ToastItem key={t.id} t={t} dismiss={dismiss} />
      ))}
    </div>
  );
}

function QuestsPanel() {
  const save = useGameStore((s) => s.save);
  const begin = useGameStore((s) => s.beginQuest);
  const abandon = useGameStore((s) => s.abandonQuest);
  const route = useGameStore((s) => s.routeQuest);
  const close = useGameStore((s) => s.setPanel);
  const active = save.activeQuest;
  return (
    <div className="game-panel" role="dialog" aria-modal="true" aria-label="Quests">
      <div className="game-head">
        <h2>Quests</h2>
        <button className="game-x" onClick={() => close('none')} aria-label="Close">
          ✕
        </button>
      </div>
      {QUESTS.map((q) => {
        const done = save.questsDone.includes(q.id);
        const isActive = active?.id === q.id;
        const step = isActive ? q.steps[active.step] : null;
        return (
          <div key={q.id} className={`game-quest${isActive ? ' on' : ''}${done ? ' done' : ''}`}>
            <div className="game-quest-title">
              {done ? '✅ ' : isActive ? '➡️ ' : ''}
              {q.title}
            </div>
            <div className="game-sub">{step ? step.text : q.blurb}</div>
            {q.steps.length > 1 && (
              <div className="game-sub">
                Step {isActive ? active.step + 1 : done ? q.steps.length : 0} / {q.steps.length}
              </div>
            )}
            <div className="game-row">
              {isActive ? (
                <>
                  <button
                    className="game-btn"
                    onClick={() => {
                      // Close the panel so the route and its card are visible (GAME-04).
                      route(routeTo);
                      close('none');
                    }}
                  >
                    Route me there
                  </button>
                  <button
                    className="game-btn ghost"
                    onClick={() => {
                      abandon();
                      clearQuestRoute(); // GAME-05
                    }}
                  >
                    Stop
                  </button>
                </>
              ) : (
                <button className="game-btn" onClick={() => begin(q.id, routeTo)}>
                  {done ? 'Do it again' : 'Start quest'}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ProgressPanel() {
  const save = useGameStore((s) => s.save);
  const buildings = useGameStore((s) => s.buildings);
  const tokens = useGameStore((s) => s.collectibles);
  const reset = useGameStore((s) => s.reset);
  const close = useGameStore((s) => s.setPanel);
  const [confirm, setConfirm] = useState(false);
  const c = useMemo(
    () => completion(save, buildings, tokens.length),
    [save, buildings, tokens.length],
  );
  const unlocked = ACHIEVEMENTS.filter((a) => save.achievements[a.id] !== undefined).length;
  return (
    <div className="game-panel" role="dialog" aria-modal="true" aria-label="Progress">
      <div className="game-head">
        <h2>Progress</h2>
        <button className="game-x" onClick={() => close('none')} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="game-pct">
        <b>{c.percent}%</b> of campus explored
        <div className="game-bar">
          <div style={{ width: `${c.percent}%` }} />
        </div>
      </div>
      <div className="game-stats">
        <div>
          <b>{(save.distance / 1000).toFixed(2)} km</b>
          <span>walked</span>
        </div>
        <div>
          <b>
            {c.buildings.visited}/{c.buildings.total}
          </b>
          <span>buildings</span>
        </div>
        <div>
          <b>
            {c.collectibles.collected}/{c.collectibles.total}
          </b>
          <span>tokens</span>
        </div>
        <div>
          <b>
            {c.quests.done}/{c.quests.total}
          </b>
          <span>quests</span>
        </div>
      </div>
      <h3>
        Achievements ({unlocked}/{ACHIEVEMENTS.length})
      </h3>
      <div className="game-grid">
        {ACHIEVEMENTS.map((a) => {
          const on = save.achievements[a.id] !== undefined;
          return (
            <div key={a.id} className={`game-ach${on ? ' on' : ''}`} title={a.description}>
              <div className="game-ach-icon">{on ? a.icon : '🔒'}</div>
              <b>{a.title}</b>
              <span>{a.description}</span>
            </div>
          );
        })}
      </div>
      <div className="game-row">
        {confirm ? (
          <>
            <span className="game-sub">Erase all progress?</span>
            <button
              className="game-btn danger"
              onClick={() => {
                reset();
                setConfirm(false);
              }}
            >
              Yes, reset
            </button>
            <button className="game-btn ghost" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button className="game-btn ghost" onClick={() => setConfirm(true)}>
            Reset progress
          </button>
        )}
      </div>
    </div>
  );
}

/** Game layer UI: buttons (left, under My classes), Q / P panels, toasts, and the headless driver. */
export function GameUI() {
  const enabled = useGameStore((s) => s.enabled);
  const panel = useGameStore((s) => s.panel);
  const toggle = useGameStore((s) => s.togglePanel);
  const setPanel = useGameStore((s) => s.setPanel);
  const active = useGameStore((s) => s.save.activeQuest);
  const introOn = useIntroStore((s) => s.phase !== 'off' && s.phase !== 'done');

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return;
      // Q is "descend" in fly mode, so the quest panel key is ignored there.
      if (e.code === 'KeyQ') {
        if (useModeStore.getState().mode !== 'fly') toggle('quests');
      } else if (e.code === 'KeyP') toggle('progress');
      else if (e.code === 'Escape') setPanel('none');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, toggle, setPanel]);

  if (!enabled) return null;
  const quest = active ? questById(active.id) : undefined;
  return (
    <>
      <GameDriver />
      {!introOn && (
        <>
          <div className="game-fabs">
            <button
              className="game-fab"
              onClick={() => toggle('quests')}
              aria-label="Quests (Q)"
              title="Quests (Q)"
            >
              🧭<span> Quests</span>
            </button>
            <button
              className="game-fab"
              onClick={() => toggle('progress')}
              aria-label="Progress (P)"
              title="Progress (P)"
            >
              🏆<span> Progress</span>
            </button>
          </div>
          {quest && panel === 'none' && (
            <div className="game-chip">🧭 {quest.steps[active!.step]?.text ?? quest.title}</div>
          )}
          {panel === 'quests' && <QuestsPanel />}
          {panel === 'progress' && <ProgressPanel />}
          <Toasts />
        </>
      )}
    </>
  );
}
