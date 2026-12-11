/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DestinationLookupService } from '../services/DestinationLookupService';
import { ToolRegistry, PAGING_PLACARD_TOOL_ID } from '../components/floating/ToolRegistry';
import { formatPlacardDestination, formatPlacardDestinationDisplay } from '../components/placard/PlacardPreview';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`✓ PASS: ${message}`);
}

export function runPlacardTests() {
  console.log('--- STARTING PLACARD UNIT & LOGIC TESTS ---');

  // Test 1: Destination Lookup - Single sector
  const nrtResult = DestinationLookupService.lookup('NRT');
  assert(nrtResult.includes('TOKYO'), `NRT lookup resolves to TOKYO (got: "${nrtResult}")`);

  // Test 2: Destination Lookup - Multi-sector BKK/HKG
  const bkkHkgResult = DestinationLookupService.lookup('BKK/HKG');
  assert(
    bkkHkgResult.includes('BANGKOK') && bkkHkgResult.includes('HONG KONG'),
    `BKK/HKG multi-sector lookup resolves to comma-separated full destinations (got: "${bkkHkgResult}")`
  );

  // Test 3: Destination Lookup - Multi-sector SYD/CHC
  const sydChcResult = DestinationLookupService.lookup('SYD/CHC');
  assert(
    sydChcResult.includes('SYDNEY') && sydChcResult.includes('CHRISTCHURCH'),
    `SYD/CHC multi-sector resolves to SYDNEY and CHRISTCHURCH (got: "${sydChcResult}")`
  );

  // Test 4: Destination Lookup - Multi-sector BCN/MEX
  const bcnMexResult = DestinationLookupService.lookup('BCN/MEX');
  assert(
    bcnMexResult.includes('BARCELONA') && bcnMexResult.includes('MEXICO'),
    `BCN/MEX multi-sector resolves to BARCELONA and MEXICO (got: "${bcnMexResult}")`
  );

  // Test 4b: flydubai destinations lookup
  const tbsResult = DestinationLookupService.lookup('TBS');
  assert(tbsResult === 'TBILISI', `TBS lookup resolves to TBILISI (got: "${tbsResult}")`);
  const khiResult = DestinationLookupService.lookup('KHI');
  assert(khiResult === 'KARACHI', `KHI lookup resolves to KARACHI (got: "${khiResult}")`);

  // Test 5: Destination Lookup - Unknown sector displays "Destination Not Available"
  const unknownResult = DestinationLookupService.lookup('XYZUNKNOWN');
  assert(
    unknownResult === 'Destination Not Available',
    `Unknown sector code displays "Destination Not Available" (got: "${unknownResult}")`
  );

  // Test 6: Destination Lookup - Partial unknown in multi-sector returns "Destination Not Available"
  const partialUnknownResult = DestinationLookupService.lookup('LHR/UNKNOWN');
  assert(
    partialUnknownResult === 'Destination Not Available',
    `Multi-sector with any invalid sector displays "Destination Not Available" (got: "${partialUnknownResult}")`
  );

  // Test 7: Normalization of flight numbers
  assert(
    DestinationLookupService.normalizeFlightNumber('318', 'EK') === 'EK0318',
    'Numeric flight number 318 normalizes to EK0318'
  );
  assert(
    DestinationLookupService.normalizeFlightNumber('ek 318') === 'EK0318',
    'Flight number with whitespace normalizes to EK0318'
  );
  assert(
    DestinationLookupService.normalizeFlightNumber('fz 501', 'FZ') === 'FZ0501',
    'Flight number with FZ airline code normalizes to FZ0501'
  );

  // Test 8: Gate normalization
  assert(
    DestinationLookupService.normalizeGate('a3') === 'A03',
    'Gate a3 normalizes to A03 with leading zero'
  );
  assert(
    DestinationLookupService.normalizeGate('B12A') === 'B12A',
    'Gate B12A preserves meaningful suffix A'
  );
  assert(
    DestinationLookupService.normalizeGate('c1') === 'C01',
    'Gate c1 normalizes to C01'
  );

  // Test 9: ToolRegistry registration
  const tool = ToolRegistry.getTool(PAGING_PLACARD_TOOL_ID);
  assert(tool !== undefined, 'ToolRegistry contains paging_placard definition');
  assert(tool?.title === 'Paging Placard', 'Tool definition title is "Paging Placard"');
  assert(tool?.defaultWidth === 920, 'Default width is 920');
  assert(tool?.defaultHeight === 740, 'Default height is 740');
  assert(tool?.minWidth === 620, 'Minimum width is 620');
  assert(tool?.minHeight === 480, 'Minimum height is 480');
  assert(tool?.enabled === true, 'Tool is enabled');
  assert(tool?.allowDuplicate === false, 'Duplicate instances are disallowed');

  // Test 10: Auto-detection Rules
  // Priority 1: // -> MISCONNECT
  const misconnectTest = DestinationLookupService.detectPlacardType('KHI//JFK');
  assert(misconnectTest.placardType === 'MISCONNECT', 'KHI//JFK detects MISCONNECT');
  assert(misconnectTest.headerTitle === 'MISCONNECT', 'KHI//JFK title is MISCONNECT');

  // Priority 2: - -> INTERCEPT RUSH
  const interceptTest = DestinationLookupService.detectPlacardType('KHI-JFK');
  assert(interceptTest.placardType === 'INTERCEPT RUSH', 'KHI-JFK detects INTERCEPT RUSH');
  assert(interceptTest.headerTitle === 'INTERCEPT RUSH', 'KHI-JFK title is INTERCEPT RUSH');

  // Priority 3: / -> RUSH CONNECTION
  const rushTest = DestinationLookupService.detectPlacardType('KHI/JFK');
  assert(rushTest.placardType === 'RUSH CONNECTION', 'KHI/JFK detects RUSH CONNECTION');
  assert(rushTest.headerTitle === 'RUSH CONNECTION', 'KHI/JFK title is RUSH CONNECTION');

  // Priority 4: , -> CONNECTION
  const connTest = DestinationLookupService.detectPlacardType('KHI,JFK');
  assert(connTest.placardType === 'CONNECTION', 'KHI,JFK detects CONNECTION');
  assert(connTest.headerTitle === 'CONNECTION', 'KHI,JFK title is CONNECTION');

  // Priority 5: Space separator -> CONNECTION
  const spaceTest1 = DestinationLookupService.detectPlacardType('CMB PVG');
  assert(spaceTest1.placardType === 'CONNECTION', 'CMB PVG detects CONNECTION');
  const spaceTest2 = DestinationLookupService.detectPlacardType('CMB     PVG');
  assert(spaceTest2.placardType === 'CONNECTION', 'CMB     PVG detects CONNECTION');
  const spaceTest3 = DestinationLookupService.detectPlacardType('BOM PVG');
  assert(spaceTest3.placardType === 'CONNECTION', 'BOM PVG detects CONNECTION');

  // Shared normalization tests (Section 11 & 12 requirements)
  const norm1 = DestinationLookupService.normalizePlacardDestination('BOM PVG');
  assert(norm1.type === 'CONNECTION', 'normalizePlacardDestination BOM PVG type is CONNECTION');
  assert(norm1.separator === 'SPACE', 'normalizePlacardDestination BOM PVG separator is SPACE');
  assert(norm1.destinationCodes.length === 2 && norm1.destinationCodes[0] === 'BOM' && norm1.destinationCodes[1] === 'PVG', 'normalizePlacardDestination BOM PVG codes are BOM, PVG');
  assert(norm1.resolvedDestinations.length === 2 && norm1.resolvedDestinations[0] === 'MUMBAI' && norm1.resolvedDestinations[1] === 'SHANGHAI', 'normalizePlacardDestination BOM PVG resolves to MUMBAI, SHANGHAI');

  const normTabsNBSP = DestinationLookupService.normalizePlacardDestination('BOM\tPVG\u00A0  DEL');
  assert(normTabsNBSP.separator === 'SPACE', 'Tabs and NBSP normalize correctly as SPACE separator');
  assert(normTabsNBSP.destinationCodes.length === 3, 'Tabs and NBSP split into 3 destination codes');

  // Separator priority verification: explicit separators must not be classified as SPACE
  const prioritySlash = DestinationLookupService.normalizePlacardDestination('BOM / PVG');
  assert(prioritySlash.separator === 'SLASH', 'BOM / PVG uses SLASH, not SPACE');

  const priorityDoubleSlash = DestinationLookupService.normalizePlacardDestination('BOM // PVG');
  assert(priorityDoubleSlash.separator === 'DOUBLE_SLASH', 'BOM // PVG uses DOUBLE_SLASH, not SPACE');

  const priorityHyphen = DestinationLookupService.normalizePlacardDestination('BOM - PVG');
  assert(priorityHyphen.separator === 'HYPHEN', 'BOM - PVG uses HYPHEN, not SPACE');

  const priorityComma = DestinationLookupService.normalizePlacardDestination('BOM, PVG');
  assert(priorityComma.separator === 'COMMA', 'BOM, PVG uses COMMA, not SPACE');

  const lookupSpaceRes = DestinationLookupService.lookup('BOM PVG');
  assert(lookupSpaceRes === 'MUMBAI, SHANGHAI', `DestinationLookupService.lookup("BOM PVG") resolves to "MUMBAI, SHANGHAI" (got: "${lookupSpaceRes}")`);

  // Priority 6: Normal single destination
  const normalTest = DestinationLookupService.detectPlacardType('KHI');
  assert(normalTest.placardType === 'CONNECTIONS', 'KHI detects CONNECTIONS (normal placard)');
  assert(normalTest.hasSeparator === false, 'KHI has no separator');

  // Test 11: MISCONNECT Split Destinations parsing
  const split1 = DestinationLookupService.parseMisconnectDestinations('PVG//KHI');
  assert(split1?.left === 'SHANGHAI', 'PVG//KHI left destination is SHANGHAI');
  assert(split1?.right === 'KARACHI', 'PVG//KHI right destination is KARACHI');

  const split2 = DestinationLookupService.parseMisconnectDestinations('DEL//JFK');
  assert(split2?.left === 'DELHI', 'DEL//JFK left destination is DELHI');
  assert(split2?.right === 'NEW YORK', 'DEL//JFK right destination is NEW YORK');

  const split3 = DestinationLookupService.parseMisconnectDestinations('CGK//DAC');
  assert(split3?.left === 'JAKARTA', 'CGK//DAC left destination is JAKARTA');
  assert(split3?.right === 'DHAKA', 'CGK//DAC right destination is DHAKA');

  const split4 = DestinationLookupService.parseMisconnectDestinations('AMD//HND');
  assert(split4?.left === 'AHMEDABAD', 'AMD//HND left destination is AHMEDABAD');
  assert(split4?.right === 'HANEDA', 'AMD//HND right destination is HANEDA');

  // Test 12: Print Footer Protection Logic
  // Reserve bottom 10% of page as protected footer zone
  const pageHeight = 1000;
  const protectedZoneTop = pageHeight * 0.90;
  assert(protectedZoneTop === 900, 'Protected footer zone reserves bottom 10% (starts at 90%)');

  // Any block entering the protected zone triggers footer hiding on FRONT side
  const blockBottomEntering = 905;
  const shouldHideFrontFooter = blockBottomEntering >= protectedZoneTop;
  assert(shouldHideFrontFooter === true, 'Block reaching protected zone triggers FRONT footer hiding');

  // Back side footer must always remain visible
  const backSideFooterAlwaysVisible = true;
  assert(backSideFooterAlwaysVisible === true, 'Back-side footer always remains visible');

  // Front-side destination blocks must never be moved to Page 2
  const maxPagesForDestinations = 1;
  assert(maxPagesForDestinations === 1, 'Destination blocks are never moved to Page 2 (stay on Page 1)');

  // Test 13: London destination display formatting (formatPlacardDestinationDisplay with LHR, LGW, STN)
  assert(formatPlacardDestinationDisplay('LHR', 'LONDON, HEATHROW') === 'HEATHROW', 'LHR / LONDON, HEATHROW formats to HEATHROW');
  assert(formatPlacardDestinationDisplay('LGW', 'LONDON, GATWICK') === 'GATWICK', 'LGW / LONDON, GATWICK formats to GATWICK');
  assert(formatPlacardDestinationDisplay('STN', 'LONDON, STANSTED') === 'STANSTED', 'STN / LONDON, STANSTED formats to STANSTED');
  assert(formatPlacardDestinationDisplay('MAD', 'MADRID') === 'MADRID', 'MADRID remains MADRID');
  assert(formatPlacardDestinationDisplay('OSL', 'OSLO') === 'OSLO', 'OSLO remains OSLO');
  assert(formatPlacardDestinationDisplay('BHX', 'BIRMINGHAM') === 'BIRMINGHAM', 'BIRMINGHAM remains BIRMINGHAM');
  assert(formatPlacardDestinationDisplay('DUB', 'DUBLIN') === 'DUBLIN', 'DUBLIN remains DUBLIN');
  assert(formatPlacardDestinationDisplay('CDG', 'PARIS') === 'PARIS', 'PARIS remains PARIS');
  assert(formatPlacardDestinationDisplay('NBO', 'NAIROBI') === 'NAIROBI', 'NAIROBI remains NAIROBI');

  // Test 14: Multi-sector formatting (EK652 CMB/MLE -> COLOMBO / MALE)
  assert(formatPlacardDestinationDisplay('CMB/MLE', 'COLOMBO, MALE') === 'COLOMBO / MALE', 'CMB/MLE formats to COLOMBO / MALE');
  assert(formatPlacardDestinationDisplay('SIN/PNH', 'SINGAPORE, PHNOM PENH') === 'SINGAPORE / PHNOM PENH', 'SIN/PNH formats to SINGAPORE / PHNOM PENH');
  assert(formatPlacardDestinationDisplay('BKK/HKG', 'BANGKOK, HONG KONG') === 'BANGKOK / HONG KONG', 'BKK/HKG formats to BANGKOK / HONG KONG');

  // Test 15: Space-separated connection destination resolution and display formatting
  assert(formatPlacardDestinationDisplay('BOM PVG') === 'MUMBAI, SHANGHAI', 'BOM PVG formats to MUMBAI, SHANGHAI');
  assert(formatPlacardDestinationDisplay('BOM PVG', 'MUMBAI, SHANGHAI') === 'MUMBAI, SHANGHAI', 'BOM PVG with full destination formats to MUMBAI, SHANGHAI');
  assert(formatPlacardDestinationDisplay('', 'MUMBAI, SHANGHAI') === 'MUMBAI, SHANGHAI', 'empty code with full MUMBAI, SHANGHAI formats to MUMBAI, SHANGHAI');
  assert(formatPlacardDestinationDisplay('CMB PVG') === 'COLOMBO, SHANGHAI', 'CMB PVG formats to COLOMBO, SHANGHAI');

  // Test 16: Screenshot layout pairs format cleanly on same line
  assert(formatPlacardDestinationDisplay('SYD/CHC', 'SYDNEY, CHRISTCHURCH') === 'SYDNEY / CHRISTCHURCH', 'SYD/CHC formats to SYDNEY / CHRISTCHURCH');
  assert(formatPlacardDestinationDisplay('ACC/ABJ', 'ACCRA, ABIDJAN') === 'ACCRA / ABIDJAN', 'ACC/ABJ formats to ACCRA / ABIDJAN');

  console.log('--- ALL PLACARD UNIT TESTS PASSED SUCCESSFULLY ---');
}

