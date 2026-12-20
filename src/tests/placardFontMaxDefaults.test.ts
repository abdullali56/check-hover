/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_PLACARD_STYLING,
  PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS,
  createDefaultPlacardStylingForFlightCount,
  getPlacardFontMaxDefaults,
  getPlacardLayoutFlightCount,
  resolvePlacardLayoutFontMaxUpdate,
} from '../types/placard';
import { PRESET_LAYOUT_PROFILES } from '../components/placard/PlacardDesignerSettingsTab';
import {
  PlacardPreview,
  computeDestFontSizePx,
  computeFlightFontSizePx,
  formatPlacardDestinationDisplay,
} from '../components/placard/PlacardPreview';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

const EXPECTED_DEFAULTS: Record<number, { flightFontScale: number; destFontScale: number }> = {
  1: { flightFontScale: 190, destFontScale: 90 },
  2: { flightFontScale: 190, destFontScale: 105 },
  3: { flightFontScale: 165, destFontScale: 110 },
  4: { flightFontScale: 175, destFontScale: 80 },
};

function extractFontSizesPx(markup: string): number[] {
  return Array.from(markup.matchAll(/font-size:\s*(\d+)px/g)).map((m) => parseInt(m[1], 10));
}

function run() {
  console.log('\n=== Paging Placard FLT MAX / DEST MAX Defaults Tests ===');

  // 1. Mandatory defaults map
  for (const count of [1, 2, 3, 4]) {
    const expected = EXPECTED_DEFAULTS[count];
    const actual = PLACARD_FLIGHT_COUNT_FONT_MAX_DEFAULTS[count];
    assert(
      actual?.flightFontScale === expected.flightFontScale && actual?.destFontScale === expected.destFontScale,
      `${count} flight layout defaults are FLT MAX ${expected.flightFontScale}% / DEST MAX ${expected.destFontScale}%`
    );
    assert(
      getPlacardFontMaxDefaults(count)?.flightFontScale === expected.flightFontScale &&
        getPlacardFontMaxDefaults(count)?.destFontScale === expected.destFontScale,
      `getPlacardFontMaxDefaults(${count}) returns the mandatory values`
    );
  }
  assert(getPlacardFontMaxDefaults(5) === null, 'No defaults override 5+ flight layouts');
  assert(getPlacardFontMaxDefaults(0) === null, 'No defaults for empty placard');

  // 2. Blueprint profiles carry the same mandatory defaults
  for (const count of [1, 2, 3, 4]) {
    const profile = PRESET_LAYOUT_PROFILES.find((p) => p.count === count);
    const expected = EXPECTED_DEFAULTS[count];
    assert(Boolean(profile), `Blueprint profile for ${count} flight(s) exists`);
    assert(
      profile?.recommendedStyling.flightFontScale === expected.flightFontScale &&
        profile?.recommendedStyling.destFontScale === expected.destFontScale,
      `Blueprint ${count}-flight profile recommendedStyling uses FLT MAX ${expected.flightFontScale}% / DEST MAX ${expected.destFontScale}%`
    );
  }
  const profile5 = PRESET_LAYOUT_PROFILES.find((p) => p.count === 5);
  assert(
    profile5?.recommendedStyling.flightFontScale === undefined &&
      profile5?.recommendedStyling.destFontScale === undefined,
    'Blueprint 5+ profile does not claim a 1-4 flight default'
  );

  // 3. Automatic application + manual adjustment preservation + layout switching
  let settings = { ...DEFAULT_PLACARD_STYLING };
  for (const count of [1, 2, 3, 4]) {
    const updated = resolvePlacardLayoutFontMaxUpdate(settings, count);
    const expected = EXPECTED_DEFAULTS[count];
    assert(
      updated?.flightFontScale === expected.flightFontScale &&
        updated?.destFontScale === expected.destFontScale &&
        updated?.fontMaxDefaultsLayout === count,
      `Selecting ${count}-flight layout applies FLT MAX ${expected.flightFontScale}% / DEST MAX ${expected.destFontScale}%`
    );
    settings = updated as any;
    assert(
      resolvePlacardLayoutFontMaxUpdate(settings, count) === null,
      `Re-selecting same ${count}-flight layout does not overwrite current values`
    );
    // Manual adjustment on same layout persists
    const manual = { ...settings, flightFontScale: 130, destFontScale: 95 };
    assert(
      resolvePlacardLayoutFontMaxUpdate(manual, count) === null,
      `Manual FLT/DEST adjustment for ${count}-flight layout is preserved`
    );
  }
  // Switching from 4 to 2 re-applies 2-flight defaults even after manual edits
  const manualOn4 = { ...settings, flightFontScale: 120, destFontScale: 75 };
  const switchedTo2 = resolvePlacardLayoutFontMaxUpdate(manualOn4, 2);
  assert(
    switchedTo2?.flightFontScale === 190 && switchedTo2?.destFontScale === 105,
    'Switching from 4-flight to 2-flight layout applies 2-flight defaults'
  );

  // 4. Reset restores exact mandatory defaults for the active flight count
  for (const count of [1, 2, 3, 4]) {
    const reset = createDefaultPlacardStylingForFlightCount(count);
    const expected = EXPECTED_DEFAULTS[count];
    assert(
      reset.flightFontScale === expected.flightFontScale &&
        reset.destFontScale === expected.destFontScale &&
        reset.fontMaxDefaultsLayout === count,
      `Reset to Default restores FLT MAX ${expected.flightFontScale}% / DEST MAX ${expected.destFontScale}% for ${count} flight(s)`
    );
  }
  const resetWithoutCount = createDefaultPlacardStylingForFlightCount(0);
  assert(
    resetWithoutCount.flightFontScale === DEFAULT_PLACARD_STYLING.flightFontScale &&
      resetWithoutCount.destFontScale === DEFAULT_PLACARD_STYLING.destFontScale,
    'Reset without a 1-4 layout keeps the base defaults'
  );

  // 5. Layout flight-count detection
  const emptyFlights = [{ airlineCode: 'EK', flightNumber: '', destinationCode: '', fullDestination: '', gate: '', passengerInfo: '' }];
  assert(getPlacardLayoutFlightCount(emptyFlights) === 1, 'One empty row is detected as a 1-flight layout');
  assert(
    getPlacardLayoutFlightCount([
      { airlineCode: 'EK', flightNumber: '302', destinationCode: 'PVG', fullDestination: 'SHANGHAI', gate: 'C13', passengerInfo: '' },
      { airlineCode: 'EK', flightNumber: '', destinationCode: '', fullDestination: '', gate: '', passengerInfo: '' },
    ]) === 1,
    'Only valid filled rows count toward the layout flight count'
  );

  // 6. Live preview and print use the configured maximums and real example flights
  for (const count of [1, 2, 3, 4]) {
    const profile = PRESET_LAYOUT_PROFILES.find((p) => p.count === count)!;
    const expected = EXPECTED_DEFAULTS[count];
    const layoutStyling = {
      ...createDefaultPlacardStylingForFlightCount(count),
      fontScale: 100,
      flightFontSize: 'md' as const,
      destFontSize: 'lg' as const,
    };
    const state = {
      inboundFlight: profile.exampleInbound,
      placardType: profile.examplePlacardType,
      remarks: profile.exampleRemarks,
      flights: profile.exampleFlights,
    };

    const maxFlightPx = Math.round(16 * (layoutStyling.fontScale / 100) * (expected.flightFontScale / 100));
    const maxDestPx = Math.round(40 * (layoutStyling.fontScale / 100) * (expected.destFontScale / 100));
    const flightPx = computeFlightFontSizePx(layoutStyling, count);
    const destPx = computeDestFontSizePx(layoutStyling, count);

    assert(
      flightPx <= maxFlightPx && destPx <= maxDestPx,
      `${count}-flight rendered sizes never exceed FLT MAX ${expected.flightFontScale}% / DEST MAX ${expected.destFontScale}% (flight ${flightPx}px <= ${maxFlightPx}px, dest ${destPx}px <= ${maxDestPx}px)`
    );
    if (count <= 3) {
      assert(flightPx === maxFlightPx && destPx === maxDestPx, `${count}-flight preview uses the configured maximum scaling`);
    }

    const previewHtml = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state,
        settings: layoutStyling,
      })
    );
    const printHtml = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state,
        settings: layoutStyling,
        isPrintVersion: true,
      })
    );

    const previewSizes = extractFontSizesPx(previewHtml);
    const printSizes = extractFontSizesPx(printHtml);
    assert(previewSizes.includes(flightPx) && previewSizes.includes(destPx), `${count}-flight live preview markup uses computed max font sizes`);
    assert(printSizes.includes(flightPx) && printSizes.includes(destPx), `${count}-flight print markup uses the same font sizes as preview`);

    const firstFlight = profile.exampleFlights[0];
    const destDisplay = formatPlacardDestinationDisplay(firstFlight.destinationCode, firstFlight.fullDestination);
    const keyTexts = [
      firstFlight.flightNumber,
      destDisplay.split('/')[0].trim().split(' ')[0],
      firstFlight.gate,
    ].filter(Boolean);
    assert(
      keyTexts.every((t) => previewHtml.toUpperCase().includes(t.toUpperCase()) && printHtml.toUpperCase().includes(t.toUpperCase())),
      `${count}-flight preview and print keep flight, gate and destination text visible`
    );
  }

  // 7. Manual lower value applies below max and never exceeds configured maximum
  const manualLower = {
    ...createDefaultPlacardStylingForFlightCount(3),
    fontScale: 100,
    flightFontSize: 'md' as const,
    destFontSize: 'lg' as const,
    flightFontScale: 120,
    destFontScale: 90,
  };
  assert(
    computeFlightFontSizePx(manualLower, 3) < computeFlightFontSizePx({ ...manualLower, flightFontScale: 165 }, 3),
    'Manual FLT MAX reduction produces a smaller rendered flight font'
  );
  assert(
    computeDestFontSizePx(manualLower, 3) < computeDestFontSizePx({ ...manualLower, destFontScale: 110 }, 3),
    'Manual DEST MAX reduction produces a smaller rendered destination font'
  );

  console.log(`\nPaging Placard FLT/DEST Max Defaults tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

run();
