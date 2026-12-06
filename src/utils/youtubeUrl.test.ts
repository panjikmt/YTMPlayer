import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseYouTubeInput,
  formatDuration,
  formatTotalDuration,
  formatViewCount,
  shuffleTracks,
  moveTrackInQueue,
  dedupeTracks,
  parseLrcLyrics,
  findActiveLyricIndex,
} from './youtubeUrl';
import type { Track } from '../shared/types';

const makeTrack = (id: string, duration: number | null = 180): Track => ({
  id,
  title: `Track ${id}`,
  artist: 'Studio Artist',
  duration,
  thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  url: `https://www.youtube.com/watch?v=${id}`,
});

test('parseYouTubeInput classifies single links, playlists, watch+list, shorts, and queries', () => {
  const watch = parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.deepEqual(watch, {
    kind: 'single',
    videoId: 'dQw4w9WgXcQ',
    normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });

  const shortLink = parseYouTubeInput('https://youtu.be/jNQXAC9IVRw?t=5');
  assert.deepEqual(shortLink, {
    kind: 'single',
    videoId: 'jNQXAC9IVRw',
    normalizedUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  });

  const shorts = parseYouTubeInput('https://www.youtube.com/shorts/abcdefghijk');
  assert.deepEqual(shorts, {
    kind: 'single',
    videoId: 'abcdefghijk',
    normalizedUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  });

  const ytmPlaylist = parseYouTubeInput(
    'https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj'
  );
  assert.deepEqual(ytmPlaylist, {
    kind: 'playlist',
    playlistId: 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
    videoId: undefined,
    normalizedUrl: 'https://www.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
  });

  const watchWithList = parseYouTubeInput(
    'youtube.com/watch?v=jNQXAC9IVRw&list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj'
  );
  assert.deepEqual(watchWithList, {
    kind: 'playlist',
    playlistId: 'PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
    videoId: 'jNQXAC9IVRw',
    normalizedUrl:
      'https://www.youtube.com/watch?v=jNQXAC9IVRw&list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj',
  });

  const query = parseYouTubeInput('lofi hip hop study beats');
  assert.deepEqual(query, {
    kind: 'search',
    query: 'lofi hip hop study beats',
  });
});

test('formatDuration and formatTotalDuration format seconds cleanly', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration(null, true), 'LIVE');
  assert.equal(formatDuration(null, false), '--:--');

  assert.equal(formatTotalDuration([makeTrack('a', 120), makeTrack('b', 180)]), '5m');
  assert.equal(formatTotalDuration([makeTrack('a', 3600), makeTrack('b', 1800)]), '1h 30m');
  assert.equal(formatViewCount(1_250_000), '1.3M views');
});

test('queue helpers shuffle with anchor, move items, and dedupe', () => {
  const list = [makeTrack('a'), makeTrack('b'), makeTrack('c'), makeTrack('d')];

  const shuffled = shuffleTracks(list, 'b', () => 0.25);
  assert.equal(shuffled[0].id, 'b');
  assert.equal(shuffled.length, 4);

  const moved = moveTrackInQueue(list, 0, 2);
  assert.deepEqual(
    moved.map((t) => t.id),
    ['b', 'c', 'a', 'd']
  );

  const deduped = dedupeTracks([...list, makeTrack('b'), makeTrack('c')]);
  assert.deepEqual(
    deduped.map((t) => t.id),
    ['a', 'b', 'c', 'd']
  );
});

test('parseLrcLyrics and findActiveLyricIndex resolve synced timestamps', () => {
  const lrc = `
[00:12.50] First line of song
[00:18.00] Second line follows
[00:25.20] Final chorus line
`;
  const lines = parseLrcLyrics(lrc);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].time, 12.5);
  assert.equal(findActiveLyricIndex(lines, 5), -1);
  assert.equal(findActiveLyricIndex(lines, 13), 0);
  assert.equal(findActiveLyricIndex(lines, 18.2), 1);
  assert.equal(findActiveLyricIndex(lines, 40), 2);
});
