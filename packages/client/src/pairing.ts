import { jsonRequest } from "./api";

/** Phone pairing (M6.3): a device with the token makes a short code; a new phone trades it for the token. */
export interface PairingCode { code: string; expires_at: number; pair_url: string }

/** Public: no token. Resolves to the API token; a wrong, expired or used code rejects with ApiError not_found. */
export async function claimPairing(baseUrl: string, code: string,
                                   fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<string> {
  return (await jsonRequest<{ token: string }>(fetchFn, `${baseUrl}/api/v1/pairing/claim`, "POST", null, { code })).token;
}
