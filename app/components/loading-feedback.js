export function LoadingScreen({label='Getting things ready…'}) {
  return <div className="oge-loading-screen" role="status" aria-live="polite">
    <span className="oge-artwork-mark oge-loading-logo" aria-hidden="true" />
    <strong>{label}</strong><span className="oge-loading-track" aria-hidden="true"><i /></span>
    <small>OgeNotes</small>
  </div>;
}
export function ActionLoading({active,label='Working…',detail=''}) {
  if (!active) return null;
  return <div className="oge-action-loading" role="status" aria-live="polite">
    <span className="oge-loading-spinner" aria-hidden="true" />
    <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
  </div>;
}
