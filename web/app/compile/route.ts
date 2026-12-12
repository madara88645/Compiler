import { compilerProxyOptions, proxyBackendRequest } from "@/lib/server/backendProxy";

export async function POST(request: Request): Promise<Response> {
  return proxyBackendRequest(request, "/compile", await compilerProxyOptions(request, "compile"));
}
