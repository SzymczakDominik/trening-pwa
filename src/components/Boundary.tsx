import { Component, type ReactNode } from 'react';

/** Awaria jednego ekranu nie może zabrać ze sobą całej aplikacji ani trwającego treningu. */
export class Boundary extends Component<{ children: ReactNode; onBack?: () => void }, { err?: Error }> {
  state: { err?: Error } = {};
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    const { err } = this.state; const { children, onBack } = this.props;
    if (!err) return children;
    return (
      <div className="screen">
        <div className="card mt24">
          <div className="bold">Nie udało się otworzyć tego ekranu</div>
          <p className="small muted mt8">Zapisane dane i trwający trening są bezpieczne. Wróć i spróbuj ponownie.</p>
          <p className="xs muted mt8">{String(err.message).slice(0, 160)}</p>
          {onBack && <button className="btn block mt12" onClick={onBack}>Wróć</button>}
          <button className="btn ghost block mt8" onClick={() => location.reload()}>Uruchom aplikację ponownie</button>
        </div>
      </div>
    );
  }
}
