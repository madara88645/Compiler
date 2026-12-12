import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request) {
    return proxyBackendRequest(request, "/benchmark/lab/generate", { upstreamTimeoutMs: 55_000 });
}
