import { proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request) {
    if (!process.env.PROMPTC_STUDIO_BRIDGE) {
        return Response.json(
            { detail: "Personal connections require promptc studio on your computer." },
            { status: 404 },
        );
    }
    return proxyBackendRequest(request, "/connections/manage", { upstreamTimeoutMs: 45_000 });
}
