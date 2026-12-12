import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Connections from "./Connections";
import type { Catalog, Provider } from "./catalog";

const openai: Provider = {
    id: "openai",
    name: "OpenAI",
    local: false,
    protocol: "responses",
    keyEnv: "OPENAI_API_KEY",
    modelsEnv: "OPENAI_MODELS",
    account: "",
};
const session = {
    id: "openai.studio::sample",
    provider: "openai",
    providerName: "OpenAI",
    source: "session",
    label: "sample",
} as const;

function mockStudio(overrides: Partial<Catalog> = {}) {
    const data: Catalog = {
        personal: true,
        providers: [
            openai,
            { ...openai, id: "azure", name: "Azure OpenAI", account: "Azure resource name" },
            { ...openai, id: "ollama", name: "Ollama", protocol: "chat", local: true },
        ],
        models: [],
        plan: { active: "", profiles: [] },
        ...overrides,
    };
    const calls: Record<string, string>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        if (url === "/connections/catalog") return Response.json(data);
        const body = JSON.parse(String(init?.body));
        calls.push(body);
        if (url === "/benchmark/lab/generate")
            return Response.json({ output: "Ready.", model: body.model, ms: 75 });
        if (url !== "/connections/manage") throw Error("Unexpected URL");
        if (body.action === "discover") return Response.json({ items: [{ id: "sample", label: "Sample" }] });
        if (body.action === "connect") data.models = [session];
        if (body.action === "disconnect") data.models = [];
        if (body.action === "sign-in") return Response.json({ url: "https://untrusted.example" });
        return Response.json({});
    });
    render(<Connections />);
    return calls;
}

afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
});

describe("AI connections", () => {
    it("offers setup instructions without personal credentials on the public site", async () => {
        const calls = mockStudio({ personal: false, plan: null });
        await screen.findByText("Server configuration");
        expect(screen.getByText(/OPENAI_API_KEY=/)).toHaveTextContent("PROMPTC_PROVIDERS=openai");
        expect(screen.queryByLabelText("OpenAI API key")).toBeNull();
        expect(screen.queryByText("Continue with ChatGPT")).toBeNull();
        expect(screen.getByText("promptc studio")).toBeInTheDocument();
        expect(calls).toEqual([]);
    });

    it("discovers models without inference and clears the session key before a separate test", async () => {
        const calls = mockStudio();
        const password = await screen.findByLabelText("OpenAI API key");
        expect(password).toHaveAttribute("type", "password");
        expect(screen.getByText("Add connection")).toBeDisabled();
        fireEvent.change(password, { target: { value: "local-test-only" } });
        fireEvent.click(screen.getByText("Load models"));
        const models = await screen.findByLabelText("Available models");
        fireEvent.change(models, { target: { value: "sample" } });
        fireEvent.click(screen.getByText("Add connection"));
        const send = await screen.findByRole("button", { name: "Send test" });
        expect(calls.map((c) => c.action)).toEqual(["discover", "connect"]);
        expect(calls[1]).toMatchObject({ provider: "openai", key: "local-test-only", models: "sample" });
        expect(password).toHaveValue("");
        expect(window.localStorage.length).toBe(0);
        expect(window.sessionStorage.length).toBe(0);
        fireEvent.click(send);
        await screen.findByText(/Received a reply from OpenAI/);
        expect(calls[2]).toEqual({
            purpose: "trial",
            model: session.id,
            prompt: "Reply with the single word Ready.",
        });
        fireEvent.click(screen.getByText("Disconnect"));
        await waitFor(() => expect(screen.queryByText("Send test")).toBeNull());
        expect(calls[3]).toEqual({ action: "disconnect", provider: "openai" });
    });

    it("clears keys when the provider changes and asks for resource IDs where needed", async () => {
        mockStudio();
        fireEvent.change(await screen.findByLabelText("OpenAI API key"), { target: { value: "test-only" } });
        fireEvent.click(screen.getByRole("button", { name: "Azure OpenAI" }));
        expect(screen.getByLabelText("Azure OpenAI API key")).toHaveValue("");
        fireEvent.change(screen.getByLabelText("Azure OpenAI API key"), { target: { value: "test-only" } });
        expect(screen.getByText("Load models")).toBeDisabled();
        fireEvent.change(screen.getByLabelText("Azure resource name"), { target: { value: "my-resource" } });
        expect(screen.getByText("Load models")).toBeEnabled();
        fireEvent.click(screen.getByRole("button", { name: "Ollama" }));
        expect(screen.queryByLabelText(/API key/)).toBeNull();
        expect(screen.getByText("Load models")).toBeEnabled();
    });

    it("only follows sign-in redirects to a one-time local listener", async () => {
        const calls = mockStudio();
        fireEvent.click(await screen.findByText("Continue with ChatGPT"));
        await screen.findByText("Unable to start sign-in on this computer.");
        expect(calls).toEqual([{ action: "sign-in", consent: false }]);
    });

    it("keeps registrations separate and confirms sign-out before revocation", async () => {
        const common = { email: "person@example.com", signedIn: true, sharing: true, paused: false };
        const calls = mockStudio({
            plan: {
                active: "one",
                profiles: [
                    { ...common, id: "one", label: "Connection 1" },
                    { ...common, id: "two", label: "Connection 2" },
                ],
            },
        });
        const first = (await screen.findByText(/Connection 1/)).closest(".conn-profile") as HTMLElement;
        expect(within(first).getByText(/Active/)).toBeInTheDocument();
        fireEvent.click(screen.getByText("Use account"));
        await waitFor(() => expect(calls).toEqual([{ action: "select", profile: "two" }]));
        await waitFor(() => expect(within(first).getByText("Sign out")).toBeEnabled());
        fireEvent.click(within(first).getByText("Sign out"));
        const dialog = screen.getByRole("dialog");
        expect(calls).toHaveLength(1);
        fireEvent.click(within(dialog).getByText("Sign out"));
        await waitFor(() => expect(calls[1]).toEqual({ action: "sign-out", profile: "one" }));
    });
});
