import { ApiError } from "@roomencore/client";

/** What to show for a failed call: the server's detail, `fallback` when it sent none, or that it can't be reached. */
export function errorText(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return "Couldn't reach RoomEncore.";
  return e.message !== `${e.status} ${e.code}` ? e.message : fallback;
}
