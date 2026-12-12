import { compilerProxyOptions, proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request): Promise<Response> {
  return proxyBackendRequest(request, "/validate", await compilerProxyOptions(request, "validate"));
}
