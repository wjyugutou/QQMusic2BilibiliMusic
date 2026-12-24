import type {
  QqPlaylist,
  QqPlaylistSongsResponse,
  QqPlaylistSource,
  QqSong,
  QqUserProfile,
} from '../../../shared/types.js';
import {
  type AndroidDevice,
  credentialMusicId,
  type Dictionary,
  dictionaryOf,
  identifierOf,
  isDictionary,
  numberOf,
  stringOf,
} from './androidDevice.js';
import {
  callMusicu,
  isCredentialRejection,
  type QqCredential,
  type QqHttpClient,
} from './musicuProtocol.js';

export const LIKED_SONGS_DIRID = 201;
export const FAVORITE_PLAYLIST_LIMIT = 1000;
export const FAVORITE_PLAYLIST_PAGE_SIZE = 100;
export const OWNED_SONGS_PAGE_SIZE = 100;
export const OWNED_SONGS_MAX_PAGES = 20; // up to 2000 songs
export const AUTHENTICATED_SONGS_PAGE_SIZE = 1000;
export const AUTHENTICATED_SONGS_MAX_PAGES = 10;

const OFFICIAL_PLAYLIST_DIR_TYPES: ReadonlySet<number> = new Set([2, 3]);
const ALBUM_MID_PATTERN = /^[0-9A-Za-z]+$/;
const ALBUM_COVER_URL_PATTERN =
  /\/T002R\d+x\d+M000([0-9A-Za-z]+)\.(?:jpg|jpeg|png|webp)(?:\?|$)/;

export const normalizeCoverUrl = (raw: unknown): string => {
  const url = stringOf(raw).trim();
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('http://')) return `https://${url.slice(7)}`;
  return url;
};

