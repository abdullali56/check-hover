import React, { useState } from 'react';
import { ChatUser, UserStatus } from '../types/chat';
import { OperatorJoinGate } from './OperatorJoinGate';
import { OperatorQrSyncModal } from './OperatorQrSyncModal';
import { X, KeyRound, QrCode, Shield, MapPin, User } from 'lucide-react';
import { useDXBTheme } from '../utils/themeSystem';

interface OperatorSignInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJoin: (profile: {
    name: string;
    role: string;
    station: string;
    status: UserStatus;
    color: string;
  }) => void;
  initialProfile?: ChatUser | null;
  onlineCount: number;
}

export const OperatorSignInModal: React.FC<OperatorSignInModalProps> = ({
  isOpen,
  onClose,
  onJoin,
  initialProfile,
  onlineCount,
}) => {
  const [isQrSyncOpen, setIsQrSyncOpen] = useState(false);
  const [qrMode, setQrMode] = useState<'generate' | 'link'>('link');
  useDXBTheme();

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[var(--theme-overlay)] backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto">
        <div className="bg-[var(--theme-modal)] border border-[var(--theme-border)] text-[var(--theme-text)] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col relative my-auto">
          {/* Top Bar / Close Header */}
          <div className="px-5 py-3.5 border-b border-[var(--theme-border)] bg-[var(--theme-card)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
              <h3 className="text-sm font-bold text-[var(--theme-text)] font-sans uppercase">
                DXB OPS Operator Sign-In
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setQrMode('link');
                  setIsQrSyncOpen(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-mono text-xs border border-emerald-500/40 transition-colors flex items-center gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mobile QR / PIN Sync</span>
                <span className="sm:hidden">QR Sync</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] rounded-lg hover:bg-[var(--theme-card-secondary)] transition-colors"
                title="Browse as Guest / Close Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Form Body */}
          <div className="p-4 sm:p-6 overflow-y-auto max-h-[85vh]">
            <OperatorJoinGate
              onJoin={(profile) => {
                onJoin(profile);
                onClose();
              }}
              initialProfile={initialProfile}
              onlineCount={onlineCount}
              compact={false}
            />
          </div>
        </div>
      </div>

      {/* Embedded QR Sync Modal */}
      <OperatorQrSyncModal
        isOpen={isQrSyncOpen}
        onClose={() => setIsQrSyncOpen(false)}
        currentUser={initialProfile || null}
        initialMode={qrMode}
        onSyncProfile={(profile) => {
          onJoin(profile);
          setIsQrSyncOpen(false);
          onClose();
        }}
      />
    </>
  );
};
