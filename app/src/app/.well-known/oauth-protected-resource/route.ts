import {
  metadataCorsOptionsRequestHandler,
  protectedResourceHandlerClerk,
} from "@clerk/mcp-tools/next";

export const OPTIONS = metadataCorsOptionsRequestHandler();
export const GET = protectedResourceHandlerClerk({
  resourceUrl: "/api/mcp",
  // Clients use this list when requesting consent; the provider also serves scopes
  // that this resource does not need and dynamic clients may not be allowed to request.
  scopes_supported: ["profile", "email", "offline_access", "write"],
});
