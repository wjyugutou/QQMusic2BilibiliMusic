import type {
  QqAuthStatus,
  QqPlaylist,
  QqPlaylistSongsResponse,
  QqPlaylistSource,
  QqQrCreateResponse,
  QqQrPollResponse,
  QqUserProfile,
} from '../../../shared/types.js';
import { deleteJsonStore, readJsonStore, writeJsonStore } from '../storage/store.js';
import type { AndroidDevice } from './androidDevice.js';
import { ensureBootstrappedDevice } from './bootstrap.js';
import {
  createQqHttpClient,
  isCredentialRejection,
  type QqCredential,
  type QqHttpClient,
  refreshLoginCredential,
} from './musicuProtocol.js';
import {
  fetchPlaylistSongs,
  type FetchPlaylistSongsOptions,
  fetchUserPlaylists,
  fetchUserProfile,
  profileFromCredential,
} from './playlistService.js';
import {
  createPtloginQr,
  deletePtloginQrSession,
  exchangePtloginCredential,
  pollPtloginQr,
} from './ptlogin.js';

export const SESSION_STORE_FILE = 'qq-session.json';

export interface StoredQqSession {
  credential: QqCredential;
  profile: QqUserProfile;
  updatedAt: number;
}

export class QqAuthRequiredError extends Error {
  constructor(message = '请先扫码登录 QQ 音乐') {
    super(message);
    this.name = 'QqAuthRequiredError';
  }
}

const qqHttpClient: QqHttpClient = createQqHttpClient();
let cachedSession: StoredQqSession | null | undefined;
const inflightQrCompletions = new Map<string, Promise<QqUserProfile>>();

const isValidStoredSession = (value: unknown): value is StoredQqSession => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Partial<StoredQqSession>;
  const cred = candidate.credential;
  const profile = candidate.profile;
  return (
    typeof cred === 'object' &&
    cred !== null &&
    typeof cred.musickey === 'string' &&
    cred.musickey.length > 0 &&
    (typeof cred.musicid === 'string' || typeof cred.musicid === 'number') &&
    typeof cred.loginType === 'number' &&
    typeof profile === 'object' &&
    profile !== null &&
    typeof profile.uin === 'string' &&
    typeof profile.nick === 'string'
  );
};

export const loadStoredQqSession = async (): Promise<StoredQqSession | null> => {
  if (cachedSession !== undefined) return cachedSession;
  const stored = await readJsonStore<unknown>(SESSION_STORE_FILE);
  if (isValidStoredSession(stored)) {
    cachedSession = stored;
    return stored;
  }
  cachedSession = null;
  return null;
};

const saveStoredQqSession = async (
  credential: QqCredential,
  profile: QqUserProfile,
): Promise<StoredQqSession> => {
  const session: StoredQqSession = {
    credential,
    profile,
    updatedAt: Date.now(),
  };
  cachedSession = session;
  await writeJsonStore(SESSION_STORE_FILE, session);
  return session;
};

export const logoutQq = async (): Promise<void> => {
  cachedSession = null;
  await deleteJsonStore(SESSION_STORE_FILE);
};

const tryRefreshSession = async (
  device: AndroidDevice,
  session: StoredQqSession,
): Promise<StoredQqSession | null> => {
  try {
    const refreshedCredential = await refreshLoginCredential(
      qqHttpClient,
      device,
      session.credential,
    );
    const nextProfile = {
      ...profileFromCredential(refreshedCredential),
      nick: session.profile.nick || profileFromCredential(refreshedCredential).nick,
      avatarUrl:
        session.profile.avatarUrl || profileFromCredential(refreshedCredential).avatarUrl,
    };
    return await saveStoredQqSession(refreshedCredential, nextProfile);
  } catch {
    return null;
  }
};

const withQqSession = async <T>(
  operation: (ctx: {
    http: QqHttpClient;
    device: AndroidDevice;
    credential: QqCredential;
  }) => Promise<T>,
): Promise<T> => {
  const session = await loadStoredQqSession();
  if (!session) {
    throw new QqAuthRequiredError('请先扫码登录 QQ 音乐');
  }

  const device = await ensureBootstrappedDevice(qqHttpClient);
  try {
    return await operation({ http: qqHttpClient, device, credential: session.credential });
  } catch (error) {
    if (!isCredentialRejection(error)) throw error;
    const refreshed = await tryRefreshSession(device, session);
    if (!refreshed) {
      await logoutQq();
      throw new QqAuthRequiredError('QQ 音乐登录已过期，请重新扫码登录');
    }
    try {
      return await operation({ http: qqHttpClient, device, credential: refreshed.credential });
    } catch (retryError) {
      if (isCredentialRejection(retryError)) {
        await logoutQq();
        throw new QqAuthRequiredError('QQ 音乐登录已过期，请重新扫码登录');
      }
      throw retryError;
    }
  }
};

