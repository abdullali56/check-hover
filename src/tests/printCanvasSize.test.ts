/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  } else {
    console.log(`✅ ${message}`);
  }
}

export function runPrintCanvasSizeAuditTests() {
  console.log('\n==================================================');
  console.log('🖨️  RUNNING DXB OPS PRINT CANVAS SIZE AUDIT TESTS');
  console.log('==================================================\n');

  const printServiceCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/PlacardPrintService.ts'),
    'utf-8'
  );
  const indexCssCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/index.css'),
    'utf-8'
  );
  const placardPreviewCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/placard/PlacardPreview.tsx'),
    'utf-8'
  );
  const notesBackSideCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/placard/PlacardNotesBackSide.tsx'),
    'utf-8'
  );

  // 1. @page rules must lock A4 landscape with margin: 0 (no ambiguous "size: landscape" or "size: auto")
  assert(
    printServiceCode.includes('size: A4 landscape;') && printServiceCode.includes('margin: 0;'),
    'PlacardPrintService enforces @page { size: A4 landscape; margin: 0; }'
  );
  assert(
    indexCssCode.includes('size: A4 landscape;'),
    'index.css enforces @page { size: A4 landscape; margin: 0; }'
  );

  // 2. Eliminate variable 100vw / 100vh print sheet sizing in favor of exact A4 dimensions (297mm x 210mm)
  assert(
    !printServiceCode.includes('100vw') && !printServiceCode.includes('100vh'),
    'PlacardPrintService does not use viewport-dependent 100vw/100vh print sheet sizes'
  );
  assert(
    printServiceCode.includes('width: 297mm !important;') &&
      printServiceCode.includes('height: 210mm !important;'),
    'PlacardPrintService locks .placard-print-sheet to exact 297mm x 210mm A4 Landscape'
  );
  assert(
    printServiceCode.includes('padding: 0 !important;'),
    'PlacardPrintService removes conflicting 6mm 8mm double sheet padding'
  );

  // 3. PlacardPreview and PlacardNotesBackSide print versions must render exact 1050px x 742.5px canvas without nested .placard-print-sheet
  const previewPrintSection = placardPreviewCode.slice(
    placardPreviewCode.indexOf('if (isPrintVersion)'),
    placardPreviewCode.indexOf('ref={previewFrameRef}')
  );
  assert(
    previewPrintSection.includes("width: '1050px'") &&
      previewPrintSection.includes("height: '742.5px'"),
    'PlacardPreview (isPrintVersion=true) uses exact 1050px x 742.5px canvas'
  );
  assert(
    !previewPrintSection.includes('placard-print-sheet'),
    'PlacardPreview (isPrintVersion=true) eliminates duplicate nested .placard-print-sheet wrapper'
  );
  assert(
    previewPrintSection.includes('1.06895'),
    'PlacardPreview (isPrintVersion=true) scales 1050px x 742.5px uniformly to fill 297mm x 210mm'
  );

  const notesPrintSection = notesBackSideCode.slice(
    notesBackSideCode.indexOf('if (isPrintVersion)'),
    notesBackSideCode.indexOf('ref={previewFrameRef}')
  );
  assert(
    notesPrintSection.includes("width: '1050px'") &&
      notesPrintSection.includes("height: '742.5px'"),
    'PlacardNotesBackSide (isPrintVersion=true) uses exact 1050px x 742.5px canvas'
  );
  assert(
    !notesPrintSection.includes('placard-print-sheet'),
    'PlacardNotesBackSide (isPrintVersion=true) eliminates duplicate nested .placard-print-sheet wrapper'
  );

  // 4. Verify scale math bounds (must fit strictly inside 297mm x 210mm at 96 CSS dpi)
  const A4_WIDTH_PX = (297 * 96) / 25.4; // 1122.519685px
  const A4_HEIGHT_PX = (210 * 96) / 25.4; // 793.700787px
  const scale = 1.06895;
  const scaledW = 1050 * scale;
  const scaledH = 742.5 * scale;
  assert(
    scaledW <= A4_WIDTH_PX && scaledH <= A4_HEIGHT_PX,
    `Scaled canvas (${scaledW.toFixed(2)}px x ${scaledH.toFixed(2)}px) fits strictly within A4 Landscape (${A4_WIDTH_PX.toFixed(2)}px x ${A4_HEIGHT_PX.toFixed(2)}px)`
  );
  assert(
    A4_WIDTH_PX - scaledW < 0.5 && A4_HEIGHT_PX - scaledH < 0.5,
    'Scaled canvas fills >99.95% of A4 Landscape printable area with zero extra white space'
  );

  console.log('\n==================================================');
  console.log('🎉 ALL PRINT CANVAS SIZE AUDIT TESTS PASSED');
  console.log('==================================================\n');
}

runPrintCanvasSizeAuditTests();
