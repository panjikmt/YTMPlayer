import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecommendationSeeds,
  cleanArtistName,
  cleanMusicTitle,
  createEmptyUserSession,
  filterRelatedTracks,
  recordPlayedTrack,
  recordSearchQuery,
  removeSearchQuery,
} from './recommendations';
import type { Track } from '../shared/types';

const makeTrack = (id: string, artist = 'Studio Artist', isLive = false): Track => ({
  id,
  title: `${artist} - Song ${id} (Official Music Video)`,
  artist,
  duration: isLive ? null : 210,
  isLive,
  thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  url: `https://www.youtube.com/watch?v=${id}`,
});

test('recordSearchQuery deduplicates case-insensitively and preserves newest order', () => {
  let history = recordSearchQuery([], 'Lofi Beats', 100);
  history = recordSearchQuery(history, 'City Pop', 200);
  history = recordSearchQuery(history, 'lofi beats', 300);

  assert.equal(history.length, 2);
  assert.equal(history[0].query, 'lofi beats');
  assert.equal(history[0].timestamp, 300);
  assert.equal(history[1].query, 'City Pop');

  const afterRemove = removeSearchQuery(history, 'CITY POP');
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].query, 'lofi beats');
});

test('recordPlayedTrack moves replayed track to front without duplicates', () => {
  const t1 = makeTrack('a1', 'Artist A');
  const t2 = makeTrack('b2', 'Artist B');
  let history = recordPlayedTrack([], t1);
  history = recordPlayedTrack(history, t2);
  history = recordPlayedTrack(history, t1);

  assert.deepEqual(
    history.map((t) => t.id),
    ['a1', 'b2']
  );
});

test('buildRecommendationSeeds extracts top artists, non-live seed track, and search queries', () => {
  const playHistory = [
    makeTrack('live1', 'Lofi Girl', true),
    makeTrack('song1', 'Nujabes - Topic', false),
    makeTrack('song2', 'Nujabes - Topic', false),
    makeTrack('song3', 'Uyama Hiroto', false),
  ];
  const searchHistory = [{ query: 'japanese jazz hip hop', timestamp: 1000 }];

  const seeds = buildRecommendationSeeds(playHistory, searchHistory, []);
  assert.equal(seeds.seedTrack?.id, 'song1');
  assert.equal(seeds.topArtists[0], 'Nujabes');
  assert.equal(seeds.searchQueries[0], 'japanese jazz hip hop');
  assert.match(seeds.reason, /Nujabes/);
  assert.match(seeds.reason, /japanese jazz hip hop/);
});

test('filterRelatedTracks excludes seed/existing tracks and dedupes', () => {
  const candidates = [
    makeTrack('seed1'),
    makeTrack('rel1'),
    makeTrack('rel2'),
    makeTrack('rel1'),
    makeTrack('rel3'),
  ];
  const filtered = filterRelatedTracks(candidates, new Set(['seed1']), 2);
  assert.deepEqual(
    filtered.map((t) => t.id),
    ['rel1', 'rel2']
  );
});

test('clean helpers and createEmptyUserSession normalize values', () => {
  assert.equal(cleanMusicTitle('Track Name (Official Music Video) [4K]'), 'Track Name');
  assert.equal(cleanArtistName('Bruno Mars - Topic'), 'Bruno Mars');

  const session = createEmptyUserSession('user_1', '  Panji  ', 500);
  assert.equal(session.userId, 'user_1');
  assert.equal(session.displayName, 'Panji');
  assert.equal(session.autoMixEnabled, true);
  assert.deepEqual(session.playHistory, []);
  assert.deepEqual(session.searchHistory, []);
});
