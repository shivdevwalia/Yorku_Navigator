import './world.css';
import { useWorldStore } from './worldStore';

export function LoadingScreen() {
  const status = useWorldStore((s) => s.status);
  const progress = useWorldStore((s) => s.progress);
  const label = useWorldStore((s) => s.label);
  const error = useWorldStore((s) => s.error);
  const rendered = useWorldStore((s) => s.rendered);
  const load = useWorldStore((s) => s.load);
  const done = rendered && status === 'ready';
  return (
    <div className={`loading${done ? ' done' : ''}`} role="status" aria-live="polite">
      <h1>YorkU Navigator</h1>
      {status === 'error' ? (
        <>
          <div className="error">Couldn’t load the campus: {error}</div>
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </>
      ) : (
        <>
          <div className="bar">
            <div
              style={{ width: `${Math.round((status === 'ready' ? 1 : progress * 0.9) * 100)}%` }}
            />
          </div>
          <div className="label">{status === 'ready' ? 'Building the campus…' : label}</div>
        </>
      )}
    </div>
  );
}
