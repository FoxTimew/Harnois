import { z } from "zod";

// Zod's optional JIT probes Function(), which emits a CSP violation even when caught.
// Run before application modules become interactive; retain the interpreted validator.
z.config({ jitless: true });
