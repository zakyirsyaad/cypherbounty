import { createPublicClient, fallback, http } from "viem";
import { bscTestnet } from "viem/chains";
import { dataSeedUrl, publicNodeUrl } from "@chain/src/history";

/** Server only. Next never puts this variable in browser code, so browsers use the public endpoints. */
export const serverRpc = process.env.CIPHERBOUNTY_RPC || undefined;

export function rpcUrls(preferred = serverRpc) {
  if (preferred && !/^https?:\/\//.test(preferred)) throw new Error("CIPHERBOUNTY_RPC must be an HTTP address");
  return [...(preferred ? [preferred] : []), publicNodeUrl, dataSeedUrl];
}

export function rpcTransport() {
  const options = { timeout: 10_000, retryCount: 0 } as const;
  return fallback(rpcUrls().map(url => http(url, options)), { retryCount: 1 });
}
export const chain = createPublicClient({
  chain: bscTestnet, transport: rpcTransport(), cacheTime: 0, pollingInterval: 1500,
});