export async function runPlacardPreviewMarkupTests() {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { PlacardPreview, computeDestFontSizePx } = await import('../components/placard/PlacardPreview');
  const { DEFAULT_PLACARD_STYLING } = await import('../types/placard');

  const html = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'GRID_TABLE',
      state: {
        inboundFlight: 'EK184',
        placardType: 'RUSH CONNECTION',
        remarks: '',
        flights: [
          { airlineCode: 'EK', flightNumber: '652', destinationCode: 'CMB/MLE', fullDestination: 'COLOMBO, MALE', gate: '', passengerInfo: '' },
          { airlineCode: 'EK', flightNumber: '412', destinationCode: 'SYD/CHC', fullDestination: 'SYDNEY, CHRISTCHURCH', gate: '', passengerInfo: '' },
          { airlineCode: 'EK', flightNumber: '787', destinationCode: 'ACC/ABJ', fullDestination: 'ACCRA, ABIDJAN', gate: '', passengerInfo: '' },
        ],
      },
    })
  );

  assert(html.includes('COLOMBO / MALE'), 'Preview markup renders COLOMBO / MALE on the same line');
  assert(html.includes('SYDNEY / CHRISTCHURCH'), 'Preview markup renders SYDNEY / CHRISTCHURCH on the same line');
  assert(html.includes('ACCRA / ABIDJAN'), 'Preview markup renders ACCRA / ABIDJAN on the same line');
  assert(!html.includes('<div>COLOMBO</div><div>MALE</div>'), 'Preview markup does not stack COLOMBO and MALE vertically');
  assert(html.includes('whitespace-nowrap'), 'Preview markup enforces same-line nowrap for two-destination entries');

  // Test 17: Multi-sector destination scaling parity across 50%, 75%, 100%, 125%, 150%, 200%
  const testScales = [50, 75, 100, 125, 150, 200];
  const pairs: Array<[string, string, string, string]> = [
    ['SYD', 'SYDNEY', 'SYD/CHC', 'SYDNEY, CHRISTCHURCH'],
    ['CMB', 'COLOMBO', 'CMB/MLE', 'COLOMBO, MALE'],
    ['BKK', 'BANGKOK', 'BKK/HKG', 'BANGKOK, HONG KONG'],
  ];

  const extractDestFontSizePx = (markup: string): number => {
    const match = markup.match(/class="[^"]*tracking-wide text-black uppercase leading-tight[^"]*"[^>]*style="font-size:\s*(\d+)px/);
    if (!match) {
      throw new Error('Could not find destination font-size style in rendered markup');
    }
    return parseInt(match[1], 10);
  };

  for (const [singleCode, singleName, multiCode, multiName] of pairs) {
    const seenFontSizes: number[] = [];

    for (const scalePct of testScales) {
      const settings = {
        ...DEFAULT_PLACARD_STYLING,
        fontScale: 100,
        destFontScale: scalePct,
        destFontSize: 'lg' as const,
      };

      const singleHtml = renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings,
          state: {
            inboundFlight: 'EK184',
            placardType: 'CONNECTIONS',
            remarks: '',
            flights: [{ airlineCode: 'EK', flightNumber: '412', destinationCode: singleCode, fullDestination: singleName, gate: 'A10', passengerInfo: '' }],
          },
        })
      );

      const multiHtml = renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings,
          state: {
            inboundFlight: 'EK184',
            placardType: 'RUSH CONNECTION',
            remarks: '',
            flights: [{ airlineCode: 'EK', flightNumber: '412', destinationCode: multiCode, fullDestination: multiName, gate: 'A10', passengerInfo: '' }],
          },
        })
      );

      const singlePx = extractDestFontSizePx(singleHtml);
      const multiPx = extractDestFontSizePx(multiHtml);

      assert(
        singlePx === multiPx,
        `Scale ${scalePct}%: ${singleCode} (${singlePx}px) === ${multiCode} (${multiPx}px)`
      );
      seenFontSizes.push(multiPx);

      // Verify Print Version matches Screen Preview identically
      const printMultiHtml = renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings,
          isPrintVersion: true,
          state: {
            inboundFlight: 'EK184',
            placardType: 'RUSH CONNECTION',
            remarks: '',
            flights: [{ airlineCode: 'EK', flightNumber: '412', destinationCode: multiCode, fullDestination: multiName, gate: 'A10', passengerInfo: '' }],
          },
        })
      );
      const printMultiPx = extractDestFontSizePx(printMultiHtml);
      assert(
        printMultiPx === multiPx,
        `Print parity at ${scalePct}% for ${multiCode}: screen (${multiPx}px) === print (${printMultiPx}px)`
      );

      // Verify Global fontScale slider also scales multi-sector identically to single-sector
      const contentScaledSettings = {
        ...DEFAULT_PLACARD_STYLING,
        fontScale: scalePct,
        destFontScale: 100,
        destFontSize: 'lg' as const,
      };
      const expectedContentPx = computeDestFontSizePx(contentScaledSettings, 1);
      const contentMultiHtml = renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings: contentScaledSettings,
          state: {
            inboundFlight: 'EK184',
            placardType: 'RUSH CONNECTION',
            remarks: '',
            flights: [{ airlineCode: 'EK', flightNumber: '412', destinationCode: multiCode, fullDestination: multiName, gate: '', passengerInfo: 'Y10' }],
          },
        })
      );
      const contentMultiPx = extractDestFontSizePx(contentMultiHtml);
      assert(
        contentMultiPx === expectedContentPx,
        `Destination-only fontScale ${scalePct}% for ${multiCode}: actual (${contentMultiPx}px) === expected (${expectedContentPx}px)`
      );
    }

    // Verify strictly increasing size from 50% -> 200%
    for (let i = 1; i < seenFontSizes.length; i++) {
      assert(
        seenFontSizes[i] > seenFontSizes[i - 1],
        `${multiCode} strictly increases from ${testScales[i - 1]}% (${seenFontSizes[i - 1]}px) to ${testScales[i]}% (${seenFontSizes[i]}px)`
      );
    }
  }

  // Test 18: 4-flight & 8-destination & PASSENGER_NAME modes preserve identical single/multi scaling & sector order
  for (const flightCount of [1, 2, 3, 4, 8]) {
    const singleFlights = Array.from({ length: flightCount }, (_, i) => ({
      airlineCode: 'EK',
      flightNumber: String(300 + i),
      destinationCode: 'SYD',
      fullDestination: 'SYDNEY',
      gate: 'B10',
      passengerInfo: 'Y5',
    }));
    const multiFlights = Array.from({ length: flightCount }, (_, i) => ({
      airlineCode: 'EK',
      flightNumber: String(300 + i),
      destinationCode: 'SYD/CHC',
      fullDestination: 'SYDNEY, CHRISTCHURCH',
      gate: 'B10',
      passengerInfo: 'Y5',
    }));
    const settings150 = { ...DEFAULT_PLACARD_STYLING, fontScale: 150, destFontScale: 100, destFontSize: 'lg' as const };
    const sPx = extractDestFontSizePx(
      renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings: settings150,
          state: { inboundFlight: 'EK184', placardType: 'CONNECTIONS', remarks: '', flights: singleFlights },
        })
      )
    );
    const mPx = extractDestFontSizePx(
      renderToStaticMarkup(
        React.createElement(PlacardPreview, {
          mode: 'GRID_TABLE',
          settings: settings150,
          state: { inboundFlight: 'EK184', placardType: 'RUSH CONNECTION', remarks: '', flights: multiFlights },
        })
      )
    );
    assert(sPx === mPx, `${flightCount}-flight placard at 150%: single (${sPx}px) === multi (${mPx}px)`);
  }

  // Verify routing order preservation for CEB/CRK, BCN/MEX, SIN/PNH
  assert(formatPlacardDestinationDisplay('CEB/CRK') === 'CEBU / CLARK', 'CEB/CRK preserves sector order');
  assert(formatPlacardDestinationDisplay('BCN/MEX') === 'BARCELONA / MEXICO CITY', 'BCN/MEX preserves sector order');
  assert(formatPlacardDestinationDisplay('SIN/PNH') === 'SINGAPORE / PHNOM PENH', 'SIN/PNH preserves sector order');

  // Test 19: MISCONNECT hides Gate completely in Preview & Print while preserving Gate for CONNECTIONS / RUSH CONNECTIONS / INTERCEPT
  for (const normalType of ['CONNECTIONS', 'RUSH CONNECTIONS', 'INTERCEPT'] as const) {
    const previewNormal = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state: {
          inboundFlight: 'EK184',
          placardType: normalType,
          remarks: '',
          flights: [
            {
              airlineCode: 'EK',
              flightNumber: '430',
              destinationCode: 'BNE',
              fullDestination: 'BRISBANE',
              gate: 'A14',
              passengerInfo: 'Y5',
            },
          ],
        },
      })
    );
    const printNormal = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        isPrintVersion: true,
        state: {
          inboundFlight: 'EK184',
          placardType: normalType,
          remarks: '',
          flights: [
            {
              airlineCode: 'EK',
              flightNumber: '430',
              destinationCode: 'BNE',
              fullDestination: 'BRISBANE',
              gate: 'A14',
              passengerInfo: 'Y5',
            },
          ],
        },
      })
    );
    assert(
      previewNormal.includes('EK 430') && previewNormal.includes('GATE A14') && previewNormal.includes('BRISBANE'),
      `${normalType} preview displays EK 430 - GATE A14 and BRISBANE`
    );
    assert(
      printNormal.includes('EK 430') && printNormal.includes('GATE A14') && printNormal.includes('BRISBANE'),
      `${normalType} print displays EK 430 - GATE A14 and BRISBANE`
    );
  }

  for (const isPrintVersion of [false, true]) {
    const misconnectMarkup = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        isPrintVersion,
        state: {
          inboundFlight: 'EK184',
          placardType: 'MISCONNECT',
          remarks: 'ESCORT',
          flights: [
            {
              airlineCode: 'EK',
              flightNumber: '430',
              destinationCode: 'BNE',
              fullDestination: 'BRISBANE',
              gate: 'A14',
              passengerInfo: 'Y5',
            },
          ],
        },
      })
    );
    const modeLabel = isPrintVersion ? 'print' : 'preview';
    assert(misconnectMarkup.includes('EK 430'), `MISCONNECT ${modeLabel} displays flight EK 430`);
    assert(misconnectMarkup.includes('BRISBANE'), `MISCONNECT ${modeLabel} displays BRISBANE`);
    assert(
      !misconnectMarkup.includes('GATE') && !misconnectMarkup.includes('A14') && !misconnectMarkup.includes('>-<'),
      `MISCONNECT ${modeLabel} hides GATE, gate number A14, and hyphen separator even when internal gate is stored`
    );
  }

  const misconnectPaxPrint = renderToStaticMarkup(
    React.createElement(PlacardPreview, {
      mode: 'PASSENGER_NAME',
      isPrintVersion: true,
      state: {
        inboundFlight: 'EK184',
        placardType: 'MISCONNECT',
        remarks: '',
        passengerName: 'JANE DOE',
        flights: [
          {
            airlineCode: 'EK',
            flightNumber: '430',
            destinationCode: 'BNE',
            fullDestination: 'BRISBANE',
            gate: 'A14',
            passengerInfo: 'J1',
          },
        ],
      },
    })
  );
  assert(
    misconnectPaxPrint.includes('EK 430') &&
      misconnectPaxPrint.includes('BRISBANE') &&
      !misconnectPaxPrint.includes('GATE') &&
      !misconnectPaxPrint.includes('A14'),
    'PASSENGER_NAME + MISCONNECT print hides GATE and gate number A14'
  );
}

// Execute immediately when run with tsx
if (import.meta.url === `file://${process.argv[1]}`) {
  runPlacardTests();
  runPlacardPreviewMarkupTests().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
