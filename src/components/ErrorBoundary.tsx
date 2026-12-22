import React from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  override componentDidCatch(error: Error) {
    // Log clean diagnostic summary in development only; never expose stack traces to users
    if (process.env.NODE_ENV !== 'production') {
      console.error('[UI ErrorBoundary]', error.message);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="container page-section">
          <div className="error-page card stack-md" role="alert">
            <div className="row-wrap">
              <AlertTriangle size={24} className="badge-text-danger" />
              <h1 className="page-title">Something went wrong</h1>
            </div>
            <p className="text-sm text-muted prose-copy">
              {this.state.message} Your data is safe. You can reload the page or return to the AL-Sadie catalogue.
            </p>
            <div className="row-wrap">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn btn-primary"
              >
                <RefreshCw size={16} />
                <span>Reload Page</span>
              </button>
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  this.setState({ hasError: false, message: '' });
                  window.location.assign('/');
                }}
                className="btn btn-outline"
              >
                <Home size={16} />
                <span>Back to Shop</span>
              </a>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
