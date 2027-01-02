import { randomUUID } from 'node:crypto';
import { lintPaymentDiversion } from '../paymentDiversionLint';
import type { AutopilotLearnedRule } from './db/schema';
import { CONTROL_CHARS_RE, SINGLE_EMAIL_RE } from './schemas';

export { lintPaymentDiversion };

export type AutopilotActionCategory =
  | 'routine_reply_or_reminder'
  | 'invoice_send_saved_client'
  | 'invoice_send_new_client';

export const HARD_NEVER_AUTO_ACTIONS = new Set<string>([
  'refund',
  'void',
  'w9_transmit',
  'tax_1099_file',
  'dispute_response',
  'stripe_connect_change',
  'bank_change',
  'delete',
  'legal_threat',
]);

/** 10-minute Cancel-Before-Send safety window (seconds). */
export const CANCEL_BEFORE_SEND_DELAY_SECONDS = 600;

const TONE_VIOLATION_RULES: ReadonlyArray<{ code: string; pattern: RegExp }> = [
  {
    code: 'legal_threat',
    pattern: /\b(lawsuit|sue\s+you|court\s+action|wage\s+garnish|arrest|lien\s+threat|attorney\s+will\s+seize)\b/i,
  },
  {
    code: 'third_party_collector_claim',
    pattern: /\b(debt\s+collection\s+agency|collections\s+department\s+seizure|reported\s+to\s+credit\s+bureaus\s+immediately)\b/i,
  },
  {
    code: 'abusive_or_aggressive',
    pattern: /\b(deadbeat|fraudster|scammer|stupid|idiot|pay\s+or\s+else|final\s+warning\s+before\s+we\s+ruin)\b/i,
  },
  {
    code: 'deceptive_urgency',
    pattern: /\b(warrant\s+issued|account\s+frozen\s+by\s+government|irs\s+seizure)\b/i,
  },
];

/**
 * FDCPA & CA Rosenthal Act–aligned polite first-party reminder tone linter.
 * Returns empty array `[]` when safe.
 */
export function lintCollectionTone(text: string): string[] {
  if (!text.trim()) return [];
  const violations: string[] = [];
  for (const rule of TONE_VIOLATION_RULES) {
    if (rule.pattern.test(text)) {
      violations.push(rule.code);
    }
  }
  return violations;
}

export interface PolicyEvaluationInput {
  policy: {
    globalTrustLevel: 'off' | 'copilot' | 'autopilot';
    moduleOverridesJson?: Record<string, 'off' | 'copilot' | 'autopilot'> | null;
    switchRoutineReplies: boolean;
    switchSavedClientsAutoSend: boolean;
    switchNewClientsAutoSend: boolean;
    maxAutoAmountMu: number;
    minConfidenceBps: number;
    dailyAutoActionLimit: number;
    learnedRulesJson?: AutopilotLearnedRule[] | null;
  };
  moduleName: string;
  actionCategory: AutopilotActionCategory | string;
  isHardNeverAction?: boolean;
  isDispute?: boolean;
  confidenceBps: number;
  extractionMode?: 'llm' | 'deterministic_fallback';
  statedVsComputedMismatch: boolean;
  validEntityFk: boolean;
  draftText?: string;
  recipientEmail?: string | null;
  recipientMatchedSavedClient?: boolean;
  triggeredByEmail?: boolean;
  senderAuthStatus?: 'pass' | 'fail' | 'unknown';
  amountMu: number;
  currencyCode?: string;
  defaultCurrencyCode?: string;
  autoActionsToday: number;
  emailSendingPaused: boolean;
  moduleKillEnvVar?: string;
  matchedRuleId?: string | null;
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  failedGates: string[];
  requiresCancelWindow: boolean;
}

/**
 * Evaluates ALL 6 mandatory Autopilot execution gates before any autonomous action may run.
 */
