import { jsonRequest } from "./api";

/** Public: no token. Finishes a Spotify sign-in with the address the relay page forwarded to; the server checks its `state`.
 *  Rejects with ApiError when it is wrong, used or expired. */
export async function spotifyFinish(baseUrl: string, redirectUrl: string,
                                    fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  await jsonRequest<{ step: string }>(fetchFn, `${baseUrl}/api/v1/music/spotify/finish`, "POST", null, { redirect_url: redirectUrl });
}
