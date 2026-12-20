/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState, useLayoutEffect } from 'react';
import { DxbRawFlight } from '../../types/flight';
import { PlacardFormState, PlacardMode, PlacardStylingSettings, DEFAULT_PLACARD_STYLING, FlightPlacardEntry } from '../../types/placard';
import { DestinationLookupService } from '../../services/DestinationLookupService';
import { GateSynchronizationService } from '../../services/GateSynchronizationService';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { resolvePlacardInboundHeaderInfo } from '../../utils/placardInboundResolver';

export { resolvePlacardInboundHeaderInfo };

export interface PlacardPreviewProps {
  mode: PlacardMode;
  state: PlacardFormState;
  settings?: PlacardStylingSettings;
  isEnlarged?: boolean;
  pageNumber?: number;
  totalPages?: number;
  destinationStartIndex?: number;
  isPrintVersion?: boolean;
  liveFlights?: DxbRawFlight[];
}

export const formatPaxBadge = (info?: string): string => {
  if (!info) return '';
  const clean = info.trim();
  if (!clean) return '';
  const upper = clean.toUpperCase();
  if (upper.includes('PAX')) {
    return upper;
  }
  return `PAX: ${upper}`;
};

const formatEtdDisplay = (etd: string): string => {
  const match = etd.match(/(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : etd;
};

const DESTINATION_DISPLAY_OVERRIDES: Record<string, string> = {
  "LONDON HEATHROW": "HEATHROW",
  "LONDON GATWICK": "GATWICK",
  "LONDON STANSTED": "STANSTED",
  "LONDON, HEATHROW": "HEATHROW",
  "LONDON, GATWICK": "GATWICK",
  "LONDON, STANSTED": "STANSTED",
};

const resolvePlacardSector = (sector: string): string => {
  const s = sector.trim().toUpperCase();
  if (s === 'LHR') return 'HEATHROW';
  if (s === 'LGW') return 'GATWICK';
  if (s === 'STN') return 'STANSTED';
  if (DESTINATION_DISPLAY_OVERRIDES[s]) {
    return DESTINATION_DISPLAY_OVERRIDES[s];
  }
  const lookedUp = DestinationLookupService.lookupSingleSector(s);
  if (lookedUp && lookedUp !== 'Destination Not Available') {
    return lookedUp;
  }
  return s;
};

export const resolveStackedDestinationLines = (
  destinationCode?: string,
  fullDestination?: string,
  isManualOverride?: boolean
): string[] | null => {
  if (isManualOverride) {
    const manual = (fullDestination || '').trim().toUpperCase();
    if (manual && manual.includes('\n')) {
      const lines = manual
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      return lines.length > 1 ? lines : null;
    }
    return null;
  }

  const code = (destinationCode || '').trim().toUpperCase();
  if (code) {
    const norm = DestinationLookupService.normalizePlacardDestination(code);
    if (norm.separator === 'SPACE' && norm.destinationCodes.length > 1) {
      const parts = norm.destinationCodes
        .map((p) => resolvePlacardSector(p))
        .filter(Boolean);
      return parts.length > 1 ? parts : null;
    }
    return null;
  }

  const full = (fullDestination || '').trim().toUpperCase();
  if (!full) return null;

  if (full.includes('\n')) {
    const lines = full
      .split(/\r?\n/)
      .map((line) => resolvePlacardSector(line))
      .filter(Boolean);
    return lines.length > 1 ? lines : null;
  }

  const fullNorm = DestinationLookupService.normalizePlacardDestination(full);
  if (
    fullNorm.separator === 'SPACE' &&
    fullNorm.destinationCodes.length > 1 &&
    fullNorm.destinationCodes.every((c) => /^[A-Z]{3}$/.test(c))
  ) {
    const parts = fullNorm.destinationCodes
      .map((p) => resolvePlacardSector(p))
      .filter(Boolean);
    return parts.length > 1 ? parts : null;
  }

  return null;
};

export const formatPlacardDestinationDisplay = (
  destinationCode?: string,
  fullDestination?: string,
  isManualOverride?: boolean
): string => {
  if (isManualOverride) {
    return (fullDestination || '').trim().toUpperCase();
  }

  const code = (destinationCode || '').trim().toUpperCase();

  const resolveSector = resolvePlacardSector;

  if (code) {
    const norm = DestinationLookupService.normalizePlacardDestination(code);
    if (norm.destinationCodes.length > 1) {
      const parts = norm.destinationCodes.map((p) => resolveSector(p));
      if (norm.separator === 'DOUBLE_SLASH') {
        return parts.filter(Boolean).join(' // ');
      }
      if (norm.separator === 'SLASH') {
        return parts.filter(Boolean).join(' / ');
      }
      if (norm.separator === 'HYPHEN') {
        return parts.filter(Boolean).join(' - ');
      }
      if (norm.separator === 'SPACE' || norm.separator === 'COMMA') {
        return parts.filter(Boolean).join(', ');
      }
      return parts.filter(Boolean).join(', ');
    }
    return resolveSector(code);
  }

  const full = (fullDestination || '').trim().toUpperCase();
  if (full === 'FLIGHT NOT FOUND' || full === 'NOT FOUND' || full === 'DESTINATION NOT AVAILABLE') {
    return full;
  }
  if (DESTINATION_DISPLAY_OVERRIDES[full]) {
    return DESTINATION_DISPLAY_OVERRIDES[full];
  }
  if (full) {
    const fullNorm = DestinationLookupService.normalizePlacardDestination(full);
    if (fullNorm.destinationCodes.length > 1) {
      const parts = fullNorm.destinationCodes.map((p) => {
        const pTrim = p.trim();
        if (pTrim === 'LONDON, HEATHROW' || pTrim === 'LONDON HEATHROW' || pTrim === 'LHR') return 'HEATHROW';
        if (pTrim === 'LONDON, GATWICK' || pTrim === 'LONDON GATWICK' || pTrim === 'LGW') return 'GATWICK';
        if (pTrim === 'LONDON, STANSTED' || pTrim === 'LONDON STANSTED' || pTrim === 'STN') return 'STANSTED';
        if (pTrim.startsWith('LONDON, ')) return pTrim.replace(/^LONDON,\s*/, '');
        return resolveSector(pTrim);
      });
      if (fullNorm.separator === 'DOUBLE_SLASH') {
        return parts.filter(Boolean).join(' // ');
      }
      if (fullNorm.separator === 'SLASH') {
        return parts.filter(Boolean).join(' / ');
      }
      if (fullNorm.separator === 'HYPHEN') {
        return parts.filter(Boolean).join(' - ');
      }
      return parts.filter(Boolean).join(', ');
    }
  }

  if (full.includes('//') || full.includes('/') || full.includes(',')) {
    const separator = full.includes('//') ? '//' : full.includes('/') ? '/' : ',';
    const parts = full.split(separator).map((p) => {
      const pTrim = p.trim();
      if (pTrim === 'LONDON, HEATHROW' || pTrim === 'LONDON HEATHROW' || pTrim === 'LHR') return 'HEATHROW';
      if (pTrim === 'LONDON, GATWICK' || pTrim === 'LONDON GATWICK' || pTrim === 'LGW') return 'GATWICK';
      if (pTrim === 'LONDON, STANSTED' || pTrim === 'LONDON STANSTED' || pTrim === 'STN') return 'STANSTED';
      if (pTrim.startsWith('LONDON, ')) return pTrim.replace(/^LONDON,\s*/, '');
      return pTrim;
    });
    return parts.filter(Boolean).join(separator === ',' ? ', ' : ` ${separator} `);
  }

  if (full === 'LONDON') return 'HEATHROW';
  if (full.startsWith('LONDON, ')) {
    return full.replace(/^LONDON,\s*/, '');
  }

  return full || '';
};

export const formatPlacardDestination = (text?: string): string => {
  return formatPlacardDestinationDisplay('', text);
};

export const computePlacardCountAdjustmentFactor = (
  settings: PlacardStylingSettings,
  flightCount: number
): number => {
  if (settings.autoAdjustLayout === false || settings.autoScaleFontSize === false) return 1.0;

  if (flightCount <= 1) return 1.35;
  if (flightCount === 2) return 1.15;
  if (flightCount === 3) return 1.0;
  if (flightCount === 4) return 0.88;
  if (flightCount === 5) return 0.78;
  if (flightCount === 6) return 0.70;
  return Math.max(0.50, 4.2 / flightCount);
};

export const computeFlightFontSizePx = (
  settings: PlacardStylingSettings,
  flightCount: number
): number => {
  let base = 16;
  if (settings.flightFontSize === 'sm') base = 12;
  else if (settings.flightFontSize === 'md') base = 16;
  else if (settings.flightFontSize === 'lg') base = 20;
  else if (settings.flightFontSize === 'xl') base = 24;
  else if (settings.flightFontSize === 'jumbo') base = 30;

  const scaleFactor = (settings.fontScale || 100) / 100;
  const flightScale = (settings.flightFontScale ?? 100) / 100;
  // FLT MAX is a hard maximum: auto-adjust may only reduce below it, never exceed it.
  const countFactor = Math.min(1, computePlacardCountAdjustmentFactor(settings, flightCount));
  return Math.max(
    10,
    Math.round(base * scaleFactor * flightScale * countFactor)
  );
};

export const computeDestFontSizePx = (
  settings: PlacardStylingSettings,
  flightCount: number,
  flightEntry?: Pick<FlightPlacardEntry, 'destScale'>
): number => {
  let base = 38;
  if (settings.destFontSize === 'sm') base = 22;
  else if (settings.destFontSize === 'md') base = 30;
  else if (settings.destFontSize === 'lg') base = 40;
  else if (settings.destFontSize === 'xl') base = 52;
  else if (settings.destFontSize === 'jumbo') base = 66;

  const scaleFactor = (settings.fontScale || 100) / 100;
  const entryScale = flightEntry?.destScale ?? settings.destFontScale ?? 100;
  const destScaleFactor = entryScale / 100;
  // DEST MAX is a hard maximum: auto-adjust may only reduce below it, never exceed it.
  const countFactor = Math.min(1, computePlacardCountAdjustmentFactor(settings, flightCount));
  return Math.max(
    12,
    Math.round(base * scaleFactor * destScaleFactor * countFactor)
  );
};

let sharedMeasureCanvas: HTMLCanvasElement | null = null;

function measureDestinationWidthPx(
  text: string,
  fontSizePx: number,
  fontWeightValue: number
): number {
  if (!text) return 0;
  const trackingPx = text.length * fontSizePx * 0.025;
  if (typeof document !== 'undefined') {
    try {
      if (!sharedMeasureCanvas) {
        sharedMeasureCanvas = document.createElement('canvas');
      }
      const ctx = sharedMeasureCanvas.getContext('2d');
      if (ctx) {
        ctx.font = `${fontWeightValue} ${fontSizePx}px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        return ctx.measureText(text).width + trackingPx;
      }
    } catch {
      // Fallback below
    }
  }
  return text.length * fontSizePx * 0.68 + trackingPx;
}

interface FittedDestinationLineProps {
  text: string;
  fontSizePx: number;
  fontWeightValue: number;
  isMultiDest: boolean;
  align: 'left' | 'center' | 'right';
  fallbackAvailableWidthPx: number;
  isPrintVersion?: boolean;
}

const FittedDestinationLine: React.FC<FittedDestinationLineProps> = ({
  text,
  fontSizePx,
  fontWeightValue,
  isMultiDest,
  align,
  fallbackAvailableWidthPx,
  isPrintVersion,
}) => {
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);

  const computeFallbackScaleX = () => {
    if (!isMultiDest || !text || fallbackAvailableWidthPx <= 0) return 1;
    const estW = measureDestinationWidthPx(text, fontSizePx, fontWeightValue);
    if (estW > fallbackAvailableWidthPx) {
      return Math.max(0.25, (fallbackAvailableWidthPx - 4) / estW);
    }
    return 1;
  };

  const [fitScaleX, setFitScaleX] = useState<number>(() =>
    isPrintVersion ? computeFallbackScaleX() : 1
  );

  useLayoutEffect(() => {
    if (!isMultiDest) {
      setFitScaleX(1);
      return;
    }

    const measure = () => {
      const outer = outerRef.current;
      const inner = innerRef.current;
      if (!outer || !inner) return;

      const availableW = outer.clientWidth;
      const contentW = inner.scrollWidth;

      if (availableW > 0 && contentW > 0) {
        const nextScale = contentW > availableW ? Math.max(0.25, (availableW - 2) / contentW) : 1;
        setFitScaleX((prev) => (Math.abs(prev - nextScale) > 0.005 ? nextScale : prev));
      } else {
        const fallbackScale = computeFallbackScaleX();
        setFitScaleX((prev) => (Math.abs(prev - fallbackScale) > 0.005 ? fallbackScale : prev));
      }
    };

    measure();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && outerRef.current) {
      observer = new ResizeObserver(measure);
      observer.observe(outerRef.current);
      if (innerRef.current) {
        observer.observe(innerRef.current);
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeprint', measure);
    }

    return () => {
      if (observer) observer.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeprint', measure);
      }
    };
  }, [text, fontSizePx, fontWeightValue, isMultiDest, align, fallbackAvailableWidthPx, isPrintVersion]);

  if (!isMultiDest) {
    return <>{text}</>;
  }

  return (
    <span
      ref={outerRef}
      className="w-full max-w-full overflow-hidden flex items-baseline"
      style={{
        justifyContent:
          align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
      }}
    >
      <span
        ref={innerRef}
        className="inline-block whitespace-nowrap shrink-0"
        style={
          fitScaleX < 0.995
            ? {
                transform: `scaleX(${fitScaleX})`,
                transformOrigin:
                  align === 'center'
                    ? 'center center'
                    : align === 'right'
                    ? 'right center'
                    : 'left center',
              }
            : undefined
        }
      >
        {text}
      </span>
    </span>
  );
};

export const PlacardPreview: React.FC<PlacardPreviewProps> = ({
  mode,
  state,
  settings = DEFAULT_PLACARD_STYLING,
  isEnlarged = false,
  pageNumber = 1,
  totalPages = 1,
  destinationStartIndex = 1,
  isPrintVersion = false,
  liveFlights,
}) => {
  const storeLiveFlights = useGlobalLiveFlights();
  const activeLiveFlights = liveFlights ?? storeLiveFlights;

  const safeState = state || {
    inboundFlight: '',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: [],
    passengerName: '',
    passengerTitle: '',
  };
  const { inboundFlight, placardType, remarks, flights: rawFlights, passengerName, passengerTitle } = safeState;
  const flights = Array.isArray(rawFlights) ? rawFlights : [];
  // Auto-fit shrink factor: starts at 1 (configured maximum) and only reduces when content would overflow.
  const [overflowFitScale, setOverflowFitScale] = useState(1);

  const inboundHeaderInfo = useMemo(
    () => resolvePlacardInboundHeaderInfo(inboundFlight, activeLiveFlights),
    [inboundFlight, activeLiveFlights]
  );

  // Automatically determine placard type and header title based on destination codes separator
  const autoDetected = useMemo(() => {
    return DestinationLookupService.detectPlacardType(
      flights.map((f) => f?.destinationCode || '')
    );
  }, [flights]);

  const effectivePlacardType = autoDetected.hasSeparator
    ? autoDetected.placardType
    : (placardType || 'CONNECTIONS');

  const isMisconnect =
    effectivePlacardType === 'MISCONNECT' || placardType === 'MISCONNECT';
  const showGateInPreview = !isMisconnect && !isPrintVersion;
  const showGateInPrint = !isMisconnect && isPrintVersion;
  const showGate = showGateInPreview || showGateInPrint;

  const effectiveHeaderTitle = safeState.headerTitle || (autoDetected.hasSeparator ? autoDetected.headerTitle : effectivePlacardType);

  // Determine badge styling based on placard type
  const getBadgeStyle = () => {
    switch (effectivePlacardType) {
      case 'RUSH CONNECTIONS':
      case 'RUSH CONNECTION':
        return 'bg-amber-500 text-black border-2 border-black font-black';
      case 'INTERCEPT':
      case 'INTERCEPT RUSH':
        return 'bg-black text-white font-black';
      case 'MISCONNECT':
        return 'bg-neutral-800 text-white font-black';
      case 'CONNECTIONS':
      case 'CONNECTION':
      default:
        return 'bg-black text-white font-black';
    }
  };

  const hasAnyData =
    Boolean(inboundFlight) ||
    Boolean(passengerName) ||
    Boolean(remarks) ||
    flights.some(
      (f) =>
        f &&
        (f.flightNumber ||
          f.destinationCode ||
          f.fullDestination ||
          f.isManualDestinationOverride ||
          (showGate && f.gate) ||
          f.passengerInfo)
    );

  const scaleFactor = (settings.fontScale || 100) / 100;
  
  if (isPrintVersion) {
    const isRotated = settings.rotateFrontPage180 === true;
    console.log('Print Layout Validation', {
      frontRotation: isRotated ? '180deg' : '0deg',
      backRotation: '0deg',
      orientation: 'Landscape',
      duplexMode: 'Enabled',
      printTemplate: 'PlacardPreview',
    });
  }

  // Compute unified flight and destination font pixel sizes based on settings & flight count
  // Single-sector and multi-sector routings strictly share identical font-size calculation.
  // Configured FLT MAX / DEST MAX are hard maximums; auto-fit may only reduce below them.
  const getFlightFontSizePx = () =>
    Math.max(10, Math.round(computeFlightFontSizePx(settings, flights.length) * overflowFitScale));

  const getDestFontSizePx = (flightEntry?: FlightPlacardEntry) =>
    Math.max(12, Math.round(computeDestFontSizePx(settings, flights.length, flightEntry) * overflowFitScale));

  const layoutFitSignature = useMemo(
    () =>
      JSON.stringify({
        f: flights.map((f) => [
          f?.airlineCode,
          f?.flightNumber,
          f?.destinationCode,
          f?.fullDestination,
          f?.gate,
          f?.passengerInfo,
          f?.showEtd,
          f?.etd,
          f?.isManualDestinationOverride,
          f?.destScale,
        ]),
        s: [
          settings.fontScale,
          settings.flightFontScale,
          settings.destFontScale,
          settings.flightFontSize,
          settings.destFontSize,
          settings.headerFontSize,
          settings.contentSpacing,
          settings.layoutOrientation,
          settings.paxBadgePosition,
          settings.showHeader,
          settings.showInbound,
          settings.showRemarks,
          settings.showFooter,
          settings.showEmiratesLogo,
          settings.customHeaderTitle,
          settings.customSubHeaderTitle,
          settings.contentAlignment,
          settings.fontWeight,
          settings.autoAdjustLayout,
          settings.autoScaleFontSize,
          settings.autoCenterSingleDest,
        ],
        mode,
        pageNumber,
        totalPages,
      }),
    [flights, settings, mode, pageNumber, totalPages]
  );

  const getWeightClass = () => {
    if (settings.fontWeight === 'bold') return 'font-bold';
    if (settings.fontWeight === 'extrabold') return 'font-extrabold';
    return 'font-black';
  };

  const getWeightNumeric = () => {
    if (settings.fontWeight === 'bold') return 700;
    if (settings.fontWeight === 'extrabold') return 800;
    return 900;
  };

  const flightFontSize = getFlightFontSizePx();
  const destFontSize = getDestFontSizePx();
  const weightClass = getWeightClass();
  const weightNumeric = getWeightNumeric();
  const paxPos = settings.paxBadgePosition || 'top-right';

  const isMultiDestinationText = (formattedDest: string, flightEntry?: FlightPlacardEntry): boolean => {
    if (
      resolveStackedDestinationLines(
        flightEntry?.destinationCode,
        flightEntry?.fullDestination,
        flightEntry?.isManualDestinationOverride
      )
    ) {
      return false;
    }
    if (
      formattedDest.includes(' / ') ||
      formattedDest.includes(', ') ||
      formattedDest.includes(' - ') ||
      formattedDest.includes(' // ')
    ) {
      return true;
    }
    if (flightEntry?.isManualDestinationOverride) {
      return false;
    }
    const inputToNormalize = flightEntry?.destinationCode?.trim() || flightEntry?.fullDestination?.trim();
    const norm = DestinationLookupService.normalizePlacardDestination(inputToNormalize);
    return norm.destinationCodes.length > 1 && norm.separator !== 'DOUBLE_SLASH';
  };

  const renderDestinationContent = (
    flightEntry: FlightPlacardEntry,
    options?: {
      fontSizePx?: number;
      align?: 'left' | 'center' | 'right';
      fallbackAvailableWidthPx?: number;
    }
  ) => {
    const stackedLines = resolveStackedDestinationLines(
      flightEntry.destinationCode,
      flightEntry.fullDestination,
      flightEntry.isManualDestinationOverride
    );
    if (stackedLines) {
      const align = options?.align || 'left';
      return (
        <div
          className="flex flex-col w-full"
          style={{
            alignItems:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
            textAlign: align,
          }}
        >
          {stackedLines.map((line, lineIdx) => (
            <div key={lineIdx} className="w-full">
              {line}
            </div>
          ))}
        </div>
      );
    }

    const formattedDest = formatPlacardDestinationDisplay(
      flightEntry.destinationCode,
      flightEntry.fullDestination,
      flightEntry.isManualDestinationOverride
    );
    const multiDest = isMultiDestinationText(formattedDest, flightEntry);
    const resolvedFontSize = options?.fontSizePx ?? getDestFontSizePx(flightEntry);
    return (
      <FittedDestinationLine
        text={formattedDest}
        fontSizePx={resolvedFontSize}
        fontWeightValue={weightNumeric}
        isMultiDest={multiDest}
        align={options?.align || 'left'}
        fallbackAvailableWidthPx={options?.fallbackAvailableWidthPx ?? 930}
        isPrintVersion={isPrintVersion}
      />
    );
  };

  const renderPaxBadge = (info?: string) => {
    if (!info) return null;
    const badgeText = formatPaxBadge(info);
    if (!badgeText) return null;

    const bgClass =
      settings.paxBadgeBgColor === 'gold'
        ? 'bg-[#C59B27] text-black font-black'
        : settings.paxBadgeBgColor === 'cyan'
        ? 'bg-[#0891B2] text-white font-black'
        : settings.paxBadgeBgColor === 'emerald'
        ? 'bg-[#059669] text-white font-black'
        : settings.paxBadgeBgColor === 'amber'
        ? 'bg-[#D97706] text-white font-black'
        : 'bg-black text-white font-black';

    const hasOffset =
      Boolean(settings.paxBadgeOffsetX) || Boolean(settings.paxBadgeOffsetY);

    return (
      <span
        className={`px-2.5 py-0.5 ${bgClass} font-mono text-xs sm:text-sm tracking-wider uppercase rounded shadow-sm shrink-0 print-force-color transition-transform`}
        style={
          hasOffset
            ? {
                transform: `translate(${settings.paxBadgeOffsetX || 0}px, ${
                  settings.paxBadgeOffsetY || 0
                }px)`,
              }
            : undefined
        }
      >
        {badgeText}
      </span>
    );
  };

  // PRINT FOOTER PROTECTION LOGIC:
  // Reserve the bottom 10% of the page as a protected footer zone.
  // Before rendering the next destination block, check whether any part of that block
  // would enter the protected footer zone.
  // If so:
  // 1. Automatically hide the FRONT-side footer.
  // 2. Expand the printable content area using the space previously occupied by the footer.
  // 3. Keep rendering the destination block on the same page.
  // 4. Do not create a page break.
  // 5. Do not move content to Page 2.
  // 6. Back-side footer must always remain visible.
  // 7. Preview must use the same logic as printing so both layouts match exactly.
  const containerRef = useRef<HTMLDivElement>(null);
  const contentBodyRef = useRef<HTMLDivElement>(null);

  // Predictive initial evaluation so Preview & Print immediately match on first render
  const isPredictiveFooterProtection = useMemo(() => {
    if (flights.length >= 4) return true;
    if (flights.length === 3 && (settings.fontScale || 100) >= 115) return true;
    return false;
  }, [flights.length, settings.fontScale]);

  const [isDynamicProtectedZoneActive, setIsDynamicProtectedZoneActive] = useState<boolean>(isPredictiveFooterProtection);
  const lastFitSignatureRef = useRef<string>('');

  // Auto-shrink below the configured FLT MAX / DEST MAX when content would overflow the printable area.
  useLayoutEffect(() => {
    const body = contentBodyRef.current;
    if (!body) return;

    if (lastFitSignatureRef.current !== layoutFitSignature) {
      lastFitSignatureRef.current = layoutFitSignature;
      if (overflowFitScale !== 1) {
        setOverflowFitScale(1);
        return;
      }
    }

    const availableHeight = body.clientHeight;
    const neededHeight = body.scrollHeight;
    if (availableHeight > 0 && neededHeight > availableHeight + 1 && overflowFitScale > 0.3) {
      const ratio = availableHeight / neededHeight;
      const step = Math.max(0.5, Math.min(0.97, ratio * 0.985));
      const next = Math.max(0.3, Number((overflowFitScale * step).toFixed(3)));
      if (next < overflowFitScale - 0.001) {
        setOverflowFitScale(next);
      }
    }
  }, [layoutFitSignature, overflowFitScale]);

  useLayoutEffect(() => {
    const checkFooterProtection = () => {
      const container = containerRef.current;
      const contentBody = contentBodyRef.current;
      if (!container || !contentBody) return;

      const containerHeight = container.clientHeight;
      if (containerHeight <= 0) return;

      // Reserve bottom 10% of the page as protected footer zone (boundary at 90% from top)
      const protectedZoneBoundary = containerHeight * 0.90;

      const containerRect = container.getBoundingClientRect();
      const contentRect = contentBody.getBoundingClientRect();
      const contentBottom = contentRect.bottom - containerRect.top;

      const overflows = contentBody.scrollHeight > contentBody.clientHeight + 2;
      const wouldEnterProtectedZone =
        contentBottom >= protectedZoneBoundary - 4 ||
        overflows ||
        flights.length >= 4;

      if (wouldEnterProtectedZone) {
        setIsDynamicProtectedZoneActive(true);
      } else if (flights.length <= 2 && contentBottom < protectedZoneBoundary - 25 && !overflows) {
        setIsDynamicProtectedZoneActive(false);
      }
    };

    checkFooterProtection();

    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      const observer = new ResizeObserver(() => {
        checkFooterProtection();
      });
      observer.observe(containerRef.current);
      if (contentBodyRef.current) {
        observer.observe(contentBodyRef.current);
      }
      return () => observer.disconnect();
    }
  }, [flights, settings, flightFontSize, destFontSize]);

  const shouldHideFrontFooter =
    settings.showFooter === false ||
    isPredictiveFooterProtection ||
    isDynamicProtectedZoneActive;

  // Spacing gap: tighter spacing for higher flight counts to fit on single page
  const spacingGapClass =
    flights.length >= 5
      ? 'gap-1'
      : flights.length === 4
      ? 'gap-1.5'
      : settings.contentSpacing === 'compact'
      ? 'gap-2 sm:gap-3'
      : settings.contentSpacing === 'spacious'
      ? 'gap-6 sm:gap-8'
      : 'gap-4 sm:gap-5';

  const isLandscape = settings.layoutOrientation === 'landscape';

  const previewFrameRef = useRef<HTMLDivElement>(null);
  const [wrapperWidth, setWrapperWidth] = useState<number>(842);

  useLayoutEffect(() => {
    if (isPrintVersion) return;
    const updateWidth = () => {
      if (previewFrameRef.current) {
        const parent = previewFrameRef.current.parentElement;
        const parentW = parent ? parent.clientWidth : 0;
        const selfW = previewFrameRef.current.clientWidth;
        // Prevent circular CSS collapse: use parent width or self width, bounded to normal placard preview size [320px, 842px]
        const measured = Math.max(parentW, selfW);
        if (measured > 0) {
          const clamped = Math.min(Math.max(measured, 320), 842);
          setWrapperWidth(clamped);
        }
      }
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined' && previewFrameRef.current) {
      const observer = new ResizeObserver(() => {
        updateWidth();
      });
      observer.observe(previewFrameRef.current);
      if (previewFrameRef.current.parentElement) {
        observer.observe(previewFrameRef.current.parentElement);
      }
      return () => observer.disconnect();
    }
  }, [isPrintVersion]);

  const canvasScale = wrapperWidth / 1050;
  const canvasHeight = Math.round(wrapperWidth * (742.5 / 1050));

  const renderInnerContent = () => (
    <>
      {/* Top Header Section: Emirates Brand Banner, Title & Inbound Flight */}
      {settings.showHeader !== false && (
        <div className="shrink-0">
          <div className="flex items-start justify-between gap-3 pb-1.5 sm:pb-2">
            {/* Top-Left: Red Emirates Logo Banner */}
            <div className="flex flex-col items-start gap-1.5 shrink-0">
              {/* Official Brand Banner (Emirates / flydubai / Codeshare) */}
              {settings.showEmiratesLogo !== false && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* ... Emirates/FZ logo logic ... */}
                  {flights.some(
                    (f) =>
                      (f.airlineCode || '').toUpperCase() === 'FZ' ||
                      (f.flightNumber || '').toUpperCase().startsWith('FZ')
                  ) &&
                  !flights.some(
                    (f) =>
                      (f.airlineCode || 'EK').toUpperCase() === 'EK' &&
                      !(f.flightNumber || '').toUpperCase().startsWith('FZ')
                  ) ? (
                    <div
                      className="px-3.5 py-1.5 bg-[#00205B] text-white font-sans font-black tracking-wider text-sm sm:text-base shadow-sm print-force-color rounded-sm flex items-center gap-1"
                      style={{ backgroundColor: '#00205B', color: '#FFFFFF' }}
                    >
                      <span className="text-[#EE7100]">fly</span>dubai
                    </div>
                  ) : flights.some(
                      (f) =>
                        (f.airlineCode || '').toUpperCase() === 'FZ' ||
                        (f.flightNumber || '').toUpperCase().startsWith('FZ')
                    ) &&
                    flights.some(
                      (f) =>
                        (f.airlineCode || 'EK').toUpperCase() === 'EK' &&
                        !(f.flightNumber || '').toUpperCase().startsWith('FZ')
                    ) ? (
                    <>
                      <div
                        className="px-3 py-1.5 bg-[#D71921] text-white font-serif font-black tracking-wider text-xs sm:text-sm shadow-sm print-force-color rounded-sm"
                        style={{ backgroundColor: '#D71921', color: '#FFFFFF' }}
                      >
                        Emirates
                      </div>
                      <div
                        className="px-2.5 py-1.5 bg-[#00205B] text-white font-sans font-black tracking-wider text-xs sm:text-sm shadow-sm print-force-color rounded-sm flex items-center gap-0.5"
                        style={{ backgroundColor: '#00205B', color: '#FFFFFF' }}
                      >
                        <span className="text-[#EE7100]">fly</span>dubai
                      </div>
                    </>
                  ) : (
                    <div
                      className="px-3.5 py-1.5 bg-[#D71921] text-white font-serif font-black tracking-wider text-sm sm:text-base shadow-sm print-force-color rounded-sm"
                      style={{ backgroundColor: '#D71921', color: '#FFFFFF' }}
                    >
                      Emirates
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Central Title */}
            <div className="flex-1 text-center px-2 flex flex-col items-center justify-center">
              <h1
                className={`${weightClass} font-sans tracking-tight text-amber-600 dark:text-amber-400 uppercase leading-none`}
                style={{
                  fontSize:
                    settings.headerFontSize === 'sm'
                      ? '1.15rem'
                      : settings.headerFontSize === 'lg'
                      ? '2rem'
                      : '1.5rem',
                }}
              >
                {settings.customHeaderTitle
                  ? settings.customHeaderTitle.toUpperCase()
                  : mode === 'PASSENGER_NAME'
                  ? 'PASSENGER ASSIST'
                  : effectiveHeaderTitle}
              </h1>
              {settings.customSubHeaderTitle && (
                <p className="text-[10px] sm:text-xs font-mono font-bold text-neutral-700 tracking-wider uppercase mt-1">
                  {settings.customSubHeaderTitle.toUpperCase()}
                </p>
              )}
            </div>

            {/* Top-Right: Compact Two-Line Inbound Flight & Arrival Gate */}
            <div className="shrink-0 flex flex-col items-start text-left gap-0 leading-tight">
              {settings.showInbound !== false && (
                <>
                  <div className="text-base sm:text-xl md:text-2xl font-black font-mono tracking-tight text-black uppercase whitespace-nowrap leading-none">
                    {inboundHeaderInfo.line1}
                  </div>
                  <div className="text-xs sm:text-sm md:text-base font-bold font-mono tracking-tight text-neutral-900 uppercase whitespace-nowrap leading-tight mt-0.5">
                    {inboundHeaderInfo.line2}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* New Operational Row: Remarks ────────── PAGE X OF Y */}
          <div className="flex items-center gap-3 py-1 sm:py-1.5">
              {settings.showRemarks !== false && remarks && (
                  <div className="text-[10px] sm:text-xs font-mono font-bold text-neutral-800 uppercase tracking-wider shrink-0">
                      {remarks.toUpperCase()}
                  </div>
              )}
              {/* The divider line acting as spacer */}
              <div className="flex-1 border-b-2 sm:border-b-4 border-black my-auto mx-2" />
              <div className="text-[10px] sm:text-xs font-mono font-bold text-neutral-800 uppercase tracking-wider shrink-0">
                  PAGE {pageNumber} OF {totalPages}
              </div>
          </div>
        </div>
      )}

      {/* Center Body: Flights / Destinations / Passenger Content */}
      <div
        ref={contentBodyRef}
        className={`flex-1 flex flex-col ${
          shouldHideFrontFooter ? 'justify-around' : 'justify-center'
        } py-1.5 sm:py-2.5 my-auto min-h-0 h-full`}
      >
        {!hasAnyData ? (
          <div className="text-center py-10 text-neutral-400 font-mono text-sm">
            <p className="font-bold uppercase tracking-wider text-neutral-500">
              No Live Records Available
            </p>
            <p className="text-xs text-neutral-400 mt-1">
              Enter operational flight details or select from Live Feed on the left
            </p>
          </div>
        ) : mode === 'PASSENGER_NAME' ? (
          /* Passenger Name Placard Layout */
          <div className="flex flex-col items-center justify-center text-center py-6 px-4">
            {passengerTitle && (
              <span className="text-xs sm:text-sm font-mono font-black tracking-widest text-neutral-600 uppercase mb-1">
                {passengerTitle.toUpperCase()}
              </span>
            )}
            <div
              className={`${weightClass} font-sans uppercase tracking-tight text-black leading-none break-words max-w-full`}
              style={{ fontSize: `${Math.round(48 * scaleFactor)}px` }}
            >
              {passengerName ? passengerName.toUpperCase() : ''}
            </div>

            {/* Transfer Flight Info if provided */}
            {(flights[0]?.flightNumber || (showGate && flights[0]?.gate) || flights[0]?.fullDestination || flights[0]?.passengerInfo) && (
              <div className="mt-6 pt-4 border-t-2 border-black w-full max-w-lg flex items-center justify-around font-mono flex-wrap gap-3">
                {flights[0]?.flightNumber && (
                  <div>
                    <span className="text-[10px] text-neutral-500 uppercase font-bold block">FLIGHT</span>
                    <strong 
                      className="font-black text-black"
                      style={{ fontSize: `${flightFontSize}px` }}
                    >
                      {(() => {
                        const f = flights[0];
                        let a = (f.airlineCode && f.airlineCode.trim() ? f.airlineCode : 'EK').toUpperCase();
                        let num = f.flightNumber ? f.flightNumber.replace(/\s*Z$/i, '').trim().toUpperCase() : '';
                        while (/^[A-Z]{2}(\s+|$)/i.test(num)) {
                          const match = num.match(/^([A-Z]{2})\s*/i);
                          if (match) {
                            a = match[1].toUpperCase();
                            num = num.slice(match[0].length).trim();
                          } else {
                            break;
                          }
                        }
                        const gluedMatch = num.match(/^(?=[A-Z0-9]*[A-Z])([A-Z0-9]{2})(\d+.*)$/i);
                        if (gluedMatch) {
                          a = gluedMatch[1].toUpperCase();
                          num = gluedMatch[2].trim();
                        }
                        if (a && num.startsWith(a)) {
                          num = num.slice(a.length).trim();
                        }
                        return `${a} ${num.replace(/[^A-Z0-9]/g, '')}`;
                      })()}
                    </strong>
                  </div>
                )}
                {showGate && flights[0]?.gate && (
                  <div>
                    <span className="text-[10px] text-neutral-500 uppercase font-bold block">GATE</span>
                    <strong 
                      className="font-black text-black"
                      style={{ fontSize: `${Math.round(destFontSize * 0.7)}px` }}
                    >
                      {flights[0].gate.toUpperCase()}
                    </strong>
                  </div>
                )}
                {(flights[0].isManualDestinationOverride
                  ? Boolean(flights[0].fullDestination?.trim())
                  : Boolean(flights[0].fullDestination || flights[0].destinationCode)) && (() => {
                  const paxDestFontSize = getDestFontSizePx(flights[0]);
                  return (
                    <div className="min-w-0 max-w-full">
                      <span className="text-[10px] text-neutral-500 uppercase font-bold block">DESTINATION</span>
                      <div
                        className="font-black text-black uppercase leading-tight max-w-full"
                        style={{
                          fontSize: `${paxDestFontSize}px`,
                        }}
                      >
                        {renderDestinationContent(flights[0], {
                          fontSizePx: paxDestFontSize,
                          align: 'center',
                          fallbackAvailableWidthPx: 480,
                        })}
                      </div>
                    </div>
                  );
                })()}
                {flights[0].passengerInfo && (
                  <div>
                    <span className="text-[10px] text-neutral-500 uppercase font-bold block">PAX INFO</span>
                    <span className="px-2.5 py-0.5 bg-black text-white font-mono font-black text-xs sm:text-sm tracking-wider uppercase rounded shadow-sm inline-block print-force-color">
                      {formatPaxBadge(flights[0].passengerInfo)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Flight Placard Blocks Layout with user-configured font sizing and continuous numbering */
          <div className={`flex flex-col justify-around ${spacingGapClass} h-full`}>
            {flights.map((flight, idx) => {
              const destNumber = (flight as any)?._originalIndex !== undefined
                ? (flight as any)._originalIndex + 1
                : destinationStartIndex + idx;
              let airline = (flight.airlineCode && flight.airlineCode.trim() ? flight.airlineCode : 'EK').toUpperCase();
              let rawFlt = flight.flightNumber ? flight.flightNumber.replace(/\s*Z$/i, '').trim().toUpperCase() : '';

              while (/^[A-Z]{2}(\s+|$)/i.test(rawFlt)) {
                const match = rawFlt.match(/^([A-Z]{2})\s*/i);
                if (match) {
                  airline = match[1].toUpperCase();
                  rawFlt = rawFlt.slice(match[0].length).trim();
                } else {
                  break;
                }
              }
              const gluedMatch = rawFlt.match(/^(?=[A-Z0-9]*[A-Z])([A-Z0-9]{2})(\d+.*)$/i);
              if (gluedMatch) {
                airline = gluedMatch[1].toUpperCase();
                rawFlt = gluedMatch[2].trim();
              }
              if (airline && rawFlt.startsWith(airline)) {
                rawFlt = rawFlt.slice(airline.length).trim();
              }

              const fltNum = rawFlt.replace(/[^A-Z0-9]/g, '');
              const gate = showGate && flight.gate ? flight.gate.toUpperCase() : '';
              const dest = formatPlacardDestinationDisplay(
                flight.destinationCode,
                flight.fullDestination,
                flight.isManualDestinationOverride
              );
              const isMultiDest = isMultiDestinationText(dest, flight);
              const misconnectRaw = flight.isManualDestinationOverride
                ? DestinationLookupService.parseMisconnectDestinations('', flight.fullDestination)
                : DestinationLookupService.parseMisconnectDestinations(flight.destinationCode, flight.fullDestination);
              const misconnect = misconnectRaw
                ? {
                    left: formatPlacardDestinationDisplay(
                      flight.isManualDestinationOverride ? undefined : flight.destinationCode?.split('//')[0],
                      misconnectRaw.left,
                      flight.isManualDestinationOverride
                    ),
                    right: formatPlacardDestinationDisplay(
                      flight.isManualDestinationOverride ? undefined : flight.destinationCode?.split('//')[1],
                      misconnectRaw.right,
                      flight.isManualDestinationOverride
                    ),
                  }
                : null;

              const isCentered =
                settings.contentAlignment === 'center' ||
                (flights.length === 1 && settings.autoCenterSingleDest !== false);
              const hasFlightOrGate = Boolean(fltNum || gate);
              const etdText = flight.showEtd && flight.etd ? formatEtdDisplay(flight.etd) : '';
              const renderPaxAndEtd = (alignment: 'start' | 'center' | 'end', inline = false) => (
                <div
                  className={`${inline ? 'inline-flex' : 'flex'} flex-col ${
                    alignment === 'start'
                      ? 'items-start'
                      : alignment === 'center'
                      ? 'items-center'
                      : 'items-end'
                  } gap-0.5`}
                >
                  {renderPaxBadge(flight.passengerInfo)}
                  {etdText && (
                    <span className="text-[10px] sm:text-xs font-mono font-bold text-black leading-none whitespace-nowrap">
                      ETD {etdText}
                    </span>
                  )}
                </div>
              );

              return (
                <div
                  key={idx}
                  className={`flex flex-col justify-center ${
                    idx > 0
                      ? flights.length <= 2
                        ? 'border-t-4 border-black pt-3'
                        : flights.length <= 4
                        ? 'border-t-2 border-black pt-2'
                        : 'border-t border-black/80 pt-1.5'
                      : ''
                  }`}
                  style={{ textAlign: isCentered ? 'center' : 'left' }}
                >
                  {misconnect ? (
                    <div className="flex flex-col w-full py-1">
                      {(flight.passengerInfo || etdText) && (
                        <div
                          className={`flex ${
                            paxPos === 'below-left'
                              ? 'justify-start'
                              : paxPos === 'below'
                              ? isCentered
                                ? 'justify-center'
                                : 'justify-end'
                              : 'justify-end'
                          } mb-1`}
                        >
                          {renderPaxAndEtd('end')}
                        </div>
                      )}
                      <div className="w-full flex items-start justify-between gap-4">
                        <div className="text-left flex-1 min-w-0">
                          {flight.leftFlightNumber && (
                            <div 
                              className={`font-mono ${weightClass} text-black uppercase tracking-tight mb-0.5`}
                              style={{ fontSize: `${flightFontSize}px` }}
                            >
                              {flight.leftFlightNumber}
                            </div>
                          )}
                          <div
                            className={`${weightClass} font-sans tracking-wide text-black uppercase leading-tight break-words text-left`}
                            style={{
                              fontSize: `${getDestFontSizePx(flight)}px`,
                              lineHeight: 1.15,
                            }}
                          >
                            {misconnect.left}
                          </div>
                        </div>
                        <div className="text-right flex-1 min-w-0">
                          {flight.rightFlightNumber && (
                            <div 
                              className={`font-mono ${weightClass} text-black uppercase tracking-tight mb-0.5`}
                              style={{ fontSize: `${flightFontSize}px` }}
                            >
                              {flight.rightFlightNumber}
                            </div>
                          )}
                          <div
                            className={`${weightClass} font-sans tracking-wide text-black uppercase leading-tight break-words text-right`}
                            style={{
                              fontSize: `${getDestFontSizePx(flight)}px`,
                              lineHeight: 1.15,
                            }}
                          >
                            {misconnect.right}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : hasFlightOrGate ? (
                    <div className="flex flex-col w-full">
                      <div
                        className={`flex items-center ${
                          isCentered ? 'justify-center' : 'justify-between'
                        } gap-2 flex-wrap`}
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-neutral-900 text-base sm:text-xl shrink-0">
                            {destNumber}.
                          </span>
                          <div
                            className={`${weightClass} font-sans tracking-tight text-black flex items-center gap-1.5 sm:gap-2 flex-wrap`}
                            style={{ fontSize: `${flightFontSize}px`, lineHeight: 1.15 }}
                          >
                            {fltNum && <span>{airline} {fltNum}</span>}
                            {fltNum && gate && (
                              <span className="mx-1 sm:mx-2 text-neutral-400 font-normal">-</span>
                            )}
                            {gate && <span>GATE {gate}</span>}

                            {/* Inline PAX Badge */}
                            {(flight.passengerInfo || etdText) && paxPos === 'inline' && (
                              <div className="ml-1 sm:ml-2">
                                {renderPaxAndEtd('start', true)}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Top-Right PAX Badge */}
                        {(flight.passengerInfo || etdText) && (paxPos === 'top-right' || !paxPos) && (
                          <div className={`${isCentered ? 'mt-0.5' : 'ml-auto'} flex flex-col items-end`}>
                            {renderPaxAndEtd('end')}
                          </div>
                        )}
                      </div>

                      <div className="mt-0.5 pl-5 sm:pl-7 min-w-0">
                        {(() => {
                          const rowDestFontSize = getDestFontSizePx(flight);
                          return (
                            <div
                              className={`${weightClass} font-sans tracking-wide text-black uppercase leading-tight min-w-0 ${
                                isMultiDest ? 'whitespace-nowrap overflow-hidden' : 'break-words'
                              }`}
                              style={{ fontSize: `${rowDestFontSize}px`, lineHeight: 1.1 }}
                            >
                              {renderDestinationContent(flight, {
                                fontSizePx: rowDestFontSize,
                                align: isCentered ? 'center' : 'left',
                                fallbackAvailableWidthPx: 974,
                              })}
                            </div>
                          );
                        })()}

                        {/* Below or Below-Left PAX Badge */}
                        {(flight.passengerInfo || etdText) && (paxPos === 'below' || paxPos === 'below-left') && (
                          <div
                            className={`mt-1 flex ${
                              paxPos === 'below'
                                ? isCentered
                                  ? 'justify-center'
                                  : 'justify-end'
                                : 'justify-start'
                            }`}
                          >
                            {renderPaxAndEtd(
                              paxPos === 'below' && isCentered ? 'center' : paxPos === 'below-left' ? 'start' : 'end'
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col w-full py-0.5 min-w-0">
                      <div
                        className={`flex items-center ${
                          isCentered ? 'justify-center' : 'justify-between'
                        } gap-3 w-full min-w-0 ${isMultiDest ? 'flex-nowrap' : 'flex-wrap'}`}
                      >
                        <div
                          className={`flex items-baseline gap-2.5 sm:gap-3.5 min-w-0 flex-1 ${
                            isCentered ? 'justify-center' : ''
                          } ${isMultiDest ? 'flex-nowrap' : 'flex-wrap'}`}
                        >
                          {(() => {
                            const rowDestFontSize = getDestFontSizePx(flight);
                            const hasSidePax = Boolean(
                              (flight.passengerInfo || etdText) && (paxPos === 'top-right' || paxPos === 'inline' || !paxPos)
                            );
                            return (
                              <div
                                className={`${weightClass} font-sans tracking-wide text-black uppercase leading-tight min-w-0 ${
                                  paxPos === 'inline' ? 'shrink' : 'flex-1'
                                } ${
                                  isMultiDest ? 'whitespace-nowrap overflow-hidden' : 'break-words'
                                }`}
                                style={{
                                  fontSize: `${rowDestFontSize}px`,
                                  lineHeight: 1.15,
                                }}
                              >
                                {renderDestinationContent(flight, {
                                  fontSizePx: rowDestFontSize,
                                  align: isCentered ? 'center' : 'left',
                                  fallbackAvailableWidthPx: hasSidePax ? 740 : 900,
                                })}
                              </div>
                            );
                          })()}

                          {/* Inline PAX Badge */}
                          {(flight.passengerInfo || etdText) && paxPos === 'inline' && (
                            <div className="ml-2 shrink-0">
                              {renderPaxAndEtd('start', true)}
                            </div>
                          )}
                        </div>

                        {/* Top-Right PAX Badge */}
                        {(flight.passengerInfo || etdText) && (paxPos === 'top-right' || !paxPos) && (
                          <div className={`shrink-0 ${isCentered ? 'mt-1' : 'ml-auto'} flex flex-col items-end`}>
                            {renderPaxAndEtd('end')}
                          </div>
                        )}
                      </div>

                      {/* Below or Below-Left PAX Badge */}
                      {(flight.passengerInfo || etdText) && (paxPos === 'below' || paxPos === 'below-left') && (
                        <div
                          className={`mt-1 pl-6 sm:pl-8 flex ${
                            paxPos === 'below'
                              ? isCentered
                                ? 'justify-center'
                                : 'justify-end'
                              : 'justify-start'
                          }`}
                        >
                          {renderPaxAndEtd(
                            paxPos === 'below' && isCentered ? 'center' : paxPos === 'below-left' ? 'start' : 'end'
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Footer Section: Operational Remarks & DXB AOCC Stamp */}
      {!shouldHideFrontFooter && settings.showFooter !== false && (
        <div className="border-t-2 border-neutral-300 pt-2 shrink-0 flex items-center justify-between text-[9px] sm:text-[11px] font-mono text-neutral-600">
          <div className="flex items-center gap-2">
            <span className="font-bold text-black uppercase">DUBAI AIRPORTS AOCC</span>
            <span>•</span>
            <span>HIGH-PRIORITY PASSENGER TRANSFER</span>
          </div>
          <div className="font-bold text-neutral-900 print-force-color">
            PAGE {pageNumber} OF {totalPages}
          </div>
          <div className="font-bold text-black">
            {new Date().toLocaleTimeString('en-GB', { hour12: false })} GST
          </div>
        </div>
      )}
    </>
  );

  // Exact physical-to-logical ratio mapping 1050px x 742.5px onto A4 Landscape (297mm x 210mm = 1122.52px x 793.70px at 96dpi)
  const PRINT_CANVAS_SCALE = 1.06895;

  if (isPrintVersion) {
    return (
      <div
        ref={containerRef}
        id="printable-placard-print-canvas"
        className="placard-print-canvas bg-white text-black font-sans flex flex-col justify-between p-6"
        style={{
          width: '1050px',
          height: '742.5px',
          transform: `scale(${PRINT_CANVAS_SCALE})`,
          transformOrigin: 'top left',
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          color: '#000000',
          position: 'absolute',
          top: 0,
          left: 0,
        }}
      >
        {renderInnerContent()}
      </div>
    );
  }

  return (
    <div
      ref={previewFrameRef}
      className="placard-print-sheet w-full max-w-[842px] mx-auto shrink-0 shadow-2xl rounded-sm border border-neutral-300 relative bg-white overflow-hidden selection:bg-neutral-300 selection:text-black"
      style={{
        height: `${canvasHeight}px`,
        aspectRatio: '297 / 210',
        boxSizing: 'border-box',
      }}
    >
      <div
        ref={containerRef}
        id="printable-placard-boundary"
        className="placard-print-sheet bg-white text-black font-sans flex flex-col justify-between p-6 select-text"
        style={{
          width: '1050px',
          height: '742.5px',
          transform: `scale(${canvasScale})`,
          transformOrigin: 'top left',
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          color: '#000000',
          position: 'absolute',
          top: 0,
          left: 0,
        }}
      >
        {renderInnerContent()}
      </div>
    </div>
  );
};
