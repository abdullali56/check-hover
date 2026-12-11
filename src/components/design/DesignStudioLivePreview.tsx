/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  Bell,
  Bus,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Eye,
  PlaneLanding,
  PlaneTakeoff,
  Radio,
  X,
} from 'lucide-react';
import { DesignStudioTheme } from '../../types/designStudio';
import { getContrastText, getShadowCssValue, mixHex } from '../../services/designStudioService';
import { useDXBTheme } from '../../utils/themeSystem';

interface DesignStudioLivePreviewProps {
  theme: DesignStudioTheme;
  isOpen: boolean;
  onClose: () => void;
}

export const DesignStudioLivePreview: React.FC<DesignStudioLivePreviewProps> = ({
  theme,
  isOpen,
  onClose,
}) => {
  useDXBTheme();

  if (!isOpen) return null;

  const isDark = theme.mode === 'dark';
  const bg = theme.colors.background;
  const surface = theme.colors.surface;
  const text = theme.colors.text;
  const primary = theme.colors.primary;
  const secondary = theme.colors.secondary;
  const tertiary = theme.colors.tertiary;
  const neutral = theme.colors.neutral;
  const border = isDark ? mixHex(surface, '#94A3B8', 0.8) : mixHex(bg, '#94A3B8', 0.72);
  const subSurface = isDark ? mixHex(surface, '#FFFFFF', 0.94) : mixHex(surface, bg, 0.5);
  const secondaryText = isDark ? mixHex(text, neutral, 0.5) : mixHex(text, neutral, 0.35);
  const shadow = getShadowCssValue(theme.shadow.style, isDark);
  const cardRadius = `${theme.radius.card}px`;
  const btnRadius = `${theme.radius.button}px`;
  const spacingPad =
    theme.spacing === 'compact' ? '10px' : theme.spacing === 'spacious' ? '18px' : '14px';

  return (
    <div
      data-design-studio="true"
      className="fixed inset-0 z-[100020] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl border"
        style={{
          backgroundColor: bg,
          color: text,
          borderColor: border,
          fontFamily: `'${theme.typography.body}', system-ui, sans-serif`,
        }}
      >
        {/* Top Modal Bar */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ backgroundColor: surface, borderColor: border }}
        >
          <div className="flex items-center gap-2.5">
            <Eye className="w-4 h-4" style={{ color: primary }} />
            <div>
              <h2
                className="text-sm font-bold leading-tight"
                style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
              >
                Live Preview — {theme.name}
              </h2>
              <p className="text-[11px]" style={{ color: secondaryText }}>
                Instant un-saved preview across all 11 DXB OPS modules & UI primitives
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold border cursor-pointer flex items-center gap-1"
            style={{
              backgroundColor: subSurface,
              borderColor: border,
              color: text,
              borderRadius: btnRadius,
            }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Preview</span>
          </button>
        </div>

        {/* Scrollable Preview Grid */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 1. Header Preview */}
          <div
            className="border flex flex-wrap items-center justify-between gap-3"
            style={{
              backgroundColor: surface,
              borderColor: border,
              borderRadius: cardRadius,
              boxShadow: shadow,
              padding: spacingPad,
            }}
          >
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 flex items-center justify-center font-bold text-xs"
                style={{
                  backgroundColor: primary,
                  color: getContrastText(primary),
                  borderRadius: btnRadius,
                }}
              >
                DXB
              </div>
              <div>
                <div
                  className="text-sm font-bold"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  Header · Terminal 3 Operations Control
                </div>
                <div className="text-[11px]" style={{ color: secondaryText }}>
                  AODB Live Sync · Shift Active
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="px-2 py-0.5 text-[11px] font-bold"
                style={{
                  backgroundColor: `${primary}22`,
                  color: primary,
                  borderRadius: btnRadius,
                }}
              >
                LIVE STREAM
              </span>
              <button
                type="button"
                className="px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: primary,
                  color: getContrastText(primary),
                  borderRadius: btnRadius,
                }}
              >
                Refresh Feed
              </button>
            </div>
          </div>

          {/* 2. Broadcast Panel Preview */}
          <div
            className="border flex items-center justify-between gap-3"
            style={{
              backgroundColor: `${secondary}18`,
              borderColor: `${secondary}55`,
              borderRadius: cardRadius,
              padding: spacingPad,
            }}
          >
            <div className="flex items-center gap-2.5 text-xs">
              <Radio className="w-4 h-4 shrink-0" style={{ color: secondary }} />
              <span
                className="font-bold uppercase tracking-wider px-2 py-0.5 text-[10px]"
                style={{
                  backgroundColor: secondary,
                  color: getContrastText(secondary),
                  borderRadius: btnRadius,
                }}
              >
                Broadcast Panel
              </span>
              <span className="font-medium">
                Concourse A Gate Hold Active — Monitor EK0804 &amp; EK0512 Transfers
              </span>
            </div>
          </div>

          {/* 3. Cards, Buttons, Badges Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Cards */}
            <div
              className="border space-y-2"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div
                className="text-xs font-bold uppercase tracking-wider"
                style={{
                  color: secondaryText,
                  fontFamily: `'${theme.typography.headline}', system-ui, sans-serif`,
                }}
              >
                Cards &amp; KPI Surface
              </div>
              <div className="text-2xl font-bold" style={{ color: primary }}>
                142 Flights
              </div>
              <div className="text-xs" style={{ color: secondaryText }}>
                Surface {surface} · Card Radius {theme.radius.card}px
              </div>
            </div>

            {/* Buttons */}
            <div
              className="border space-y-2.5"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div
                className="text-xs font-bold uppercase tracking-wider"
                style={{
                  color: secondaryText,
                  fontFamily: `'${theme.typography.headline}', system-ui, sans-serif`,
                }}
              >
                Buttons
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: primary,
                    color: getContrastText(primary),
                    borderRadius: btnRadius,
                  }}
                >
                  Primary
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: secondary,
                    color: getContrastText(secondary),
                    borderRadius: btnRadius,
                  }}
                >
                  Secondary
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 text-xs font-bold border"
                  style={{
                    backgroundColor: subSurface,
                    color: text,
                    borderColor: border,
                    borderRadius: btnRadius,
                  }}
                >
                  Outline
                </button>
              </div>
            </div>

            {/* Badges */}
            <div
              className="border space-y-2.5"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div
                className="text-xs font-bold uppercase tracking-wider"
                style={{
                  color: secondaryText,
                  fontFamily: `'${theme.typography.headline}', system-ui, sans-serif`,
                }}
              >
                Badges &amp; Status Tags
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span
                  className="px-2 py-0.5"
                  style={{ backgroundColor: `${primary}20`, color: primary, borderRadius: btnRadius }}
                >
                  ON TIME
                </span>
                <span
                  className="px-2 py-0.5"
                  style={{
                    backgroundColor: `${secondary}20`,
                    color: secondary,
                    borderRadius: btnRadius,
                  }}
                >
                  SHORT CONN
                </span>
                <span
                  className="px-2 py-0.5"
                  style={{
                    backgroundColor: `${tertiary}20`,
                    color: tertiary,
                    borderRadius: btnRadius,
                  }}
                >
                  GATE B14
                </span>
                <span
                  className="px-2 py-0.5"
                  style={{ backgroundColor: `${neutral}22`, color: neutral, borderRadius: btnRadius }}
                >
                  BOARDING
                </span>
              </div>
            </div>
          </div>

          {/* 4. Arrivals Feed & Departures Feed + Tables */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Arrivals Feed + Table */}
            <div
              className="border overflow-hidden"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
              }}
            >
              <div
                className="px-3.5 py-2.5 border-b flex items-center justify-between"
                style={{ backgroundColor: subSurface, borderColor: border }}
              >
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  <PlaneLanding className="w-3.5 h-3.5" style={{ color: primary }} />
                  Arrivals Feed · Table Preview
                </span>
                <span className="text-[10px] font-bold" style={{ color: primary }}>
                  LIVE
                </span>
              </div>
              <table
                className="w-full text-xs"
                style={{ fontFamily: `'${theme.typography.mono}', monospace` }}
              >
                <thead>
                  <tr style={{ backgroundColor: subSurface, color: secondaryText }}>
                    <th className="text-left px-3 py-1.5">FLT</th>
                    <th className="text-left px-3 py-1.5">ORG</th>
                    <th className="text-left px-3 py-1.5">STA</th>
                    <th className="text-left px-3 py-1.5">STAND</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t" style={{ borderColor: border }}>
                    <td className="px-3 py-2 font-bold">EK0804</td>
                    <td className="px-3 py-2">JED</td>
                    <td className="px-3 py-2">21:15</td>
                    <td className="px-3 py-2 font-bold" style={{ color: primary }}>
                      F03
                    </td>
                  </tr>
                  <tr className="border-t" style={{ borderColor: border, backgroundColor: subSurface }}>
                    <td className="px-3 py-2 font-bold">EK0004</td>
                    <td className="px-3 py-2">LHR</td>
                    <td className="px-3 py-2">21:40</td>
                    <td className="px-3 py-2 font-bold" style={{ color: tertiary }}>
                      A12
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Departures Feed + Table */}
            <div
              className="border overflow-hidden"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
              }}
            >
              <div
                className="px-3.5 py-2.5 border-b flex items-center justify-between"
                style={{ backgroundColor: subSurface, borderColor: border }}
              >
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  <PlaneTakeoff className="w-3.5 h-3.5" style={{ color: tertiary }} />
                  Departures Feed · Table Preview
                </span>
                <span className="text-[10px] font-bold" style={{ color: tertiary }}>
                  BOARDING
                </span>
              </div>
              <table
                className="w-full text-xs"
                style={{ fontFamily: `'${theme.typography.mono}', monospace` }}
              >
                <thead>
                  <tr style={{ backgroundColor: subSurface, color: secondaryText }}>
                    <th className="text-left px-3 py-1.5">FLT</th>
                    <th className="text-left px-3 py-1.5">DST</th>
                    <th className="text-left px-3 py-1.5">STD</th>
                    <th className="text-left px-3 py-1.5">GATE</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t" style={{ borderColor: border }}>
                    <td className="px-3 py-2 font-bold">EK0925</td>
                    <td className="px-3 py-2">CAI</td>
                    <td className="px-3 py-2">22:05</td>
                    <td className="px-3 py-2 font-bold" style={{ color: secondary }}>
                      C12
                    </td>
                  </tr>
                  <tr className="border-t" style={{ borderColor: border, backgroundColor: subSurface }}>
                    <td className="px-3 py-2 font-bold">FZ0033</td>
                    <td className="px-3 py-2">DOH</td>
                    <td className="px-3 py-2">22:20</td>
                    <td className="px-3 py-2 font-bold" style={{ color: primary }}>
                      B08
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. Paging Placard, Action Plan, ITT Bus */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Paging Placard */}
            <div
              className="border space-y-2"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  <CreditCard className="w-3.5 h-3.5" style={{ color: primary }} />
                  Paging Placard
                </span>
                <span
                  className="text-[10px] px-1.5 py-0.5 font-bold"
                  style={{ backgroundColor: `${primary}22`, color: primary, borderRadius: btnRadius }}
                >
                  READY
                </span>
              </div>
              <div
                className="p-2.5 border text-center"
                style={{ backgroundColor: subSurface, borderColor: border, borderRadius: btnRadius }}
              >
                <div className="text-[10px] uppercase tracking-widest" style={{ color: secondaryText }}>
                  DUBAI TRANSFERS
                </div>
                <div
                  className="text-base font-bold mt-0.5"
                  style={{ fontFamily: `'${theme.typography.mono}', monospace` }}
                >
                  EK0925 · CAI
                </div>
                <div className="text-xs font-semibold" style={{ color: secondary }}>
                  GATE C12 · STD 22:05
                </div>
              </div>
            </div>

            {/* Action Plan */}
            <div
              className="border space-y-2"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  <ClipboardList className="w-3.5 h-3.5" style={{ color: secondary }} />
                  Action Plan
                </span>
                <Bell className="w-3.5 h-3.5" style={{ color: secondary }} />
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" style={{ color: primary }} />
                    Gate Team Dispatched
                  </span>
                  <span style={{ color: secondaryText }}>A12</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" style={{ color: tertiary }} />
                    Escort Assigned
                  </span>
                  <span style={{ color: secondaryText }}>21:30</span>
                </div>
              </div>
            </div>

            {/* ITT Bus */}
            <div
              className="border space-y-2"
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: cardRadius,
                boxShadow: shadow,
                padding: spacingPad,
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-bold flex items-center gap-1.5"
                  style={{ fontFamily: `'${theme.typography.headline}', system-ui, sans-serif` }}
                >
                  <Bus className="w-3.5 h-3.5" style={{ color: primary }} />
                  ITT Bus
                </span>
                <span
                  className="text-[10px] px-1.5 py-0.5 font-bold"
                  style={{ backgroundColor: `${secondary}22`, color: secondary, borderRadius: btnRadius }}
                >
                  BUS 14
                </span>
              </div>
              <div
                className="text-xs space-y-1"
                style={{ fontFamily: `'${theme.typography.mono}', monospace` }}
              >
                <div className="font-bold" style={{ color: primary }}>
                  I/B EK0804 | Total 24 PAX
                </div>
                <div style={{ color: secondaryText }}>C12 | EK0925 CAI | 22:05 | Y18 J4</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
