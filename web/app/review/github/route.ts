import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request) {
    return proxyBackendRequest(request, "/review/github", { upstreamTimeoutMs: 40_000 });
}
