import React from "react";
import { Clapperboard } from "lucide-react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("Movzen UI error:", error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main id="main-content" className="page-main">
        <div className="state-card error-state" role="alert">
          <span className="state-icon"><Clapperboard size={21} /></span>
          <h1>Something interrupted this page</h1>
          <p>Try reloading Movzen or head back to the home screen.</p>
          <div className="hero-actions">
            <button className="button button-primary" type="button" onClick={() => window.location.reload()}>Reload page</button>
            <a className="button button-glass" href="/">Return home</a>
          </div>
        </div>
      </main>
    );
  }
}
