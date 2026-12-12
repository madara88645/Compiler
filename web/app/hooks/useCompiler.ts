"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { showError } from "../lib/showError";
import { compilePrompt } from "../../lib/api/promptc";
import type { CompileMode, CompileResponse, SecurityFinding, SecurityMetadata } from "../../lib/api/types";

const REQUEST_TIMEOUT_MS = 190_000;

function extractSecurityMetadata(result: CompileResponse): SecurityMetadata | undefined {
    // Only extract REAL security metadata from SafetyHandler/PolicyHandler
    // The critique evaluates quality, not safety - do not conflate them

    // Primary safety signal: v1 security metadata from scan_text/SafetyHandler
    const initial = result.ir.metadata?.security;
    const latest = result.ir_v2?.metadata?.security;
    const v1Security = latest?.is_safe === false ? latest : initial;

    // Secondary safety signal: critical security/safety diagnostics from SafetyHandler
    const criticalSecurityDiagnostics = (result.ir_v2?.diagnostics ?? []).filter(
        (d) => d.severity === "critical" && (d.category === "security" || d.category === "safety"),
    );

    // If there are critical security diagnostics (not quality), merge them into findings
    if (criticalSecurityDiagnostics.length > 0 && v1Security) {
        const diagnosticFindings = criticalSecurityDiagnostics.map((d) => ({
            type: `${d.category}_diagnostic`,
            original: "***",
            masked: `[${d.category.toUpperCase()}: ${d.message}]`,
        }));

        return {
            ...v1Security,
            findings: [...(v1Security.findings || []), ...diagnosticFindings],
        };
    }

    // Return the original safety signal from SafetyHandler
    return v1Security;
}

export function useCompiler(model?: string) {
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<CompileResponse | null>(null);
    const [status, setStatus] = useState("Ready");
    const [securityFindings, setSecurityFindings] = useState<SecurityFinding[]>([]);
    const [redactedText, setRedactedText] = useState("");
    const [lastError, setLastError] = useState<unknown>(null);

    const controllerRef = useRef<AbortController | null>(null);
    useEffect(
        () => () => {
            controllerRef.current?.abort();
            controllerRef.current = null;
        },
        [],
    );
    const lastCallRef = useRef<{
        text: string;
        mode: CompileMode;
        useLlm: boolean;
        enableContextRetrieval: boolean;
        model?: string;
    } | null>(null);

    // `useLlm` selects the execution engine: true calls the selected model
    // pipeline, false stays on the server's deterministic heuristic pipeline only
    // (no LLM call is made — but this is still a network request to the same
    // backend, never claim "local-only" or "no API keys" based on this flag).
    const runCompile = useCallback(
        async (
            text: string,
            mode: CompileMode,
            useLlm: boolean = true,
            enableContextRetrieval: boolean = false,
            selected: string | undefined = model,
        ) => {
            if (!text.trim()) {
                return;
            }

            // Abort any in-flight request
            controllerRef.current?.abort();

            const controller = new AbortController();
            controllerRef.current = controller;
            const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

            lastCallRef.current = { text, mode, useLlm, enableContextRetrieval, model: selected };
            setLastError(null);
            setSecurityFindings([]);
            setRedactedText("");
            setResult(null);
            setLoading(true);
            setStatus("Generating...");

            try {
                setStatus(useLlm ? "Compiling with AI…" : "Compiling with rules…");

                const response = await compilePrompt(
                    {
                        text,
                        diagnostics: true,
                        v2: useLlm,
                        ...(useLlm && selected ? { model: selected } : {}),
                        render_v2_prompts: true,
                        mode,
                        enable_context_retrieval: enableContextRetrieval,
                    },
                    controller.signal,
                );

                if (controllerRef.current !== controller) return;
                if (controller.signal.aborted) throw new DOMException("Compilation timed out", "AbortError");
                const security = extractSecurityMetadata(response);
                if (security && !security.is_safe) {
                    lastCallRef.current = null;
                    setSecurityFindings(
                        security.findings?.length
                            ? security.findings
                            : [{ type: "sensitive_input", original: "***", masked: "***" }],
                    );
                    setRedactedText(security.redacted_text === text ? "" : security.redacted_text || "");
                    setStatus("Security Alert Detected");
                    return;
                }

                setResult(response);
                setStatus(`Done in ${response.processing_ms}ms`);
            } catch (error: unknown) {
                // Ignore aborts from a superseded request
                if (controller.signal.aborted && controllerRef.current !== controller) {
                    return;
                }
                console.error("Compile request failed", {
                    mode,
                    textLength: text.length,
                    aborted: controller.signal.aborted,
                });
                setLastError(error);
                showError(error);
                setStatus("Error");
            } finally {
                window.clearTimeout(timeoutId);
                if (controllerRef.current === controller) {
                    controllerRef.current = null;
                    setLoading(false);
                }
            }
        },
        [model],
    );

    const retry = useCallback(async () => {
        if (lastCallRef.current) {
            await runCompile(
                lastCallRef.current.text,
                lastCallRef.current.mode,
                lastCallRef.current.useLlm,
                lastCallRef.current.enableContextRetrieval,
                lastCallRef.current.model ?? "",
            );
        }
    }, [runCompile]);

    const resolveSecurityDecision = useCallback(
        async (mode: CompileMode, useLlm: boolean = true, enableContextRetrieval: boolean = false) => {
            const textToCompile = redactedText;
            if (!textToCompile.trim()) {
                return;
            }

            setSecurityFindings([]);
            await runCompile(textToCompile, mode, useLlm, enableContextRetrieval);
        },
        [redactedText, runCompile],
    );

    const cancelSecurityReview = useCallback(() => {
        setSecurityFindings([]);
        setRedactedText("");
        setLoading(false);
        setStatus("Cancelled");
    }, []);

    return {
        loading,
        result,
        status,
        lastError,
        securityFindings,
        redactedText,
        runCompile,
        retry,
        resolveSecurityDecision,
        cancelSecurityReview,
    };
}
