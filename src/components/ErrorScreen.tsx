import { Component } from 'react';
import type { ReactNode } from 'react';

/** If something breaks, say so and offer the one thing that usually helps. */
export class ErrorScreen extends Component<{ children: ReactNode; /** What to show instead of the whole-page message. */ fallback?: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  render() {
    if (!this.state.broken) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <main className="welcome">
        <h1>Something went wrong.</h1>
        <p>Nothing you shared is lost. Opening the page again usually fixes it.</p>
        <button type="button" className="big wide" onClick={() => location.reload()}>
          Open it again
        </button>
      </main>
    );
  }
}
