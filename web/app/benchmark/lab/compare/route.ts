import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request) {
    return proxyBackendRequest(request, "/benchmark/lab/compare", { upstreamTimeoutMs: 55_000 });
}
