import type { CuratedMix, Track } from '../shared/types';

export const HERO_CONSOLE_IMAGE = '/src/assets/images/hero_studio_console_1796525157587.jpg';

export const CURATED_MIXES: CuratedMix[] = [
  {
    id: 'mix-lofi',
    title: 'Midnight Study Sessions',
    subtitle: 'Chillhop, rain ambience & dusty beats',
    query: 'lofi hip hop beats to relax study to',
    coverImage: '/src/assets/images/cover_midnight_lofi_1796525157940.jpg',
    mode: 'search',
  },
  {
    id: 'mix-synth',
    title: 'Nocturnal Synth & Electronic',
    subtitle: 'Deep melodic house, synthwave & ambient',
    query: 'melodic techno deep house ambient mix',
    coverImage: '/src/assets/images/cover_synth_horizon_1796525156962.jpg',
    mode: 'search',
  },
  {
    id: 'mix-acoustic',
    title: 'Acoustic & Live Sessions',
    subtitle: 'Unplugged studio recordings & vocals',
    query: 'NPR tiny desk acoustic live session',
    coverImage: '/src/assets/images/cover_acoustic_session_1796525158075.jpg',
    mode: 'search',
  },
];

export const EXAMPLE_PLAYLIST_URL =
  'https://www.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj';

export const QUICK_SEARCH_TAGS = [
  'Lofi Hip Hop',
  'City Pop',
  'Jazz Piano',
  'Indie Acoustic',
  'Synthwave',
];

export const STARTER_TRACKS: Track[] = [
  {
    id: 'rFZHOHl-L8A',
    title: 'lofi hip hop radio - beats to relax/study to',
    artist: 'Lofi Girl',
    duration: null,
    isLive: true,
    thumbnail: 'https://i.ytimg.com/vi/rFZHOHl-L8A/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=rFZHOHl-L8A',
  },
  {
    id: '4xDzrJKXOOY',
    title: 'synthwave radio - chill synth / retro beats',
    artist: 'Lofi Girl Synthwave',
    duration: null,
    isLive: true,
    thumbnail: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=4xDzrJKXOOY',
  },
  {
    id: '5yx6BWlEVcY',
    title: 'Chillhop Radio - jazzy & lofi hip hop beats',
    artist: 'Chillhop Music',
    duration: null,
    isLive: true,
    thumbnail: 'https://i.ytimg.com/vi/5yx6BWlEVcY/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=5yx6BWlEVcY',
  },
  {
    id: 'Dx5qFachd3A',
    title: 'Relaxing Jazz Piano Radio - Slow Jazz Music',
    artist: 'Cafe Music BGM channel',
    duration: null,
    isLive: true,
    thumbnail: 'https://i.ytimg.com/vi/Dx5qFachd3A/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=Dx5qFachd3A',
  },
];
