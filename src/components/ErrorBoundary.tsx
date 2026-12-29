import React, { Component, ErrorInfo, ReactNode } from 'react';
import { isDynamicImportError, isStaleReactHookError } from '../utils/lazyWithRetry';

interface Props {
  children?: ReactNode;
  inline?: boolean;
  label?: string;
  resetKey?: string;
  onGoHome?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

const CHUNK_RELOAD_KEY = 'wingi_chunk_reload_ts';

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error caught by ErrorBoundary:', error, errorInfo);
    if (typeof window !== 'undefined' && (isDynamicImportError(error) || isStaleReactHookError(error))) {
      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        const now = Date.now();
        if (!lastReload || now - lastReload > 12000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
          window.location.reload();
        }
      } catch (_) {}
    }
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.inline) {
        return (
          <div className="min-h-[340px] flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm text-center space-y-4">
              <div className="w-12 h-12 bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto text-lg font-black">
                !
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {this.props.label ? `${this.props.label} hit an issue` : 'This view hit an issue'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  The rest of Wingi Connect is unaffected. Tap Retry to reopen this view.
                </p>
              </div>
              {this.state.error?.message && (
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-left font-mono text-[11px] text-rose-600 dark:text-rose-400 overflow-x-auto max-h-24">
                  {this.state.error.message}
                </div>
              )}
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isStaleReactHookError(this.state.error) || isDynamicImportError(this.state.error)) {
                      window.location.reload();
                      return;
                    }
                    this.setState({ hasError: false, error: null });
                  }}
                  className="px-4 py-2 bg-[#0e9aa1] hover:bg-[#0b8187] text-white font-bold text-xs rounded-xl transition cursor-pointer active:scale-95"
                >
                  {isStaleReactHookError(this.state.error) || isDynamicImportError(this.state.error)
                    ? 'Reload App'
                    : 'Retry'}
                </button>
                {this.props.onGoHome && (
                  <button
                    type="button"
                    onClick={() => {
                      this.setState({ hasError: false, error: null });
                      this.props.onGoHome?.();
                    }}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
                  >
                    Back to Home
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      }

      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl text-center space-y-6">
            <div className="w-16 h-16 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-2xl flex items-center justify-center mx-auto text-2xl font-black">
              W
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold tracking-tight text-white">
                Application Recovered
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                An unexpected interface issue was encountered. Click below to reload Wingi Connect.
              </p>
            </div>
            {this.state.error?.message && (
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl text-left font-mono text-[11px] text-amber-400 overflow-x-auto max-h-32">
                {this.state.error.message}
              </div>
            )}
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer active:scale-95 shadow-lg"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;

