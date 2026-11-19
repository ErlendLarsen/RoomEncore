/** Not a queue item: radio streams (mirrors server music/streams.py) plus TV and line-in inputs. */
const NON_QUEUE = [
  "x-sonosapi-stream:", "x-sonosapi-radio:", "x-rincon-mp3radio:", "aac:", "x-sonosapi-hls:",
  "hls-radio:", "x-rincon-stream:", "x-sonos-htastream:", "x-sonosapi-hls-static:",
];

/** True only when the current uri is known to be a queue item. */
export function isQueueUri(uri: string | null | undefined): boolean {
  return !!uri && !NON_QUEUE.some((p) => uri.startsWith(p));
}
