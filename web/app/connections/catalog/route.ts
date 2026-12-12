import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function GET(request: Request) {
    return proxyBackendRequest(request, "/connections/catalog", { upstreamTimeoutMs: 45_000 });
}
