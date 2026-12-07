/**
 * BBB recording ids are `<40 hex sha1>-<13 digit ms timestamp>`.
 * They show up in all playback URL flavours:
 *   https://host/playback/presentation/2.3/<id>
 *   https://host/playback/presentation/2.3/<id>?meetingId=<id>
 *   https://host/playback/presentation/2.0/playback.html?meetingId=<id>
 *   https://host/presentation/<id>/...  (raw resources)
 */
const RECORDING_ID = /([0-9a-f]{40}-\d{13})/i;

export interface RecordingLocation {
  id: string;
  origin: string;
  /** Base URL of the recording's raw files, ending with `/`. */
  baseUrl: string;
}

export function parseRecordingUrl(input: string): RecordingLocation | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const match = RECORDING_ID.exec(url.pathname) ?? RECORDING_ID.exec(url.search);
  if (!match?.[1]) return null;

  const id = match[1].toLowerCase();
  return {
    id,
    origin: url.origin,
    baseUrl: `${url.origin}/presentation/${id}/`,
  };
}

/** Host permission pattern needed to fetch the recording from an extension page. */
export function originPattern(origin: string): string {
  return `${origin}/*`;
}
