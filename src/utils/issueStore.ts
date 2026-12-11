import { create } from 'zustand';

export type IssueSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type IssueCategory = 'Theme' | 'Performance' | 'Lifecycle' | 'Source Of Truth' | 'Gate Resolution' | 'Data Integrity';

export interface Issue {
  id: string;
  category: IssueCategory;
  severity: IssueSeverity;
  module: string;
  component: string;
  description: string;
  recommendedFix: string;
  timestamp: string;
}

interface IssueStore {
  issues: Issue[];
  reportIssue: (issue: Omit<Issue, 'id' | 'timestamp'>) => void;
  clearIssues: () => void;
}

export const useIssueStore = create<IssueStore>((set) => ({
  issues: [],
  reportIssue: (issue: Omit<Issue, 'id' | 'timestamp'>) =>
    set((state: IssueStore) => ({
      issues: [
        ...state.issues,
        { ...issue, id: Math.random().toString(36).substr(2, 9), timestamp: new Date().toISOString() },
      ],
    })),
  clearIssues: () => set({ issues: [] }),
}));