export function evaluateAutopilotGates(
  input: PolicyEvaluationInput
): PolicyEvaluationResult {
  const failedGates: string[] = [];
  const moduleMode =
    input.policy.moduleOverridesJson?.[input.moduleName] ??
    input.policy.globalTrustLevel;

  // Gate 1: Module trust level === 'autopilot', kill switches off, not hard-never
  const globalKill = process.env.AUTOPILOT_GLOBAL_KILL === 'true';
  const moduleKill = Boolean(
    input.moduleKillEnvVar && process.env[input.moduleKillEnvVar] === 'true'
  );
  if (
    moduleMode !== 'autopilot' ||
    globalKill ||
    moduleKill ||
    input.isHardNeverAction ||
    HARD_NEVER_AUTO_ACTIONS.has(input.actionCategory)
  ) {
    failedGates.push('gate_1_mode_or_kill_switch');
  }

  const requiresCancelWindow =
    input.actionCategory === 'invoice_send_saved_client' ||
    input.actionCategory === 'invoice_send_new_client';

  // Gate 2: Confidence threshold (>= 9500 bps default) & never allow deterministic fallback
  if (
    input.extractionMode === 'deterministic_fallback' ||
    input.confidenceBps < input.policy.minConfidenceBps
  ) {
    failedGates.push('gate_2_confidence_below_threshold');
  }

  // Gate 3: Deterministic safety checks (no math mismatch, valid FK, clean tone, no payment diversion, email SPF/DKIM/DMARC pass, single-recipient email)
  const toneViolations = lintCollectionTone(input.draftText ?? '');
  const diversionViolations = lintPaymentDiversion(input.draftText ?? '');
  const emailAuthFailed =
    Boolean(input.triggeredByEmail) && input.senderAuthStatus !== 'pass';
  const recipientProvided = input.recipientEmail !== undefined;
  const trimmedRecipient =
    typeof input.recipientEmail === 'string' ? input.recipientEmail.trim() : '';
  const missingRequiredRecipient =
    requiresCancelWindow && recipientProvided && trimmedRecipient.length === 0;
  const invalidRecipientFormat =
    trimmedRecipient.length > 0 &&
    (typeof input.recipientEmail !== 'string' ||
      CONTROL_CHARS_RE.test(input.recipientEmail) ||
      !SINGLE_EMAIL_RE.test(trimmedRecipient));
  const invalidRecipientEmail = missingRequiredRecipient || invalidRecipientFormat;
  if (
    input.statedVsComputedMismatch ||
    !input.validEntityFk ||
    toneViolations.length > 0 ||
    emailAuthFailed ||
    invalidRecipientEmail
  ) {
    failedGates.push('gate_3_deterministic_checks_failed');
  }
  if (diversionViolations.length > 0) {
    failedGates.push('gate_3_payment_diversion_detected');
  }

  // SEC-D15-01: Never auto-send/auto-queue delayed_invoice_send when recipient was
  // model-extracted from forwarded email content without matching an existing saved client record.
  if (
    input.triggeredByEmail &&
    requiresCancelWindow &&
    (input.actionCategory === 'invoice_send_new_client' ||
      input.recipientMatchedSavedClient === false)
  ) {
    failedGates.push('gate_3_unverified_extracted_recipient');
  }

  // Gate 4: Amount cap (defaults to $0 = maxAutoAmountMu: 0) & currency match
  if (
    !Number.isFinite(input.amountMu) ||
    input.amountMu < 0 ||
    input.amountMu > input.policy.maxAutoAmountMu
  ) {
    failedGates.push('gate_4_amount_exceeds_cap');
  }
  const normalizedCurrency = input.currencyCode?.trim().toUpperCase();
  const normalizedDefaultCurrency = input.defaultCurrencyCode?.trim().toUpperCase();
  if (
    normalizedCurrency &&
    normalizedDefaultCurrency &&
    normalizedCurrency !== normalizedDefaultCurrency
  ) {
    failedGates.push('gate_4_currency_mismatch');
  }

  // Gate 5: Daily action cap & emailSendingPaused check
  if (
    input.autoActionsToday >= input.policy.dailyAutoActionLimit ||
    input.emailSendingPaused
  ) {
    failedGates.push('gate_5_daily_limit_or_email_paused');
  }

  // Gate 6: Explicit progressive switch A/B/C opt-in OR approved learned rule (never disputes!)
  const approvedRule =
    !input.isDispute && input.matchedRuleId
      ? (input.policy.learnedRulesJson ?? []).find(
          (r) =>
            r.id === input.matchedRuleId &&
            r.approved &&
            !r.paused &&
            r.overrideCount >= 3 &&
            r.distinctDocCount >= 2 &&
            r.undoCount === 0
        )
      : undefined;

  let switchAllows = false;
  if (!input.isDispute) {
    if (input.actionCategory === 'routine_reply_or_reminder') {
      switchAllows = Boolean(input.policy.switchRoutineReplies);
    } else if (input.actionCategory === 'invoice_send_saved_client') {
      switchAllows = Boolean(input.policy.switchSavedClientsAutoSend);
    } else if (input.actionCategory === 'invoice_send_new_client') {
      switchAllows = Boolean(input.policy.switchNewClientsAutoSend);
    }
  }

  if (!switchAllows && !approvedRule) {
    failedGates.push('gate_6_no_switch_or_approved_rule');
  }

  return {
    allowed: failedGates.length === 0,
    failedGates,
    requiresCancelWindow,
  };
}

