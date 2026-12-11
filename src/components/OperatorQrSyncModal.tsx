import React, { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { ChatUser, UserStatus } from '../types/chat';
import {
  QrCode,
  X,
  Copy,
  Check,
  Monitor,
  KeyRound,
  AlertCircle,
  Link,
} from 'lucide-react';

interface OperatorQrSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: ChatUser | null;
  onSyncProfile: (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
  }) => void;
  initialMode?: 'generate' | 'scan' | 'link';
}

export const OperatorQrSyncModal: React.FC<OperatorQrSyncModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onSyncProfile,
  initialMode = 'generate',
}) => {
  const [activeTab, setActiveTab] = useState<'generate' | 'link'>(
    initialMode === 'scan' ? 'link' : (initialMode as 'generate' | 'link')
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [syncUrl, setSyncUrl] = useState<string>('');
  const [pinCode, setPinCode] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [manualLinkInput, setManualLinkInput] = useState<string>('');
  const [pinInput, setPinInput] = useState<string>('');
  const [isPinSubmitting, setIsPinSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scannedSuccess, setScannedSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialMode === 'scan' ? 'link' : (initialMode as 'generate' | 'link'));
      setErrorMsg(null);
      setScannedSuccess(null);
    }
  }, [isOpen, initialMode]);

  // Generate QR Code & Quick Sync PIN
  useEffect(() => {
    if (!isOpen || !currentUser || !currentUser.name) return;

    const baseUrl = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
    const params = new URLSearchParams({
      sync_operator: '1',
      id: currentUser.id || '',
      name: currentUser.name || '',
      role: currentUser.role || '',
      station: currentUser.station || '',
      status: currentUser.status || 'online',
      color: currentUser.color || '#10b981',
    });

    const fullSyncUrl = `${baseUrl}?${params.toString()}`;
    setSyncUrl(fullSyncUrl);

    QRCode.toDataURL(fullSyncUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#020617',
        light: '#ffffff',
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch((err) => console.error('QR Generation Error:', err));

    // Request server 6-digit PIN code
    fetch('/api/sync-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: {
          name: currentUser.name,
          role: currentUser.role,
          station: currentUser.station,
          status: currentUser.status,
          color: currentUser.color,
        },
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.code) {
          setPinCode(data.code);
        }
      })
      .catch(() => {});
  }, [
    isOpen,
    currentUser?.id,
    currentUser?.name,
    currentUser?.role,
    currentUser?.station,
    currentUser?.status,
    currentUser?.color,
  ]);

  const handleDecodedQrText = (text: string) => {
    try {
      let targetUrl = text.trim();
      if (!targetUrl.includes('sync_operator') && !targetUrl.includes('name=')) {
        if (targetUrl.startsWith('{')) {
          const parsed = JSON.parse(targetUrl);
          if (parsed.name) {
            applySyncProfile(parsed);
            return;
          }
        }
        setErrorMsg('Invalid URL or profile link.');
        return;
      }

      const urlObj = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
      const params = urlObj.searchParams;

      const profile = {
        name: params.get('name') || '',
        role: params.get('role') || 'SUPERVISOR',
        station: params.get('station') || 'Terminal 3 Concourse A',
        status: (params.get('status') as UserStatus) || 'online',
        color: params.get('color') || '#10b981',
      };

      if (profile.name) {
        applySyncProfile(profile);
      } else {
        setErrorMsg('Invalid operator profile in link.');
      }
    } catch (err) {
      setErrorMsg('Failed to parse sync link.');
    }
  };

  const handleRedeemPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pinInput.trim();
    if (!cleanPin) return;

    setIsPinSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/sync-code/${encodeURIComponent(cleanPin)}`);
      const data = await res.json();
      setIsPinSubmitting(false);

      if (data.success && data.profile) {
        applySyncProfile(data.profile);
      } else {
        setErrorMsg(data.error || 'Invalid or expired 6-Digit PIN code.');
      }
    } catch {
      setIsPinSubmitting(false);
      setErrorMsg('Failed to connect to server. Please try again.');
    }
  };

  const applySyncProfile = (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
  }) => {
    setScannedSuccess(`Connected as ${profile.name} (${profile.role})`);
    onSyncProfile(profile);

    setTimeout(() => {
      onClose();
    }, 1200);
  };

  const handleCopyLink = () => {
    if (!syncUrl) return;
    navigator.clipboard.writeText(syncUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleManualLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLinkInput.trim()) return;
    handleDecodedQrText(manualLinkInput);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-bg)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text)] font-sans">Operator Device PIN Sync</h3>
              <p className="text-[11px] text-[var(--theme-text-secondary)] font-mono">Use the same Callsign across Desktop & Mobile</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="p-2 bg-[var(--theme-bg)]/60 border-b border-[var(--theme-border)] flex items-center justify-center gap-2">
          <button
            onClick={() => setActiveTab('generate')}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'generate'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Show QR / PIN</span>
          </button>

          <button
            onClick={() => setActiveTab('link')}
            className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'link'
                ? 'bg-amber-500 text-[var(--theme-on-warning)] shadow-sm'
                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-card-secondary)]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Enter PIN / Link</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* Success Banner */}
          {scannedSuccess && (
            <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold font-mono flex items-center gap-2 animate-in zoom-in-95 duration-150">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>✓ {scannedSuccess}</span>
            </div>
          )}

          {/* TAB 1: GENERATE QR CODE & PIN CODE */}
          {activeTab === 'generate' && (
            <div className="flex flex-col items-center justify-center text-center space-y-3">
              {currentUser && currentUser.name ? (
                <>
                  {/* Operator Preview Badge */}
                  <div className="px-3 py-1.5 rounded-xl bg-[var(--theme-bg)] border border-[var(--theme-border)] flex items-center gap-2">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-[var(--theme-on-warning)] shrink-0"
                      style={{ backgroundColor: currentUser.color || '#10b981' }}
                    >
                      {currentUser.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="text-left font-mono">
                      <div className="text-xs font-bold text-[var(--theme-text)] leading-tight">{currentUser.name}</div>
                      <div className="text-[10px] text-[var(--theme-text-secondary)]">{currentUser.role} · {currentUser.station}</div>
                    </div>
                  </div>

                  {/* 6-Digit Quick Sync PIN Box */}
                  {pinCode && (
                    <div className="w-full bg-[var(--theme-bg)] border border-amber-500/40 rounded-2xl p-4 text-center shadow-inner">
                      <div className="text-xs font-mono text-amber-400 uppercase font-bold tracking-wider">
                        Your 6-Digit Quick Sync PIN Code:
                      </div>
                      <div className="text-3xl font-black font-mono tracking-widest text-[var(--theme-text)] mt-1.5 bg-[var(--theme-card)]/80 py-2 rounded-xl border border-[var(--theme-border)]">
                        {pinCode}
                      </div>
                      <div className="text-[11px] text-[var(--theme-text-secondary)] font-mono mt-2">
                        Type this 6-digit code on mobile or PC under "Enter PIN" tab
                      </div>
                    </div>
                  )}

                  {/* QR Image Box */}
                  <div className="p-3 bg-white rounded-2xl shadow-xl border-4 border-[var(--theme-border)]">
                    {qrDataUrl ? (
                      <img src={qrDataUrl} alt="Operator Sync QR Code" className="w-44 h-48 object-contain" />
                    ) : (
                      <div className="w-44 h-48 flex items-center justify-center text-[var(--theme-text-secondary)] font-mono text-xs">
                        Generating QR Code...
                      </div>
                    )}
                  </div>

                  <button
                    onClick={handleCopyLink}
                    className="w-full py-2.5 px-3 rounded-xl bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-mono text-xs border border-[var(--theme-border)] transition-colors flex items-center justify-center gap-2"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Direct Sync Link Copied!' : 'Copy Sync Link to Clipboard'}</span>
                  </button>
                </>
              ) : (
                <div className="p-6 text-center text-[var(--theme-text-secondary)] font-mono text-xs space-y-2">
                  <p>Please sign in with your Name & Role first to generate your Sync PIN.</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: 6-DIGIT PIN CODE OR MANUAL LINK */}
          {activeTab === 'link' && (
            <div className="space-y-4">
              {/* Option A: Enter 6-Digit Sync PIN */}
              <form onSubmit={handleRedeemPin} className="bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold text-[var(--theme-text)] font-mono">Option 1: Enter 6-Digit PIN Code</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 849203"
                    className="flex-1 bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg px-3 py-2 text-center text-xl font-mono font-bold text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-amber-500 tracking-widest"
                  />
                  <button
                    type="submit"
                    disabled={pinInput.length < 6 || isPinSubmitting}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[var(--theme-on-warning)] font-bold text-xs rounded-lg transition-colors shrink-0"
                  >
                    {isPinSubmitting ? 'Syncing...' : 'Sync PIN'}
                  </button>
                </div>
              </form>

              {/* Option B: Paste Sync Link */}
              <form onSubmit={handleManualLinkSubmit} className="bg-[var(--theme-bg)] border border-[var(--theme-border)] rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Link className="w-4 h-4 text-sky-400" />
                  <span className="text-xs font-bold text-[var(--theme-text)] font-mono">Option 2: Paste Direct Sync Link</span>
                </div>
                <textarea
                  rows={2}
                  value={manualLinkInput}
                  onChange={(e) => setManualLinkInput(e.target.value)}
                  placeholder="Paste URL (e.g. http://.../?sync_operator=1&name=...)"
                  className="w-full bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-2.5 text-xs text-[var(--theme-text)] placeholder-[var(--theme-text-secondary)]/60 focus:outline-none focus:border-sky-500 font-mono"
                />
                <button
                  type="submit"
                  disabled={!manualLinkInput.trim()}
                  className="w-full py-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[var(--theme-on-accent)] font-bold text-xs rounded-lg transition-colors flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Connect with Link</span>
                </button>
              </form>

              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs font-mono flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
