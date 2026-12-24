import { readJsonStore, writeJsonStore } from '../storage/store.js';
import {
  type AndroidDevice,
  buildQimeiRequest,
  createAndroidDevice,
  type Dictionary,
  dictionaryOf,
  identifierOf,
  isAndroidDevice,
  numberOf,
  parseDictionary,
  QIMEI_URL,
  stringOf,
} from './androidDevice.js';
import {
  callMusicu,
  QqDeviceBootstrapError,
  type QqHttpClient,
} from './musicuProtocol.js';

export const QIMEI_TTL_MS = 24 * 60 * 60 * 1000;
export const QIMEI_CLOCK_SKEW_RETRY_MS = 60 * 1000;
export const DEVICE_STORE_FILE = 'qq-device.json';

let cachedDevice: AndroidDevice | null = null;
let inflightBootstrap: Promise<AndroidDevice> | null = null;

export const buildQimeiHeadersAndBody = async (
  device: AndroidDevice,
  signedAt: Date = new Date(),
): Promise<{ headers: Record<string, string>; body: Dictionary }> => {
  return buildQimeiRequest(device, signedAt);
};

const serverClockSkewMs = (
  headers: Record<string, string | string[]>,
  localNow: number,
): number | undefined => {
  const date = headers.date;
  const serverAt = typeof date === 'string' ? Date.parse(date) : Number.NaN;
  return Number.isFinite(serverAt) ? serverAt - localNow : undefined;
};

const requestQimei = async (
  http: QqHttpClient,
  device: AndroidDevice,
  localNow: number,
  signedAt: number,
) => {
  const request = await buildQimeiHeadersAndBody(device, new Date(signedAt));
  const response = await http.post<unknown>(QIMEI_URL, request.body, { headers: request.headers });
  const outer = parseDictionary(response.data);
  const inner = parseDictionary(outer.data);
  const data = dictionaryOf(inner.data);
  return {
    httpStatus: response.status,
    qimei: stringOf(data.q16),
    qimei36: stringOf(data.q36),
    outerCode: numberOf(outer.code),
    innerCode: numberOf(inner.code),
    clockSkewMs: serverClockSkewMs(response.headers, localNow),
  };
};

export const ensureQimei = async (
  http: QqHttpClient,
  device: AndroidDevice,
  now: number = Date.now(),
): Promise<boolean> => {
  const fresh =
    Boolean(device.qimei) &&
    Boolean(device.qimei36) &&
    typeof device.qimeiSavedAt === 'number' &&
    now - device.qimeiSavedAt < QIMEI_TTL_MS;
  if (fresh) return false;

  let result = await requestQimei(http, device, now, now);
  const rejected = !result.qimei || !result.qimei36;
  const skewMs = result.clockSkewMs;
  if (rejected && skewMs !== undefined && Math.abs(skewMs) > QIMEI_CLOCK_SKEW_RETRY_MS) {
    result = await requestQimei(http, device, now, now + skewMs);
  }
  if (!result.qimei || !result.qimei36) {
    throw new QqDeviceBootstrapError(result.httpStatus, result.outerCode, result.innerCode);
  }

  device.qimei = result.qimei;
  device.qimei36 = result.qimei36;
  device.qimeiSavedAt = now;
  return true;
};

export const refreshAndroidSession = async (
  http: QqHttpClient,
  device: AndroidDevice,
): Promise<void> => {
  const data = await callMusicu(
    http,
    device,
    'get-session',
    'music.getSession.session',
    'GetSession',
    {
      uid: device.sessionUid ?? '',
      vkey: 0,
      caller: 0,
    },
  );
  const session = dictionaryOf(data.session);
  const uid = identifierOf(session.uid);
  const sid = identifierOf(session.sid);
  if (!uid || !sid) {
    throw new Error('GetSession response missing uid/sid');
  }
  device.sessionUid = uid;
  device.sessionSid = sid;
  device.sessionVkey = session.vkey;
};

export const loadOrCreateAndroidDevice = async (): Promise<AndroidDevice> => {
  if (cachedDevice) return cachedDevice;
  const stored = await readJsonStore<unknown>(DEVICE_STORE_FILE);
  if (isAndroidDevice(stored)) {
    cachedDevice = stored;
    return stored;
  }
  const created = createAndroidDevice();
  cachedDevice = created;
  await writeJsonStore(DEVICE_STORE_FILE, created);
  return created;
};

export const saveAndroidDevice = async (device: AndroidDevice): Promise<void> => {
  cachedDevice = device;
  await writeJsonStore(DEVICE_STORE_FILE, device);
};

export const ensureBootstrappedDevice = async (
  http: QqHttpClient,
  options: { forceSession?: boolean } = {},
): Promise<AndroidDevice> => {
  if (inflightBootstrap && !options.forceSession) {
    return inflightBootstrap;
  }

  const run = async (): Promise<AndroidDevice> => {
    const device = await loadOrCreateAndroidDevice();
    let changed = false;

    const qimeiChanged = await ensureQimei(http, device, Date.now());
    if (qimeiChanged) changed = true;

    if (qimeiChanged || !device.sessionUid || !device.sessionSid || options.forceSession) {
      await refreshAndroidSession(http, device);
      changed = true;
    }

    if (changed) {
      await saveAndroidDevice(device);
    }
    return device;
  };

  const task = run().finally(() => {
    if (inflightBootstrap === task) {
      inflightBootstrap = null;
    }
  });

  if (!options.forceSession) {
    inflightBootstrap = task;
  }
  return task;
};
