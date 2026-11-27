export function ComingSoon({ title, phase, what }: { title: string; phase: string; what: string }) {
  return (
    <div className="screen-inner">
      <div className="header-row">
        <h1>{title}</h1>
      </div>
      <div className="card">
        <p>
          <strong className="pink">Coming in {phase}.</strong>
        </p>
        <p className="muted" style={{ marginBottom: 0 }}>
          {what}
        </p>
      </div>
    </div>
  )
}
