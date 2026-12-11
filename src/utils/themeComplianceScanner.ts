/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface HardcodedColorViolation {
  filePath: string;
  componentName: string;
  lineNumber: number;
  hardcodedColor: string;
  matchedPattern: string;
  status: 'FAIL' | 'WARNING';
}

export interface ThemeConnectionAudit {
  filePath: string;
  componentName: string;
  usesProvider: boolean;
  usesHook: boolean;
  status: 'CONNECTED' | 'PARTIALLY CONNECTED' | 'DISCONNECTED';
}

export interface LightThemeViolation {
  filePath: string;
  componentName: string;
  element: string;
  detectedColor: string;
  expectedToken: string;
  status: 'FAIL' | 'PASS';
}

/**
 * Static Analysis Scanner for Hardcoded Colors and Theme Connections
 */
export class ThemeComplianceScanner {
  // Regex patterns specified by requirements
  static HARDCODED_PATTERNS = [
    /\bbg-slate-[0-9]{2,3}\b/g,
    /\btext-slate-[0-9]{2,3}\b/g,
    /\bborder-slate-[0-9]{2,3}\b/g,
    /\bbg-black\b/g,
    /\btext-white\b/g,
    /\bbg-gray-[0-9]{2,3}\b/g,
    /\btext-gray-[0-9]{2,3}\b/g,
    /\bborder-gray-[0-9]{2,3}\b/g,
    /\btheme-dxb-dark\b/g,
    /\btheme-dark\b/g,
    /#000000/gi,
    /#050B17/gi,
    /#071225/gi,
    /#0A1528/gi,
    /#111827/gi,
    /#1E293B/gi,
    /#0F172A/gi,
    /background\s*:\s*['"][^'"]+['"]/gi,
    /color\s*:\s*['"][^'"]+['"]/gi,
    /borderColor\s*:\s*['"][^'"]+['"]/gi,
    /\bdark:/g,
  ];

  static scanFileContent(filePath: string, content: string): {
    violations: HardcodedColorViolation[];
    connection: ThemeConnectionAudit;
  } {
    const lines = content.split('\n');
    const violations: HardcodedColorViolation[] = [];
    const componentName = filePath.split('/').pop()?.replace(/\.[^/.]+$/, '') || 'Unknown';

    lines.forEach((line, index) => {
      const lineNumber = index + 1;
      ThemeComplianceScanner.HARDCODED_PATTERNS.forEach((pattern) => {
        const matches = line.match(pattern);
        if (matches) {
          matches.forEach((match) => {
            violations.push({
              filePath,
              componentName,
              lineNumber,
              hardcodedColor: match,
              matchedPattern: pattern.source,
              status: 'FAIL',
            });
          });
        }
      });
    });

    const usesProvider = content.includes('DXBThemeProvider') || content.includes('GlobalThemeRegistry') || filePath.includes('App.tsx');
    const usesHook = content.includes('useDXBTheme') || content.includes('useThemeTokens') || content.includes('useEffectiveTheme');

    let connectionStatus: 'CONNECTED' | 'PARTIALLY CONNECTED' | 'DISCONNECTED' = 'DISCONNECTED';
    if (usesProvider && usesHook) {
      connectionStatus = 'CONNECTED';
    } else if (usesProvider || usesHook || filePath.includes('index') || filePath.includes('main')) {
      connectionStatus = 'PARTIALLY CONNECTED';
    }

    const connection: ThemeConnectionAudit = {
      filePath,
      componentName,
      usesProvider,
      usesHook,
      status: connectionStatus,
    };

    return { violations, connection };
  }

  static runFullScan(fileMap: Record<string, string>): {
    violations: HardcodedColorViolation[];
    connections: ThemeConnectionAudit[];
    lightThemeViolations: LightThemeViolation[];
  } {
    const violations: HardcodedColorViolation[] = [];
    const connections: ThemeConnectionAudit[] = [];
    const lightThemeViolations: LightThemeViolation[] = [];

    Object.entries(fileMap).forEach(([filePath, content]) => {
      const res = ThemeComplianceScanner.scanFileContent(filePath, content);
      violations.push(...res.violations);
      connections.push(res.connection);

      // Light Theme Violation check (when dxb-light is expected)
      if (content.includes('bg-[#050B17]') || content.includes('bg-[#071225]') || content.includes('bg-[#111827]')) {
        lightThemeViolations.push({
          filePath,
          componentName: filePath.split('/').pop()?.replace(/\.[^/.]+$/, '') || '',
          element: 'container / surface',
          detectedColor: 'Dark Hex Background in Light Theme',
          expectedToken: 'theme.surface or theme.card',
          status: 'FAIL',
        });
      }
    });

    return { violations, connections, lightThemeViolations };
  }
}
