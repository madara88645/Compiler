import { test } from "vitest";
import assert from "node:assert/strict";

test("normalizeIntentPolicy prefers ir_v2 policy fields", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir: { domain: "general", persona: "assistant", intents: [] },
    ir_v2: {
      domain: "finance",
      persona: "researcher",
      intents: ["risk"],
      policy: {
        risk_level: "high",
        risk_domains: ["financial"],
        allowed_tools: ["workspace_read"],
        forbidden_tools: ["secret_access"],
        sanitization_rules: ["mask_sensitive_values"],
        data_sensitivity: "confidential",
        execution_mode: "human_approval_required",
      },
    },
  });

  assert.equal(result.domain, "finance");
  assert.equal(result.persona, "researcher");
  assert.equal(result.riskLevel, "high");
  assert.equal(result.executionMode, "human_approval_required");
  assert.deepEqual(result.allowedTools, ["workspace_read"]);
});

test("normalizeIntentPolicy falls back to legacy ir metadata when ir_v2 is absent", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir: {
      domain: "security",
      persona: "assistant",
      intents: ["risk"],
      metadata: {
        risk_flags: ["security"],
      },
    },
  });

  assert.equal(result.domain, "security");
  assert.equal(result.persona, "assistant");
  assert.equal(result.riskLevel, "medium");
  assert.equal(result.executionMode, "advice_only");
  assert.deepEqual(result.riskDomains, ["security"]);
});

test("normalizeIntentPolicy returns ordered intent details with human-friendly labels", async () => {
  const { humanizeIntentPolicyValue, normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir_v2: {
      intents: ["risk", "review", "teaching", "debug"],
      policy: {
        allowed_tools: ["workspace_read", "run_tests"],
        forbidden_tools: ["write_outside_workspace"],
        sanitization_rules: ["mask_sensitive_values"],
        execution_mode: "human_approval_required",
      },
    },
  });

  assert.deepEqual(
    result.intentDetails.map((item) => item.key),
    ["teaching", "review", "debug", "risk"],
  );
  assert.equal(result.intentDetails[0]?.label, "Teaching");
  assert.equal(result.intentDetails[1]?.description.includes("review"), true);
  assert.equal(humanizeIntentPolicyValue(result.allowedTools[0]), "Workspace Read");
  assert.equal(humanizeIntentPolicyValue(result.allowedTools[1]), "Run Tests");
  assert.equal(humanizeIntentPolicyValue(result.forbiddenTools[0]), "Write Outside Workspace");
  assert.equal(humanizeIntentPolicyValue(result.sanitizationRules[0]), "Mask Sensitive Values");
  assert.equal(humanizeIntentPolicyValue(result.executionMode), "Human Approval Required");
});

test("normalizeIntentPolicy humanizes unknown intents without breaking", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir_v2: {
      intents: ["future_magic", "compare"],
    },
  });

  assert.deepEqual(
    result.intentDetails.map((item) => ({ key: item.key, label: item.label })),
    [
      { key: "compare", label: "Comparison" },
      { key: "future_magic", label: "Future Magic" },
    ],
  );
});

test("normalizeIntentDetails deduplicates repeated intents", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir_v2: {
      intents: ["risk", "teaching", "risk"],
    },
  });

  // [...new Set(intents)] inside normalizeIntentDetails removes the duplicate "risk"
  assert.equal(result.intentDetails.length, 2);
  const keys = result.intentDetails.map((item) => item.key);
  assert.ok(keys.includes("risk"), "Expected 'risk' in intentDetails keys");
  assert.ok(keys.includes("teaching"), "Expected 'teaching' in intentDetails keys");
});

test("normalizeIntentPolicy returns safe defaults when ir and ir_v2 are both absent", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({});

  assert.equal(result.domain, "general");
  assert.equal(result.persona, "assistant");
  assert.equal(result.riskLevel, "low");
  assert.equal(result.executionMode, "advice_only");
  assert.equal(result.dataSensitivity, "public");
  assert.deepEqual(result.allowedTools, []);
  assert.deepEqual(result.forbiddenTools, []);
  assert.deepEqual(result.sanitizationRules, []);
});

test("normalizeIntentPolicy maps legacy risk_flags 'financial' to riskLevel high", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  // No ir_v2, no policy — only legacy ir.metadata.risk_flags.
  // "financial" is not "security", so the ternary returns "high".
  const result = normalizeIntentPolicy({
    ir: {
      metadata: {
        risk_flags: ["financial"],
      },
    },
  });

  assert.equal(result.riskLevel, "high");
  assert.deepEqual(result.riskDomains, ["financial"]);
});

test("normalizeIntentPolicy falls back to ir when ir_v2 is present but missing fields", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  const result = normalizeIntentPolicy({
    ir: {
      domain: "fallback_domain",
      persona: "fallback_persona",
      intents: ["fallback_intent"],
    },
    ir_v2: {
      // ir_v2 exists, so source = ir_v2
      // but it lacks domain, persona, and intents
      policy: {
        risk_level: "low",
      },
    },
  });

  assert.equal(result.domain, "fallback_domain");
  assert.equal(result.persona, "fallback_persona");
  assert.deepEqual(result.intents, ["fallback_intent"]);
});

test("normalizeIntentDetails sorts alphabetically by label when group and order are equal", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");

  // "future_magic" and "compare" fall back to group "workflow", order 999
  // "unknown_a", "unknown_b", "unknown_c" will all have group "workflow", order 999.
  // We expect them to be sorted by label (which are humanized to "Unknown A", etc).
  const result = normalizeIntentPolicy({
    ir: {
      intents: ["unknown_c", "unknown_a", "unknown_b"],
    },
  });

  assert.deepEqual(
    result.intentDetails.map((item) => item.key),
    ["unknown_a", "unknown_b", "unknown_c"],
  );
});


test("a privacy topic does not overrule its assessment or hide critical findings", async () => {
  const { normalizeIntentPolicy } = await import("./intent-policy-utils.ts");
  const ir = { metadata: { risk_flags: ["privacy"] } };
  const ir_v2 = {
    policy: { risk_level: "low", risk_domains: ["privacy"], execution_mode: "auto_ok" },
  };
  const result = normalizeIntentPolicy({ ir, ir_v2 });
  assert.equal(result.riskLevel, "low");
  assert.deepEqual(result.riskDomains, ["privacy"]);
  const critical = normalizeIntentPolicy({
    ir,
    ir_v2: { ...ir_v2, diagnostics: [{ severity: "critical", category: "security", message: "Review" }] },
  });
  assert.equal(critical.riskLevel, "high");
  assert.equal(critical.executionMode, "advice_only");
  const unsafe = normalizeIntentPolicy({ ir, ir_v2: { ...ir_v2, metadata: { security: { is_safe: false } } } });
  assert.equal(unsafe.riskLevel, "high");
});
