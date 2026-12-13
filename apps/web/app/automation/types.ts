/** Phase 124: quy tắc tự động theo cơ sở */
export interface RuleCond { field: string; op: string; value?: unknown }
export interface RuleAct { kind: string; params?: Record<string, unknown> }
export interface AutomationRuleRow {
  id: string; code: string; version: number; name: string; trigger: string; triggerLabel: string; match: 'ALL' | 'ANY';
  conditions: RuleCond[]; actions: RuleAct[]; maxRunsPerDay: number; isActive: boolean; createdBy: string; createdAt: string;
  deactivatedBy: string | null; deactivatedAt: string | null; runsToday: number; description: string;
}
export interface AutomationRunRow { id: string; at: string; rule: string; ruleName: string; trigger: string; entity: string; entityId: string; ok: boolean; results: { kind: string; ok: boolean; detail: string }[] }
export interface AutomationList { enabled: boolean; rules: AutomationRuleRow[]; runs: AutomationRunRow[] }
export interface RuleDraft { code?: string; name: string; trigger: string; match: 'ALL' | 'ANY'; conditions: RuleCond[]; actions: RuleAct[]; maxRunsPerDay: number }
