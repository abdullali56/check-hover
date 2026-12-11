/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';

export const COMMON_AIRLINES = [
  { code: 'EK', name: 'Emirates' },
  { code: 'FZ', name: 'flydubai' },
  { code: 'QR', name: 'Qatar Airways' },
  { code: 'BA', name: 'British Airways' },
  { code: 'LH', name: 'Lufthansa' },
  { code: 'AF', name: 'Air France' },
  { code: 'KL', name: 'KLM' },
  { code: 'AI', name: 'Air India' },
  { code: 'IX', name: 'Air India Express' },
  { code: '6E', name: 'IndiGo' },
  { code: 'SV', name: 'Saudia' },
  { code: 'WY', name: 'Oman Air' },
  { code: 'GF', name: 'Gulf Air' },
  { code: 'TK', name: 'Turkish Airlines' },
  { code: 'SQ', name: 'Singapore Airlines' },
  { code: 'TG', name: 'Thai Airways' },
  { code: 'MH', name: 'Malaysia Airlines' },
  { code: 'CX', name: 'Cathay Pacific' },
  { code: 'EY', name: 'Etihad Airways' },
  { code: 'G9', name: 'Air Arabia' },
  { code: 'J9', name: 'Jazeera Airways' },
  { code: 'XY', name: 'flynas' },
  { code: 'UA', name: 'United Airlines' },
  { code: 'ET', name: 'Ethiopian' },
  { code: 'MS', name: 'EgyptAir' },
  { code: 'PK', name: 'PIA' },
  { code: 'BG', name: 'Biman' },
  { code: 'UL', name: 'SriLankan' },
];

interface AirlineCodeSelectorProps {
  value: string;
  onChange: (airlineCode: string) => void;
  className?: string;
}

export const AirlineCodeSelector: React.FC<AirlineCodeSelectorProps> = ({
  value,
  onChange,
  className = '',
}) => {
  const currentCode = (value || 'EK').toUpperCase();
  const isCommon = COMMON_AIRLINES.some((a) => a.code === currentCode);
  const [isCustomMode, setIsCustomMode] = useState<boolean>(!isCommon && Boolean(value && value !== 'EK' && value !== 'FZ'));

  if (isCustomMode) {
    return (
      <div className={`flex items-center gap-0.5 shrink-0 ${className || 'w-[55px] h-8.5'}`}>
        <input
          type="text"
          value={currentCode}
          maxLength={3}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          placeholder="AL"
          className="w-full h-full bg-[var(--theme-input)] border border-amber-400 rounded-md px-2 py-1 text-xs font-mono font-black text-amber-500 uppercase text-center focus:outline-none"
          title="Type any 2-letter IATA airline code (e.g. BA, LH, QR, AI)"
          autoFocus
        />
        <button
          type="button"
          onClick={() => {
            setIsCustomMode(false);
            onChange('EK');
          }}
          className="text-[10px] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] px-0.5 shrink-0"
          title="Switch back to Airline Dropdown"
        >
          ✕
        </button>
      </div>
    );
  }

  return (
    <select
      value={isCommon ? currentCode : 'OTHER'}
      onChange={(e) => {
        if (e.target.value === 'OTHER') {
          setIsCustomMode(true);
        } else {
          onChange(e.target.value);
        }
      }}
      className={`bg-[var(--theme-input)] border border-[var(--theme-border)] focus:border-amber-400 rounded-md px-2.5 py-1 text-xs font-mono font-bold text-amber-500 uppercase focus:outline-none cursor-pointer shrink-0 ${className || 'w-[52px] h-8.5'}`}
      title="Select Airline Code (EK, FZ, QR, BA, LH, etc.)"
    >
      <optgroup label="Hub Carriers">
        <option value="EK">EK</option>
        <option value="FZ">FZ</option>
      </optgroup>
      <optgroup label="Regional & Gulf">
        <option value="QR">QR</option>
        <option value="SV">SV</option>
        <option value="GF">GF</option>
        <option value="WY">WY</option>
        <option value="EY">EY</option>
        <option value="G9">G9</option>
        <option value="J9">J9</option>
        <option value="XY">XY</option>
      </optgroup>
      <optgroup label="International">
        <option value="BA">BA</option>
        <option value="LH">LH</option>
        <option value="AF">AF</option>
        <option value="KL">KL</option>
        <option value="TK">TK</option>
        <option value="AI">AI</option>
        <option value="IX">IX</option>
        <option value="6E">6E</option>
        <option value="SQ">SQ</option>
        <option value="TG">TG</option>
        <option value="MH">MH</option>
        <option value="CX">CX</option>
        <option value="UA">UA</option>
        <option value="ET">ET</option>
        <option value="MS">MS</option>
        <option value="PK">PK</option>
        <option value="BG">BG</option>
        <option value="UL">UL</option>
      </optgroup>
      <option value="OTHER">OTHER...</option>
    </select>
  );
};
