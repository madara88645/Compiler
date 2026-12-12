// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/connections/manage/route";
import { GET } from "@/app/connections/catalog/route";

const origin = "http://127.0.0.1:3317";
const backend = "http://127.0.0.1:9132";

function request(extra: Record<string, string> = {}) {
  return new Request(origin + "/connections/manage", {
    method: "POST",
    headers: {
      host: new URL(origin).host,
      origin,
      "sec-fetch-site": "same-origin",
      "x-promptc-studio": "supplied-by-browser",
      "content-type": "application/json",
      ...extra,
    },
    body: JSON.stringify({ action: "sign-in" }),
  });
}

describe("local studio proxy", () => {
  beforeEach(() => {
    vi.stubEnv("INTERNAL_API_URL", backend);
    vi.stubEnv("PROMPTC_STUDIO_ORIGIN", origin);
    vi.stubEnv("PROMPTC_STUDIO_BRIDGE", "server-only");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends the bridge credential only from the studio to its local API", async () => {
    const result = await POST(request());
    expect(result.status).toBe(200);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe(backend + "/connections/manage");
    expect(new Headers(init?.headers).get("x-promptc-studio")).toBe("server-only");
    expect(result.headers.has("x-promptc-studio")).toBe(false);
    expect(init?.redirect).toBe("manual");
  });

  it.each([
    ["origin", "https://outside.example"],
    ["origin", ""],
    ["sec-fetch-site", "cross-site"],
    ["x-forwarded-host", "outside.example"],
    ["host", "localhost:3317"],
  ])("rejects a mismatched %s before forwarding the body", async (key, value) => {
    expect((await POST(request({ [key]: value }))).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never forwards the bridge to a hosted API", async () => {
    vi.stubEnv("INTERNAL_API_URL", "https://hosted.example");
    expect((await POST(request())).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks personal actions on the public site and strips caller bridge headers", async () => {
    vi.stubEnv("PROMPTC_STUDIO_BRIDGE", undefined);
    expect((await POST(request())).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
    const result = await GET(new Request(origin + "/connections/catalog", {
      headers: { "x-promptc-studio": "external-client" },
    }));
    expect(result.status).toBe(200);
    expect(new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers).has("x-promptc-studio")).toBe(false);
  });
});
