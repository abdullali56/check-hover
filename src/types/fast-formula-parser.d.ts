declare module 'fast-formula-parser' {
  const FormulaParser: any;
  export class DepParser {
    parse(formula: string, position?: { sheet?: string; row?: number; col?: number }): any[];
  }
  export const FormulaError: any;
  export const FormulaHelpers: any;
  export const SSF: {
    format(fmt: string, val: any): string;
  };
  export default FormulaParser;
}