export const getQqAuthStatus = async (): Promise<QqAuthStatus> => {
  const session = await loadStoredQqSession();
  if (!session) {
    return { loggedIn: false, profile: null };
  }

  try {
    const device = await ensureBootstrappedDevice(qqHttpClient);
    try {
      const profile = await fetchUserProfile(qqHttpClient, device, session.credential);
      if (
        profile.nick !== session.profile.nick ||
        profile.avatarUrl !== session.profile.avatarUrl ||
        profile.uin !== session.profile.uin
      ) {
        await saveStoredQqSession(session.credential, profile);
      }
      return { loggedIn: true, profile };
    } catch (error) {
      if (!isCredentialRejection(error)) {
        // Transient upstream/network error: keep stored profile instead of forcing logout.
        return { loggedIn: true, profile: session.profile };
      }
      const refreshed = await tryRefreshSession(device, session);
      if (!refreshed) {
        await logoutQq();
        return { loggedIn: false, profile: null };
      }
      try {
        const refreshedProfile = await fetchUserProfile(
          qqHttpClient,
          device,
          refreshed.credential,
        );
        await saveStoredQqSession(refreshed.credential, refreshedProfile);
        return { loggedIn: true, profile: refreshedProfile };
      } catch (retryError) {
        if (isCredentialRejection(retryError)) {
          await logoutQq();
          return { loggedIn: false, profile: null };
        }
        return { loggedIn: true, profile: refreshed.profile };
      }
    }
  } catch {
    return { loggedIn: true, profile: session.profile };
  }
};

export const createQqQrLogin = async (): Promise<QqQrCreateResponse> => {
  const qr = await createPtloginQr();
  return {
    qrId: qr.qrId,
    imageDataUrl: qr.imageDataUrl,
    expiresIn: qr.expiresIn,
  };
};

const completePtloginSignIn = async (qrId: string, checkSigUrl: string): Promise<QqUserProfile> => {
  const existing = inflightQrCompletions.get(qrId);
  if (existing) return existing;

  const task = (async (): Promise<QqUserProfile> => {
    const credential = await exchangePtloginCredential(checkSigUrl);
    const device = await ensureBootstrappedDevice(qqHttpClient);
    let profile: QqUserProfile;
    try {
      profile = await fetchUserProfile(qqHttpClient, device, credential);
    } catch {
      profile = profileFromCredential(credential);
    }
    await saveStoredQqSession(credential, profile);
    deletePtloginQrSession(qrId);
    return profile;
  })().finally(() => {
    inflightQrCompletions.delete(qrId);
  });

  inflightQrCompletions.set(qrId, task);
  return task;
};

export const pollQqQrLogin = async (qrId: string): Promise<QqQrPollResponse> => {
  const inflight = inflightQrCompletions.get(qrId);
  if (inflight) {
    try {
      const profile = await inflight;
      return { status: 'confirmed', message: '登录成功', profile };
    } catch (error) {
      return {
        status: 'error',
        message: error instanceof Error ? error.message : '换取 QQ 音乐登录凭证失败',
      };
    }
  }

  const poll = await pollPtloginQr(qrId);
  if (poll.status !== 'confirmed' || !poll.checkSigUrl) {
    return { status: poll.status, message: poll.message };
  }

  try {
    const profile = await completePtloginSignIn(qrId, poll.checkSigUrl);
    return { status: 'confirmed', message: '登录成功', profile };
  } catch (error) {
    deletePtloginQrSession(qrId);
    return {
      status: 'error',
      message: error instanceof Error ? error.message : '换取 QQ 音乐登录凭证失败',
    };
  }
};

export const getUserPlaylists = async (): Promise<QqPlaylist[]> =>
  withQqSession(({ http, device, credential }) => fetchUserPlaylists(http, device, credential));

export const getPlaylistSongs = async (
  playlistId: string,
  options: { source?: QqPlaylistSource; dirId?: number } = {},
): Promise<QqPlaylistSongsResponse> =>
  withQqSession(({ http, device, credential }) =>
    fetchPlaylistSongs(http, device, credential, playlistId, options as FetchPlaylistSongsOptions),
  );

export { hash33, parsePtuiCallback, PtloginError } from './ptlogin.js';
export { createAndroidDevice, isAndroidDevice, type AndroidDevice } from './androidDevice.js';
export {
  QqProtocolError,
  QqDeviceBootstrapError,
  type QqCredential,
} from './musicuProtocol.js';