export const albumCoverUrlOf = (albumMid: unknown): string => {
  const mid = stringOf(albumMid).trim();
  return mid && ALBUM_MID_PATTERN.test(mid)
    ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${mid}.jpg?max_age=2592000`
    : '';
};

const albumMidOfCoverUrl = (url: unknown): string | undefined =>
  ALBUM_COVER_URL_PATTERN.exec(stringOf(url).trim())?.[1];

const isOfficialPlaylistEntry = (entry: unknown): boolean => {
  const dirType = numberOf(dictionaryOf(entry).dirType);
  return dirType !== undefined && OFFICIAL_PLAYLIST_DIR_TYPES.has(dirType);
};

const albumPicCoverUrlOf = (entry: unknown): string => {
  const mid = albumMidOfCoverUrl(dictionaryOf(entry).albumPicUrl);
  return mid ? albumCoverUrlOf(mid) : '';
};

const positiveIdOf = (value: unknown): number | undefined => {
  const text = identifierOf(value).trim();
  if (!/^\d+$/.test(text)) return undefined;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

const firstNonEmpty = (...values: unknown[]): string => {
  for (const value of values) {
    const text = stringOf(value).trim();
    if (text) return text;
  }
  return '';
};

const hasMoreOf = (page: Dictionary): boolean =>
  page.hasmore === true || numberOf(page.hasmore) === 1;

const songsOf = (data: Dictionary): unknown[] =>
  Array.isArray(data.songlist) ? data.songlist : [];

const songIdOf = (value: unknown): string => {
  const song = dictionaryOf(value);
  return identifierOf(song.mid ?? song.songmid ?? song.id ?? song.songid);
};

const playlistRawIdOf = (value: unknown): string => {
  const item = dictionaryOf(value);
  const rawTid = identifierOf(item.tid ?? item.dissid ?? item.id).trim();
  if (rawTid && rawTid !== '0') return rawTid;
  const dirId = numberOf(item.dirId ?? item.dirid);
  if (dirId !== undefined && dirId > 0) return String(dirId);
  return rawTid;
};

export const profileFromCredential = (credential: QqCredential): QqUserProfile => {
  const uin = credentialMusicId(credential);
  const nick = firstNonEmpty(credential.nick, credential.nickname) || uin || 'QQ 音乐用户';
  const avatarUrl = normalizeCoverUrl(firstNonEmpty(credential.logo, credential.avatarUrl));
  return {
    uin,
    nick,
    avatarUrl,
    loginType: credential.loginType,
  };
};

export const fetchUserProfile = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
): Promise<QqUserProfile> => {
  const data = await callMusicu(
    http,
    device,
    'get-login-user',
    'music.UserInfo.userInfoServer',
    'GetLoginUserInfo',
    {},
    credential,
  );
  const info = dictionaryOf(data.info);
  const fallback = profileFromCredential(credential);
  const nick =
    firstNonEmpty(info.nick, info.nickname, data.nick, data.nickname, fallback.nick) ||
    fallback.uin ||
    'QQ 音乐用户';
  const avatarUrl = normalizeCoverUrl(
    firstNonEmpty(
      info.headpic,
      info.logo,
      info.avatarUrl,
      info.headurl,
      data.logo,
      data.avatarUrl,
      fallback.avatarUrl,
    ),
  );
  return {
    uin: fallback.uin,
    nick,
    avatarUrl,
    loginType: credential.loginType,
  };
};

const mapPlaylistEntry = (
  raw: unknown,
  source: QqPlaylistSource,
  defaultCreator: string,
): QqPlaylist | null => {
  if (!isDictionary(raw)) return null;
  const id = playlistRawIdOf(raw);
  const dirId = numberOf(raw.dirId ?? raw.dirid) ?? 0;
  if (!id && dirId <= 0) return null;

  const dirType = numberOf(raw.dirType ?? raw.dirtype);
  const isLiked = source === 'created' && dirId === LIKED_SONGS_DIRID;
  const isPrivate = numberOf(raw.dirShow ?? raw.dir_show) === 2;
  const name =
    firstNonEmpty(raw.dirName, raw.dissname, raw.name, raw.title) ||
    (isLiked ? '我喜欢' : `歌单 ${id || dirId}`);

  const officialCover = isOfficialPlaylistEntry(raw) ? albumPicCoverUrlOf(raw) : '';
  const coverUrl = normalizeCoverUrl(
    officialCover ||
      firstNonEmpty(
        raw.bigpicUrl,
        raw.picUrl,
        raw.picurl,
        raw.coverUrl,
        raw.logo,
        raw.albumPicUrl,
      ),
  );

  const songCount =
    numberOf(raw.songNum ?? raw.songnum ?? raw.song_cnt ?? raw.total_song_num) ?? 0;
  const creator = firstNonEmpty(raw.nick, raw.nickname, raw.host_nick) || defaultCreator;

  return {
    id: id || String(dirId),
    dirId,
    ...(dirType !== undefined ? { dirType } : {}),
    name,
    coverUrl,
    songCount: Math.max(0, Math.floor(songCount)),
    creator,
    source,
    ...(isLiked ? { isLiked: true } : {}),
    ...(isPrivate ? { isPrivate: true } : {}),
  };
};

export const fetchUserPlaylists = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
): Promise<QqPlaylist[]> => {
  const defaultCreator = firstNonEmpty(credential.nick, credential.nickname);
  const createdData = await callMusicu(
    http,
    device,
    'get-user-playlists',
    'music.musicasset.PlaylistBaseRead',
    'GetPlaylistByUin',
    { uin: credentialMusicId(credential) },
    credential,
  );
  const rawCreated = Array.isArray(createdData.v_playlist) ? createdData.v_playlist : [];
  const createdPlaylists = rawCreated
    .map((entry) => mapPlaylistEntry(entry, 'created', defaultCreator))
    .filter((item): item is QqPlaylist => item !== null);

  const favoritedPlaylists: QqPlaylist[] = [];
  const encryptedUin = stringOf(credential.encryptUin).trim();
  if (encryptedUin) {
    const seenFavIds = new Set<string>();
    let offset = 0;
    try {
      while (offset < FAVORITE_PLAYLIST_LIMIT) {
        const favoritePage = await callMusicu(
          http,
          device,
          'get-user-favorite-playlists',
          'music.musicasset.PlaylistFavRead',
          'CgiGetPlaylistFavInfo',
          { uin: encryptedUin, offset, size: FAVORITE_PLAYLIST_PAGE_SIZE },
          credential,
        );
        const pageItems = Array.isArray(favoritePage.v_list) ? favoritePage.v_list : [];
        let fresh = 0;
        for (const item of pageItems) {
          const rawId = playlistRawIdOf(item);
          if (rawId && seenFavIds.has(rawId)) continue;
          if (rawId) seenFavIds.add(rawId);
          fresh += 1;
          const mapped = mapPlaylistEntry(item, 'favorited', '');
          if (mapped) favoritedPlaylists.push(mapped);
        }
        offset += pageItems.length;
        if (!hasMoreOf(favoritePage) || fresh === 0 || pageItems.length === 0) {
          break;
        }
      }
    } catch (error) {
      if (isCredentialRejection(error)) throw error;
      // Keep created playlists available if favorited playlists endpoint fails transiently.
    }
  }

  // Deduplicate by playlist id (created takes precedence over favorited).
  const seen = new Set<string>();
  const dedupedCreated: QqPlaylist[] = [];
  for (const item of createdPlaylists) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    dedupedCreated.push(item);
  }
  const dedupedFavorited: QqPlaylist[] = [];
  for (const item of favoritedPlaylists) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    dedupedFavorited.push(item);
  }

  const liked = dedupedCreated.filter((item) => item.isLiked || item.dirId === LIKED_SONGS_DIRID);
  const otherCreated = dedupedCreated.filter(
    (item) => !item.isLiked && item.dirId !== LIKED_SONGS_DIRID,
  );

  return [...liked, ...otherCreated, ...dedupedFavorited];
};

interface CollectedPages {
  first: Dictionary;
  songs: unknown[];
}

const collectSongListPages = async (
  readPage: (songBegin: number, songNum: number) => Promise<Dictionary>,
  pageSize: number,
  maxPages: number,
): Promise<CollectedPages> => {
  const first = await readPage(0, pageSize);
  const firstSongs = songsOf(first);
  const songs: unknown[] = [];
  const seen = new Set<string>();
  for (const song of firstSongs) {
    const id = songIdOf(song);
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    songs.push(song);
  }

  const dirinfo = dictionaryOf(first.dirinfo);
  const total = numberOf(first.total_song_num) ?? numberOf(dirinfo.songnum);
  const readAll = () => total !== undefined && songs.length >= total;

  let last = first;
  let lastRawCount = firstSongs.length;
  let offset = firstSongs.length;

  for (let page = 1; page < maxPages; page += 1) {
    const shouldContinue =
      hasMoreOf(last) || (total !== undefined && songs.length < total && lastRawCount > 0);
    if (!shouldContinue || lastRawCount === 0 || readAll()) break;

    last = await readPage(offset, pageSize);
    const pageSongs = songsOf(last);
    lastRawCount = pageSongs.length;
    if (pageSongs.length === 0) break;

    const allRepeated = pageSongs.every((song) => {
      const id = songIdOf(song);
      return id !== '' && seen.has(id);
    });
    if (allRepeated) break;

    for (const song of pageSongs) {
      const id = songIdOf(song);
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      songs.push(song);
    }
    offset += pageSongs.length;
  }

  return { first, songs };
};

const fetchOwnedPlaylistPages = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
  disstid: number,
  dirid: number,
): Promise<CollectedPages> => {
  const encryptedUin = stringOf(credential.encryptUin).trim();
  if (!encryptedUin) {
    throw new Error('QQ 音乐凭证缺少 encryptUin，无法读取自建歌单');
  }
  const phase = dirid === LIKED_SONGS_DIRID ? 'get-user-liked-songs' : 'get-owned-playlist-songs';
  return collectSongListPages(
    (songBegin, songNum) =>
      callMusicu(
        http,
        device,
        phase,
        'music.srfDissInfo.DissInfo',
        'CgiGetDiss',
        {
          disstid,
          dirid,
          tag: true,
          song_begin: songBegin,
          song_num: songNum,
          userinfo: true,
          orderlist: true,
          enc_host_uin: encryptedUin,
        },
        credential,
      ),
    OWNED_SONGS_PAGE_SIZE,
    OWNED_SONGS_MAX_PAGES,
  );
};

const fetchAuthenticatedDissPages = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
  disstid: number,
): Promise<CollectedPages> => {
  return collectSongListPages(
    (songBegin, songNum) =>
      callMusicu(
        http,
        device,
        'get-song-list-detail',
        'music.srfDissInfo.aiDissInfo',
        'uniform_get_Dissinfo',
        {
          disstid,
          userinfo: 1,
          tag: 1,
          orderlist: 1,
          song_begin: songBegin,
          song_num: songNum,
          onlysonglist: 0,
          enc_host_uin: '',
        },
        credential,
      ),
    AUTHENTICATED_SONGS_PAGE_SIZE,
    AUTHENTICATED_SONGS_MAX_PAGES,
  );
};

const mapRawSong = (rawValue: unknown, index: number): QqSong | null => {
  if (!isDictionary(rawValue)) return null;
  const id = numberOf(rawValue.id ?? rawValue.songid) ?? 0;
  const mid = firstNonEmpty(rawValue.mid, rawValue.songmid);
  const name = firstNonEmpty(rawValue.name, rawValue.title, rawValue.songname);
  if (!name && !mid && id <= 0) return null;

  const subtitle = firstNonEmpty(rawValue.subtitle) || undefined;
  const rawSingers = Array.isArray(rawValue.singer) ? rawValue.singer : [];
  const singers = rawSingers
    .map((entry) => {
      const singer = dictionaryOf(entry);
      return firstNonEmpty(singer.name, singer.title);
    })
    .filter(Boolean);

  const albumObj = dictionaryOf(rawValue.album);
  const album = firstNonEmpty(albumObj.name, albumObj.title, rawValue.albumname);
  const albumMid = firstNonEmpty(albumObj.mid, rawValue.albummid);
  const duration = Math.max(0, Math.floor(numberOf(rawValue.interval ?? rawValue.duration) ?? 0));
  const coverUrl = albumCoverUrlOf(albumMid);

  return {
    index,
    id,
    mid,
    name: name || mid || `曲目 ${index + 1}`,
    ...(subtitle ? { subtitle } : {}),
    singers,
    album,
    duration,
    coverUrl,
  };
};

const toPlaylistSongsResponse = (
  playlistId: string,
  dirId: number | undefined,
  collected: CollectedPages,
): QqPlaylistSongsResponse => {
  const songs: QqSong[] = [];
  for (const rawSong of collected.songs) {
    const mapped = mapRawSong(rawSong, songs.length);
    if (mapped) songs.push(mapped);
  }

  const first = collected.first;
  const dirinfo = dictionaryOf(first.dirinfo);
  const name =
    firstNonEmpty(dirinfo.title, dirinfo.dissname, dirinfo.dirName, first.dissname, first.title) ||
    (dirId === LIKED_SONGS_DIRID ? '我喜欢' : `歌单 ${playlistId}`);
  const coverUrl = normalizeCoverUrl(
    firstNonEmpty(
      dirinfo.picurl,
      dirinfo.bigpicUrl,
      dirinfo.picUrl,
      first.logo,
      songs.find((song) => song.coverUrl)?.coverUrl,
    ),
  );
  const reportedTotal =
    numberOf(first.total_song_num) ?? numberOf(dirinfo.songnum) ?? songs.length;

  return {
    playlist: {
      id: identifierOf(dirinfo.id) || playlistId,
      name,
      ...(coverUrl ? { coverUrl } : {}),
      songCount: Math.max(songs.length, Math.floor(reportedTotal)),
    },
    songs,
  };
};

export interface FetchPlaylistSongsOptions {
  source?: QqPlaylistSource;
  dirId?: number;
}

export const fetchPlaylistSongs = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
  playlistId: string,
  options: FetchPlaylistSongsOptions = {},
): Promise<QqPlaylistSongsResponse> => {
  const trimmedId = playlistId.trim();
  const dirId =
    options.dirId !== undefined && Number.isFinite(options.dirId) && options.dirId > 0
      ? Math.floor(options.dirId)
      : undefined;
  const numericDisstid = positiveIdOf(trimmedId);
  const isLiked = dirId === LIKED_SONGS_DIRID;
  const preferOwned = options.source === 'created' || isLiked;
  const hasEncryptUin = Boolean(stringOf(credential.encryptUin).trim());

  const runOwned = async (): Promise<CollectedPages> => {
    const primaryDisstid = isLiked
      ? numericDisstid === LIKED_SONGS_DIRID
        ? 0
        : (numericDisstid ?? 0)
      : (numericDisstid ?? 0);
    const primaryDirid = dirId ?? 0;
    const result = await fetchOwnedPlaylistPages(
      http,
      device,
      credential,
      primaryDisstid,
      primaryDirid,
    );
    if (isLiked && result.songs.length === 0 && primaryDisstid !== 0) {
      const retry = await fetchOwnedPlaylistPages(http, device, credential, 0, LIKED_SONGS_DIRID);
      if (retry.songs.length > 0) return retry;
    }
    return result;
  };

  if (preferOwned) {
    let ownedResult: CollectedPages | null = null;
    let ownedError: unknown = null;
    if (hasEncryptUin && (numericDisstid !== undefined || dirId !== undefined)) {
      try {
        ownedResult = await runOwned();
      } catch (error) {
        if (isCredentialRejection(error)) throw error;
        ownedError = error;
      }
    }

    if (ownedResult && ownedResult.songs.length > 0) {
      return toPlaylistSongsResponse(trimmedId, dirId, ownedResult);
    }

    const canFallbackToDissinfo =
      numericDisstid !== undefined && !(isLiked && numericDisstid === LIKED_SONGS_DIRID);
    if (canFallbackToDissinfo) {
      try {
        const fallbackResult = await fetchAuthenticatedDissPages(
          http,
          device,
          credential,
          numericDisstid,
        );
        if (fallbackResult.songs.length > 0 || !ownedResult) {
          return toPlaylistSongsResponse(trimmedId, dirId, fallbackResult);
        }
      } catch (error) {
        if (isCredentialRejection(error)) throw error;
        if (!ownedResult && !ownedError) ownedError = error;
      }
    }

    if (ownedResult) {
      return toPlaylistSongsResponse(trimmedId, dirId, ownedResult);
    }
    throw ownedError ?? new Error('无法获取该歌单的歌曲列表');
  }

  // Favorited / other playlists: prefer uniform_get_Dissinfo, fallback to CgiGetDiss.
  let dissResult: CollectedPages | null = null;
  let dissError: unknown = null;
  if (numericDisstid !== undefined) {
    try {
      dissResult = await fetchAuthenticatedDissPages(http, device, credential, numericDisstid);
    } catch (error) {
      if (isCredentialRejection(error)) throw error;
      dissError = error;
    }
  }

  if (dissResult && dissResult.songs.length > 0) {
    return toPlaylistSongsResponse(trimmedId, dirId, dissResult);
  }

  if (hasEncryptUin && (numericDisstid !== undefined || dirId !== undefined)) {
    try {
      const fallbackOwned = await runOwned();
      if (fallbackOwned.songs.length > 0 || !dissResult) {
        return toPlaylistSongsResponse(trimmedId, dirId, fallbackOwned);
      }
    } catch (error) {
      if (isCredentialRejection(error)) throw error;
      if (!dissResult && !dissError) dissError = error;
    }
  }

  if (dissResult) {
    return toPlaylistSongsResponse(trimmedId, dirId, dissResult);
  }
  throw dissError ?? new Error('歌单 ID 无效或无法获取歌曲列表');
};
