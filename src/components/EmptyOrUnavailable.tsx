import React from 'react';
import { AlertCircle, WifiOff, RefreshCw } from 'lucide-react';

interface EmptyOrUnavailableProps {
  mode: 'unavailable' | 'empty';
  message?: string;
  onRetry?: () => void;
}

export const EmptyOrUnavailable: React.FC<EmptyOrUnavailableProps> = ({
  mode,
  message,
  onRetry,
}) => {
  const isUnavailable = mode === 'unavailable';

  return (
    <div className="flight-card-container flex flex-col items-center justify-center p-8 sm:p-12 text-center bg-[var(--theme-card)]/40 rounded-xl border border-[var(--theme-border)]/80 shadow-lg my-4">
      <div className="w-12 h-12 rounded-full bg-[var(--theme-card-secondary)]/80 flex items-center justify-center text-[var(--theme-text-secondary)] mb-4 border border-[var(--theme-border)]/60">
        {isUnavailable ? (
          <WifiOff className="w-6 h-6 text-rose-400" />
        ) : (
          <AlertCircle className="w-6 h-6 text-amber-400" />
        )}
      </div>

      <h3 className="text-base sm:text-lg font-bold text-[var(--theme-text)] tracking-tight font-sans">
        {isUnavailable ? 'Live Feed Unavailable' : 'No Live Flights Available'}
      </h3>

      <p className="mt-1 text-xs sm:text-sm text-[var(--theme-text-secondary)] max-w-md">
        {message ||
          (isUnavailable
            ? 'Unable to connect to the Dubai International Airport (DXB) live flight operations feed.'
            : 'No live flight records match the active airline, terminal, or search filters.')}
      </p>

      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-[var(--theme-text)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border border-[var(--theme-border)] rounded-lg transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Reconnect Live Feed
        </button>
      )}
    </div>
  );
};
