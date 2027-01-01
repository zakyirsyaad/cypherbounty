import { copyFileSync, mkdirSync } from "node:fs";
const bundled = new URL("../node_modules/@zama-fhe/sdk/dist/esm/encrypt.worker.js", import.meta.url);
const target = new URL("./public/fhe-worker.js", import.meta.url);
// The worker is the folder's only file and is ignored by Git, so a new clone has no folder yet.
mkdirSync(new URL("./", target), { recursive: true });
copyFileSync(bundled, target);
