"use client";

import { useMessages } from "@/lib/i18n/Language";
import type { ReactNode } from "react";

import type { CompileResponse } from "../../lib/api/types";
import { humanizeIntentPolicyValue, normalizeIntentPolicy, type IntentDisplayGroup } from "./intent-policy-utils";

type IntentPolicyPanelProps = {
  result: CompileResponse;
};

function FieldLabel({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div>
      <div className="text-[13px] font-medium">{children}</div>
      {hint && <div className="mt-0.5 st-muted">{hint}</div>}
    </div>
  );
}

function FieldList({
  title,
  items,
  emptyLabel,
  hint,
}: {
  title: string;
  items: string[];
  emptyLabel: string;
  hint?: string;
}) {
  return (
    <div className="pc-intent-section">
      <div className="mb-1 text-sm font-semibold">{title}</div>
      {hint && <div className="mb-3 st-muted">{hint}</div>}
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <span
              key={item}
              className="st-chip"
            >
              {item}
            </span>
          ))}
        </div>
      ) : (
        <div className="st-muted">{emptyLabel}</div>
      )}
    </div>
  );
}

function IntentGroupBadge({ group }: { group: IntentDisplayGroup }) {
  const msg = useMessages();
  const styles: Record<IntentDisplayGroup, string> = {
    content: "border-cyan-400/20 bg-cyan-400/10 text-cyan-100",
    workflow: "border-violet-400/20 bg-violet-400/10 text-violet-100",
    risk: "border-amber-400/20 bg-amber-400/10 text-amber-100",
  };

  return (
    <span className={`rounded-md border px-2 py-1 text-[11px] font-medium ${styles[group]}`}>
      {msg(group)}
    </span>
  );
}

export default function IntentPolicyPanel({ result }: IntentPolicyPanelProps) {
  const msg = useMessages();
  const intentPolicy = normalizeIntentPolicy(result);

  return (
    <div className="pc-intent">
      <div className="pc-intent-grid">
        <div className="pc-intent-section">
          <div className="mb-1 text-sm font-semibold">
            {msg("Intent")}
          </div>
          <p className="mb-3 st-muted">
            {msg("What the compiler thinks you are trying to do.")}
          </p>
          <div className="space-y-3">
            <div>
              <FieldLabel hint={msg("What kind of work this request is about (code, ops, writing, …).")}>{msg("Domain")}</FieldLabel>
              <div className="mt-1 text-sm font-semibold">{intentPolicy.domain}</div>
            </div>
            <div>
              <FieldLabel hint={msg("Who the AI should act as while answering.")}>{msg("Persona")}</FieldLabel>
              <div className="mt-1 text-sm text-zinc-200">{humanizeIntentPolicyValue(intentPolicy.persona)}</div>
            </div>
            <div>
              <FieldLabel hint={msg("Specific intent signals the compiler picked up from your request.")}>{msg("Detected Intents")}</FieldLabel>
              <div className="mt-2">
                {intentPolicy.intentDetails.length > 0 ? (
                  <div className="grid gap-3">
                    {intentPolicy.intentDetails.map((intent) => (
                      <div
                        key={intent.key}
                        className="pt-2"
                      >
                        <div className="mb-1 st-flex st-between">
                          <div className="text-sm font-semibold text-white">{msg(intent.label)}</div>
                          <IntentGroupBadge group={intent.group} />
                        </div>
                        <div className="st-muted">{msg(intent.description)}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pt-2">
                    <div className="text-sm font-medium text-white">{msg("General Request")}</div>
                    <div className="mt-1 st-muted">
                      {msg("No special intent signals were inferred, so the compiler is treating this as a general-purpose request.")}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pc-intent-section">
          <div className="mb-1 text-sm font-semibold">
            {msg("Policy")}
          </div>
          <p className="mb-3 st-muted">
            {msg("Safety rules the compiler applied to this request.")}
          </p>
          <div className="grid gap-4">
            <div>
              <FieldLabel hint={msg("How cautious the compiler was when shaping the output.")}>{msg("Risk Level")}</FieldLabel>
              <div className="mt-1 text-sm font-semibold">{msg(humanizeIntentPolicyValue(intentPolicy.riskLevel))}</div>
            </div>
            <div>
              <FieldLabel hint={msg("Whether the result is meant to be run automatically or only suggested.")}>{msg("Execution Mode")}</FieldLabel>
              <div className="mt-1 text-sm font-semibold">{msg(humanizeIntentPolicyValue(intentPolicy.executionMode))}</div>
            </div>
            <div>
              <FieldLabel hint={msg("How private the input data looked to the scanner.")}>{msg("Data Sensitivity")}</FieldLabel>
              <div className="mt-1 text-sm text-zinc-200">{humanizeIntentPolicyValue(intentPolicy.dataSensitivity)}</div>
            </div>
            <div>
              <FieldLabel hint={msg("Categories the compiler flagged as needing extra care.")}>{msg("Risk Domains")}</FieldLabel>
              <div className="mt-1 text-sm text-zinc-200">
                {intentPolicy.riskDomains.length > 0
                  ? intentPolicy.riskDomains.map(humanizeIntentPolicyValue).join(", ")
                  : msg("None")}
              </div>
            </div>
          </div>
        </div>

        <FieldList
          title={msg("Allowed Tools")}
          hint={msg("Tools the resulting agent is permitted to call.")}
          items={intentPolicy.allowedTools.map(humanizeIntentPolicyValue)}
          emptyLabel="No tool allowlist needed for this request."
        />
        <FieldList
          title={msg("Forbidden Tools")}
          hint={msg("Tools the resulting agent is not permitted to call.")}
          items={intentPolicy.forbiddenTools.map(humanizeIntentPolicyValue)}
          emptyLabel="No explicit forbidden tools inferred."
        />
        <div className="col-span-full">
          <FieldList
            title={msg("Sanitization Rules")}
            hint={msg("Cleanups applied to the prompt before it was used.")}
            items={intentPolicy.sanitizationRules.map(humanizeIntentPolicyValue)}
            emptyLabel="No extra sanitization rules inferred."
          />
        </div>
      </div>
    </div>
  );
}