/**
 * Proposes a learned rule once >= 3 identical human overrides occur across >= 2 distinct docs with 0 undos.
 */
export function applyOverrideToLearnedRules(
  existingRules: readonly AutopilotLearnedRule[],
  params: {
    kind: AutopilotLearnedRule['kind'];
    pattern: string;
    actionSummary: string;
    distinctDocCount: number;
    overrideCount: number;
    nowIso?: string;
  }
): { rules: AutopilotLearnedRule[]; proposedRule: AutopilotLearnedRule | null } {
  const rules = [...existingRules];
  const existingIdx = rules.findIndex(
    (r) => r.kind === params.kind && r.pattern.toLowerCase() === params.pattern.toLowerCase()
  );

  if (existingIdx >= 0) {
    const updated: AutopilotLearnedRule = {
      ...rules[existingIdx],
      overrideCount: params.overrideCount,
      distinctDocCount: params.distinctDocCount,
    };
    rules[existingIdx] = updated;
    return { rules, proposedRule: null };
  }

  if (params.overrideCount >= 3 && params.distinctDocCount >= 2) {
    const newRule: AutopilotLearnedRule = {
      id: `rule_${randomUUID().slice(0, 8)}`,
      kind: params.kind,
      pattern: params.pattern,
      actionSummary: params.actionSummary,
      overrideCount: params.overrideCount,
      distinctDocCount: params.distinctDocCount,
      undoCount: 0,
      approved: false,
      paused: false,
      proposedAt: params.nowIso ?? new Date().toISOString(),
    };
    rules.push(newRule);
    return { rules, proposedRule: newRule };
  }

  return { rules, proposedRule: null };
}

/**
 * 2-Undo Circuit Breaker: two 1-click Undos on any learned rule auto-pause it immediately.
 */
export function applyUndoToLearnedRules(
  existingRules: readonly AutopilotLearnedRule[],
  ruleId: string,
  nowIso: string = new Date().toISOString()
): { rules: AutopilotLearnedRule[]; autoPaused: boolean } {
  let autoPaused = false;
  const rules = existingRules.map((rule) => {
    if (rule.id !== ruleId) return rule;
    const nextUndoCount = rule.undoCount + 1;
    const shouldPause = nextUndoCount >= 2;
    if (shouldPause) autoPaused = true;
    return {
      ...rule,
      undoCount: nextUndoCount,
      ...(shouldPause ? { paused: true, pausedAt: nowIso } : {}),
    };
  });
  return { rules, autoPaused };
}
