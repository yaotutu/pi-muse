import { createIdentityService } from "./domain/identity-service.js";
import { createSnapshotRoute } from "./http/snapshot.js";
import { createIdentityRoutes } from "./http/identity.js";
import { identitySnapshotEndpoints, identitySettingsEndpoints } from "./http/endpoints.js";
import type { Capability } from "../contract.js";

export { createIdentityRepository } from "./storage/identity-repository.js";

export const capability = {
  id: "identity",
  createService: createIdentityService,
  http: {
    endpoints: [...identitySnapshotEndpoints, ...identitySettingsEndpoints],
    routes: (dependencies) => [
      { prefix: "/", app: createSnapshotRoute(dependencies) },
      { prefix: "/", app: createIdentityRoutes(dependencies) },
    ],
  },
} as const satisfies Capability;
