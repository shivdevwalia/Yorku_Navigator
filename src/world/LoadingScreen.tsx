import { useWorldStore } from './worldStore';

/** Full-screen loading overlay: shown until the data is parsed and the first frame is drawn. */
export function LoadingScreen() {
  const status = useWorldStore((s) => s.status);
  const progress = useWorldStore((s) => s.progress);
  const label = useWorldStore((s) => s.label);
  const error = useWorldStore((s) => s.error);
  const rendered = useWorldStore((s) => s.rendered);
  const load = useWorldStore((s) => s.load);
  if (status === 'ready' && rendered) return null;
  const failed = status === 'error';
  const pct = status === 'ready' ? 100 : Math.round(progress * 100);
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-card">
        <div className="loading-title">YorkU Navigator</div>
        {failed ? (
          <>
            <div className="loading-error">Couldn’t load the campus: {error}</div>
            <button
              className="loading-retry"
              onClick={() => {
                useWorldStore.setState({ status: 'idle', error: null });
                void load();
              }}
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <div className="loading-bar">
              <div className="loading-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="loading-label">
              {status === 'ready' ? 'Building the world…' : label || 'Loading…'}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
