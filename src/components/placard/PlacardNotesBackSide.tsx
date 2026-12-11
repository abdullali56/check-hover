/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useLayoutEffect } from 'react';
import { PlacardFormState } from '../../types/placard';

export interface PlacardNotesBackSideProps {
  state: PlacardFormState;
  pageNumber?: number;
  totalPages?: number;
  isPrintVersion?: boolean;
}

export const PlacardNotesBackSide: React.FC<PlacardNotesBackSideProps> = ({
  state,
  pageNumber = 1,
  totalPages = 1,
  isPrintVersion = false,
}) => {
  const { inboundFlight, placardType, notes } = state;

  const formattedInbound = inboundFlight
    ? inboundFlight.toUpperCase().startsWith('I/B')
      ? inboundFlight.toUpperCase()
      : /^\d+$/.test(inboundFlight.trim())
      ? `I/B EK${inboundFlight.trim()}`
      : `I/B ${inboundFlight.trim().toUpperCase()}`
    : 'I/B ———';

  const previewFrameRef = useRef<HTMLDivElement>(null);
  const [wrapperWidth, setWrapperWidth] = useState<number>(842);

  useLayoutEffect(() => {
    if (isPrintVersion) return;
    const updateWidth = () => {
      if (previewFrameRef.current) {
        const w = previewFrameRef.current.clientWidth;
        if (w > 0) {
          setWrapperWidth(w);
        }
      }
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined' && previewFrameRef.current) {
      const observer = new ResizeObserver(() => updateWidth());
      observer.observe(previewFrameRef.current);
      return () => observer.disconnect();
    }
  }, [isPrintVersion]);

  const canvasScale = wrapperWidth / 1050;
  const canvasHeight = Math.round(wrapperWidth * (742.5 / 1050));

  const renderInnerContent = () => (
    <>
      {/* Top Header Area */}
      <div className="shrink-0">
        <div className="border-b-2 border-black pb-3 mb-4 flex items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-lg sm:text-2xl font-black tracking-tight uppercase text-black font-mono">
              NOTES (VERIFICATION / REFERENCE)
            </h1>
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-neutral-800 uppercase font-mono">
              <span>{placardType || 'CONNECTIONS'}</span>
              <span>•</span>
              <span>{formattedInbound}</span>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="px-3 py-1 bg-black text-white font-black text-xs sm:text-sm uppercase rounded print-force-color font-mono">
              PAGE {pageNumber} OF {totalPages}
            </span>
          </div>
        </div>
      </div>

      {/* Main Body: Preserving EXACT formatting with white-space: pre */}
      <div className="flex-1 my-auto py-2 w-full overflow-x-auto">
        {notes && notes.length > 0 ? (
          <pre
            className="w-full text-black bg-white text-left text-xs sm:text-sm leading-tight border border-neutral-300 p-4 rounded font-mono"
            style={{
              fontFamily: 'Consolas, "Courier New", monospace',
              whiteSpace: 'pre',
              wordBreak: 'normal',
              overflowWrap: 'normal',
              color: '#000000',
              backgroundColor: '#FFFFFF',
              margin: 0,
            }}
          >
            {notes}
          </pre>
        ) : (
          <div className="p-8 text-center text-neutral-400 italic border border-dashed border-neutral-300 rounded text-xs sm:text-sm font-mono">
            No verification or operational reference notes entered for this page.
          </div>
        )}
      </div>

      {/* Bottom Footer Area */}
      <div className="border-t-2 border-neutral-300 pt-2 mt-4 shrink-0 flex items-center justify-between text-[9px] sm:text-[11px] font-mono text-neutral-600">
        <div className="flex items-center gap-2 font-bold text-black uppercase">
          <span>DUBAI AIRPORTS AOCC</span>
          <span>•</span>
          <span>VERIFICATION & OPERATIONAL REFERENCE</span>
        </div>
        <div className="font-bold text-neutral-900 print-force-color">
          PAGE {pageNumber} OF {totalPages}
        </div>
        <div className="font-bold text-black">
          {new Date().toLocaleTimeString('en-GB', { hour12: false })} GST
        </div>
      </div>
    </>
  );

  const PRINT_CANVAS_SCALE = 1.06895;

  if (isPrintVersion) {
    // Log print orientation upon render
    console.log('Print Layout Validation', {
      frontRotation: '0deg',
      backRotation: '0deg',
      orientation: 'Landscape',
      duplexMode: 'Enabled',
      printTemplate: 'PlacardNotesBackSide',
    });
    
    return (
      <div
        id="printable-placard-notes-print-canvas"
        className="placard-print-canvas bg-white text-black font-mono flex flex-col justify-between p-6"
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
          fontFamily: 'Consolas, Courier New, monospace',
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
        id="printable-placard-notes-boundary"
        className="placard-print-sheet bg-white text-black font-mono flex flex-col justify-between p-6 select-text"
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
          fontFamily: 'Consolas, Courier New, monospace',
        }}
      >
        {renderInnerContent()}
      </div>
    </div>
  );
};
