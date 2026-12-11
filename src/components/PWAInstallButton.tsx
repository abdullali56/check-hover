import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Download, Smartphone } from 'lucide-react';

interface PWAInstallButtonProps {
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ className }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[var(--theme-on-warning)] text-xs font-bold transition-all shadow-md cursor-pointer whitespace-nowrap ${className || ''}`}
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  // iOS Safari flow (beforeinstallprompt is not supported by WebKit)
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border border-amber-500/40 hover:border-amber-400 text-amber-400 hover:text-amber-300 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${className || ''}`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-[var(--theme-overlay)] backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[var(--theme-modal)] border-2 border-amber-500 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
              <h3 className="text-lg font-bold text-[var(--theme-text)] flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-amber-500" />
                Install on iPhone / iPad
              </h3>
              <div className="mt-4 space-y-3 text-sm text-[var(--theme-text-secondary)]">
                <p className="flex items-start gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500 flex items-center justify-center text-[10px] font-bold text-amber-400 mt-0.5">1</span>
                  <span>Tap the <strong>Share</strong> button (square with arrow) in the Safari toolbar.</span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500 flex items-center justify-center text-[10px] font-bold text-amber-400 mt-0.5">2</span>
                  <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                </p>
              </div>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] py-2.5 text-sm font-bold text-[var(--theme-text)] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
