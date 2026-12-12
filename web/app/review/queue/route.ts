import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request) {
    return proxyBackendRequest(request, "/review/queue", { upstreamTimeoutMs: 40_000 });
}
