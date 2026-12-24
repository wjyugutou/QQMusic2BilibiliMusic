export const DEFAULT_LLM_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_LLM_MODEL = 'deepseek-chat';

export const DEFAULT_LLM_SYSTEM_PROMPT = `你是一个返回 JSON 的助手和音乐类视频选择助手。
给你若干歌曲及对应的 B 站搜索结果，请你根据视频标题和相关信息，为每首歌选出音质最高，质量最高、音乐匹配的一条视频（每个视频含标题、bvid、点赞数、播放数、收藏数。默认排序位置就是给你的顺序）。选择时需综合考虑：
**并非**标题匹配关键词100%最好，更看重是否为高质量分享或音乐歌单的视频，但也不能匹配太错误到了其他歌；
**收藏数 ，点赞数， 播放数** 指标很重要，其中收藏数最重要；
尽量选择歌单形式或优质音乐分享的视频，以提供更舒适的歌曲试听体验。
也可以参考本身的排序（这是平台综合权重），搜索结果靠前视频的价值可能更大；
只输出JSON，不要多余解释。
输出格式示例：
[
  {"song_index":0,"bvid":"BVxxx..."},
  {"song_index":1,"bvid":"BVxxx..."},
  ...
]`;

// ---- QQ Music ----

export interface QqUserProfile {
  uin: string;
  nick: string;
  avatarUrl: string;
  loginType?: number;
}

export interface QqAuthStatus {
  loggedIn: boolean;
  profile: QqUserProfile | null;
}

export interface QqQrCreateResponse {
  qrId: string;
  imageDataUrl: string;
  expiresIn: number;
}

export type QqQrPollStatus = 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';

export interface QqQrPollResponse {
  status: QqQrPollStatus;
  message: string;
  profile?: QqUserProfile;
}

export type QqPlaylistSource = 'created' | 'favorited';

export interface QqPlaylist {
  id: string;
  dirId: number;
  dirType?: number;
  name: string;
  coverUrl: string;
  songCount: number;
  creator: string;
  source: QqPlaylistSource;
  isLiked?: boolean;
  isPrivate?: boolean;
}

export interface QqSong {
  index: number;
  id: number;
  mid: string;
  name: string;
  subtitle?: string;
  singers: string[];
  album: string;
  duration: number;
  coverUrl: string;
}

export interface QqPlaylistSongsResponse {
  playlist: {
    id: string;
    name: string;
    coverUrl?: string;
    songCount: number;
  };
  songs: QqSong[];
}

// ---- Bilibili ----

export interface BiliUserProfile {
  mid: number;
  uname: string;
  face: string;
}

export interface BiliAuthStatus {
  loggedIn: boolean;
  profile: BiliUserProfile | null;
}

export interface BiliQrCreateResponse {
  qrcodeKey: string;
  url: string;
  imageDataUrl: string;
  expiresIn: number;
}

export type BiliQrPollStatus = 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';

export interface BiliQrPollResponse {
  status: BiliQrPollStatus;
  message: string;
  profile?: BiliUserProfile;
}

export interface BiliFolder {
  id: number;
  fid: number;
  mid: number;
  title: string;
  mediaCount: number;
  isPrivate: boolean;
  isDefault: boolean;
}

export interface BiliVideoCandidate {
  bvid: string;
  aid: number;
  title: string;
  author: string;
  play: number;
  like: number | null;
  favorites: number;
  duration: string;
  pic: string;
  url: string;
  rank: number;
}

// ---- LLM Config ----

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  batchSize: number;
  candidateLimit: number;
  enrichLikes: boolean;
}

export interface LlmTestRequest {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface LlmTestResponse {
  ok: boolean;
  message: string;
  latencyMs?: number;
  replyPreview?: string;
}

// ---- Transfer / Match ----

export type SongMatchStatus = 'matched' | 'unmatched' | 'search_empty' | 'error';

export interface SongMatchResult {
  songIndex: number;
  song: QqSong;
  query: string;
  status: SongMatchStatus;
  matchedVideo: BiliVideoCandidate | null;
  candidates: BiliVideoCandidate[];
  reason?: string;
  selected: boolean;
}

export interface MatchSummary {
  total: number;
  matched: number;
  unmatched: number;
}

export interface MatchRequest {
  songs: QqSong[];
  llmConfig?: Partial<LlmConfig>;
}

export type MatchSseEvent =
  | {
      type: 'phase';
      phase: 'searching' | 'matching';
      message: string;
      completed: number;
      total: number;
    }
  | {
      type: 'song_searched';
      songIndex: number;
      songName: string;
      candidateCount: number;
      completed: number;
      total: number;
      error?: string;
    }
  | {
      type: 'batch_matched';
      batchIndex: number;
      totalBatches: number;
      results: SongMatchResult[];
    }
  | {
      type: 'complete';
      results: SongMatchResult[];
      summary: MatchSummary;
    }
  | {
      type: 'error';
      message: string;
    };

export interface ResearchSongRequest {
  song: QqSong;
  keyword: string;
  useLlm?: boolean;
  llmConfig?: Partial<LlmConfig>;
}

export interface ResearchSongResponse {
  result: SongMatchResult;
}

// ---- Transfer / Import ----

export interface ImportVideoItem {
  songIndex: number;
  songName: string;
  singers: string[];
  bvid: string;
  aid?: number;
  videoTitle: string;
}

export interface ImportRequest {
  mode: 'create' | 'existing';
  folderTitle?: string;
  folderIntro?: string;
  isPrivate?: boolean;
  existingMediaId?: number;
  items: ImportVideoItem[];
}

export interface ImportFolderInfo {
  id: number;
  title: string;
  url: string;
  created: boolean;
}

export interface ImportItemResult {
  songIndex: number;
  songName: string;
  bvid: string;
  aid?: number;
  videoTitle: string;
  status: 'added' | 'already_exists' | 'failed';
  message: string;
}

export interface ImportSummary {
  total: number;
  added: number;
  alreadyExists: number;
  failed: number;
}

export type ImportSseEvent =
  | {
      type: 'folder_ready';
      folder: ImportFolderInfo;
    }
  | {
      type: 'item_progress';
      completed: number;
      total: number;
      item: ImportItemResult;
    }
  | {
      type: 'complete';
      folder: ImportFolderInfo;
      results: ImportItemResult[];
      summary: ImportSummary;
    }
  | {
      type: 'error';
      message: string;
    };
