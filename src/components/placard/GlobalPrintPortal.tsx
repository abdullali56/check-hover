/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { PlacardFormState, FlightPlacardEntry, getEffectivePageAssignment } from '../../types/placard';
import { PlacardPreview } from './PlacardPreview';
import { PlacardNotesBackSide } from './PlacardNotesBackSide';
import { usePlacardPrintPayload } from '../../utils/liveFlightsStore';
import { WorkspaceSettingsService } from '../../services/WorkspaceSettingsService';

export const GlobalPrintPortal: React.FC = () => {
  const printPayload = usePlacardPrintPayload();

  // Load styling settings: prioritize payload settings if present, else load from storage
  const stylingSettings =
    printPayload?.settings || WorkspaceSettingsService.loadPlacardStyling();

  const state: PlacardFormState = printPayload?.state || {
    inboundFlight: '184',
    placardType: 'CONNECTIONS',
    remarks: '',
    flights: WorkspaceSettingsService.loadPlacardLayout() || [],
  };

  const isMisconnect = state.placardType === 'MISCONNECT';
  const rawFlights = Array.isArray(state.flights) ? state.flights : [];
  const validFlights = rawFlights.filter((f) =>
    Boolean(
      f.destinationCode?.trim() ||
        f.flightNumber?.trim() ||
        f.fullDestination?.trim() ||
        f.isManualDestinationOverride ||
        (!isMisconnect && f.gate?.trim()) ||
        f.passengerInfo?.trim()
    )
  );

  const sourceFlights =
    validFlights.length > 0
      ? validFlights
      : rawFlights.length > 0
      ? rawFlights
      : [
          {
            airlineCode: 'EK',
            flightNumber: '318',
            destinationCode: 'NRT',
            fullDestination: 'TOKYO, NARITA',
            gate: 'B14',
            passengerInfo: 'VIP',
          },
        ];

  // Group sourceFlights by assigned page number (P1, P2, P3, P4, P5)
  const pageGroups = useMemo(() => {
    const map = new Map<number, Array<FlightPlacardEntry & { _originalIndex: number }>>();
    sourceFlights.forEach((flight, idx) => {
      const pageNum = getEffectivePageAssignment(flight, idx);
      if (!map.has(pageNum)) {
        map.set(pageNum, []);
      }
      map.get(pageNum)!.push({ ...flight, _originalIndex: idx });
    });
    return map;
  }, [sourceFlights]);

  const assignedPageNumbers = useMemo(() => {
    const nums = Array.from(pageGroups.keys()).sort((a, b) => a - b);
    return nums.length > 0 ? nums : [1];
  }, [pageGroups]);

  const maxAssignedPageNum = Math.max(...assignedPageNumbers, 1);
  const printNotesOnBack = stylingSettings.printNotesOnBack !== false;

  if (typeof document === 'undefined') return null;

  return createPortal(
    // Rendered off-screen on screen so the same auto-fit measurement runs before printing,
    // and print CSS places it in normal flow exactly at A4 dimensions.
    <div id="placard-print-root" aria-hidden="true" className="fixed -left-[20000px] top-0 print:static print:left-auto">
      {assignedPageNumbers.map((pageNum) => {
        const pageFlights = pageGroups.get(pageNum) || sourceFlights;
        const pageState: PlacardFormState = {
          ...state,
          flights: pageFlights,
        };
        const firstOrigIdx = (pageFlights[0] as any)?._originalIndex ?? 0;

        return (
          <React.Fragment key={`print-page-${pageNum}`}>
            {/* Front Side: Placard Sheet (0° view in Windows system preview) */}
            <div className="placard-print-sheet placard-print-sheet-front">
              <PlacardPreview
                mode={printPayload?.mode || 'GRID_TABLE'}
                state={pageState}
                settings={stylingSettings}
                pageNumber={pageNum}
                totalPages={maxAssignedPageNum}
                destinationStartIndex={firstOrigIdx + 1}
                isPrintVersion={true}
              />
            </div>

            {/* Back Side: Notes Sheet (Rotates 180° for back-side physical printing alignment) */}
            {printNotesOnBack && (
              <div
                className={`placard-print-sheet placard-print-sheet-back ${
                  stylingSettings.rotateBackPage180 !== false || stylingSettings.rotateFrontPage180 === true
                    ? 'placard-print-rotate-180'
                    : ''
                }`}
              >
                <PlacardNotesBackSide
                  state={pageState}
                  pageNumber={pageNum}
                  totalPages={maxAssignedPageNum}
                  isPrintVersion={true}
                />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>,
    document.body
  );
};
