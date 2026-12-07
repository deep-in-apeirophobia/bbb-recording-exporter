import { describe, expect, it } from 'vitest';
import { parseRecordingUrl } from '@/lib/bbb/url';

const ID = '183f0bf3a0982a127bdb8161e0c44eb696b3e75c-1700000000000';

describe('parseRecordingUrl', () => {
  it.each([
    `https://bbb.example.com/playback/presentation/2.3/${ID}`,
    `https://bbb.example.com/playback/presentation/2.3/${ID}?meetingId=${ID}`,
    `https://bbb.example.com/playback/presentation/2.0/playback.html?meetingId=${ID}`,
    `https://bbb.example.com/presentation/${ID}/video/webcams.webm`,
    `  https://bbb.example.com/playback/presentation/2.3/${ID.toUpperCase()}  `,
  ])('detects %s', (url) => {
    expect(parseRecordingUrl(url)).toEqual({
      id: ID,
      origin: 'https://bbb.example.com',
      baseUrl: `https://bbb.example.com/presentation/${ID}/`,
    });
  });

  it.each(['not a url', 'https://example.com/watch?v=123', `ftp://bbb.example.com/${ID}`])('rejects %s', (url) => {
    expect(parseRecordingUrl(url)).toBeNull();
  });
});
