import React, { Component, ErrorInfo, ReactNode, lazy } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  );
}

function isDepMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Invalid hook call') ||
    /Cannot read properties of (?:null|undefined) \(reading '(?:useState|useEffect|useMemo|useCallback|useRef|useContext|useLayoutEffect|useReducer)'\)/.test(
      msg
    )
  );
}

const DEP_MISMATCH_RELOAD_KEY = 'dxb_ops_dep_reload_ts';

function tryGuardedReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(DEP_MISMATCH_RELOAD_KEY) || '0');
    if (last && now - last < 15000) {
      return false;
    }
    window.sessionStorage.setItem(DEP_MISMATCH_RELOAD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    window.location.reload();
    return true;
  }
}

/**
 * Wraps React.lazy with automatic retries on transient dynamic import network / Vite dev hiccups.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [300, 900];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === delays.length) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }

    throw lastError;
  });
}

interface ScopedToolErrorBoundaryProps {
  children: ReactNode;
  toolLabel?: string;
}

interface ScopedToolErrorBoundaryState {
  hasError: boolean;
  error?: Error;
  retryKey: number;
}

/**
 * Isolated error boundary for lazy tabs, modals, and floating workspace windows
 * so a single tool load hiccup never crashes the live flight operations dashboard.
 */
export class ScopedToolErrorBoundary extends Component<
  ScopedToolErrorBoundaryProps,
  ScopedToolErrorBoundaryState
> {
  public state: ScopedToolErrorBoundaryState = {
    hasError: false,
    retryKey: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<ScopedToolErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`[ScopedToolErrorBoundary:${this.props.toolLabel || 'Tool'}]`, error, errorInfo);
    if (isDepMismatchError(error) || isChunkLoadError(error)) {
      tryGuardedReload();
    }
  }

  private handleRetry = () => {
    if (isDepMismatchError(this.state.error) || isChunkLoadError(this.state.error)) {
      window.location.reload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      error: undefined,
      retryKey: prev.retryKey + 1,
    }));
  };

  public render() {
    if (this.state.hasError) {
      const needsSyncReload =
        isDepMismatchError(this.state.error) || isChunkLoadError(this.state.error);
      return (
        <div className="flex flex-col items-center justify-center p-6 text-center min-h-[220px] bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-xl m-2 space-y-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm font-bold text-[var(--theme-text)]">
              {needsSyncReload
                ? 'Workspace modules updated — reload required'
                : this.props.toolLabel
                  ? `${this.props.toolLabel} failed to load`
                  : 'Workspace panel failed to load'}
            </h3>
            <p className="text-xs font-mono text-[var(--theme-text-secondary)] break-words">
              {needsSyncReload
                ? 'A newer module bundle was served by the app server. Reload to sync the interface.'
                : this.state.error?.message || 'Module could not be fetched.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {needsSyncReload ? 'Reload & Sync' : 'Retry'}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-2 rounded-lg bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] text-[var(--theme-text)] font-semibold text-xs transition-colors cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}
