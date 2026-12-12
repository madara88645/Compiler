import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function GET(request: Request) {
    return proxyBackendRequest(request, "/benchmark/lab/status", { upstreamTimeoutMs: 55_000 });
}
