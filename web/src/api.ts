export type ProjectType = 'static' | 'gis';

export type GisLayerType = 'vector' | 'raster' | 'terrain';

/** 通过「添加 OSM / GeoTIFF / SHP」创建的图层会带上 source，用于属性面板等 */
export type GisLayerSource = 'osm' | 'geotiff' | 'shp';

/** 服务端解析 GeoTIFF 得到的 GIS 信息（或非 tif 时为 null） */
export interface GisLayerGisInfo {
  width?: number;
  height?: number;
  bbox?: number[];
  epsg?: number | null;
  samples?: number;
  parseError?: string;
  /** TIFF IFD 级分辨率列表；仅 1 个 IFD 时表示无金字塔 */
  pyramid?: {
    imageCount: number;
    levels: Array<{ index: number; width: number; height: number }>;
  } | null;
}

/** 上传完成后由服务端返回并写入 project.json，用于属性展示 */
export interface GisLayerUploadMeta {
  sizeBytes: number;
  mtime?: string;
  gis?: GisLayerGisInfo | null;
}

export interface GisLayer {
  id: string;
  name: string;
  visible: boolean;
  type: GisLayerType;
  source?: GisLayerSource;
  /** 用户在属性里选择的本地文件名（写入 project.json，不含路径） */
  uploadFileName?: string;
  /** 相对于项目根目录的存储路径，如 gis/uploads/<layerId>/file.tif */
  uploadRelPath?: string;
  uploadMeta?: GisLayerUploadMeta;
}

/** POST /gis/upload 成功响应 */
export interface GisUploadResult {
  relativePath: string;
  storedName: string;
  sizeBytes?: number;
  mtime?: string;
  gis?: GisLayerGisInfo | null;
}

export interface ProjectSettings {
  static?: {
    defaultDocument?: string;
  };
  gis?: {
    notes?: string;
    layers?: GisLayer[];
    /** 为 true 时开放 TMS/XYZ 瓦片代理，供预览与外部 GIS 客户端使用 */
    tmsEnabled?: boolean;
    /** 瓦片 URL 文件后缀（不含点），如 png、jpg；须与请求路径一致 */
    tmsTileExt?: string;
    /** 为 true 时按需将瓦片写入项目目录 gis/tile-cache/mercator/…（优先读盘，未命中再渲染并写入） */
    tmsForceCache?: boolean;
  };
}

export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  /** Absolute path to project data directory */
  storagePath: string;
  /** Absolute path to project.json (portable config) */
  configPath: string;
  /** Paths relative to repository root (for display) */
  storagePathRelative?: string;
  configPathRelative?: string;
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export interface ServerInfo {
  version: string;
  dataDirectory: string;
  serverConfigPath: string;
  registryPath: string;
  /** Paths relative to repository root */
  dataDirectoryRelative?: string;
  serverConfigPathRelative?: string;
  registryPathRelative?: string;
  serverConfig: {
    schemaVersion?: number;
    updatedAt?: string;
    meta?: { description?: string };
  };
  /** GIS 图层上传单文件上限（字节），由服务器 GIS_UPLOAD_MAX_BYTES 决定 */
  gisUploadMaxBytes?: number;
  /** 本机 PATH 中是否可调用 gdaladdo（金字塔生成/删除） */
  gisGdalAvailable?: boolean;
}

export interface StatusPayload {
  version: string;
  uptimeSeconds: number;
  projectCount: number;
  timestamp: string;
}

export interface DashboardHttp {
  activeConnections: number;
  totalBytesIn: number;
  totalBytesOut: number;
}

export interface DashboardHeatmap {
  matrix: number[][];
  max: number;
  rowLabels: string[];
  columnLabels: string[];
}

export interface DashboardGeoRow {
  code: string;
  count: number;
  label: string;
}

export interface DashboardGeoHeatmap {
  rows: DashboardGeoRow[];
  max: number;
  total: number;
}

export interface DashboardMetrics extends StatusPayload {
  /** True when API fell back to /api/status (old server without /api/metrics/dashboard) */
  degraded?: boolean;
  http: DashboardHttp;
  heatmap: DashboardHeatmap;
  /** 按国家/地区聚合的访问（需服务端 geoip-lite） */
  geoHeatmap?: DashboardGeoHeatmap;
  cpu: {
    loadPercent: number;
    loadAvg?: number;
    cores: number;
    perCore: number[];
  } | null;
  memory: {
    total: number;
    used: number;
    available: number;
    usePercent: number;
  } | null;
  disk: {
    mount: string;
    usePercent: number;
    used: number;
    size: number;
  } | null;
  gpu: Array<{
    vendor: string;
    model: string;
    vram: number | null;
    vramDynamic: number | null;
    utilizationGpu: number | null;
  }> | null;
  network: {
    rxBytesPerSec: number;
    txBytesPerSec: number;
    rxBytesTotal: number;
    txBytesTotal: number;
  };
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

export async function fetchStatus(): Promise<StatusPayload> {
  const res = await fetch('/api/status');
  if (!res.ok) throw new Error(`status ${res.status}`);
  return parseJson<StatusPayload>(res);
}

function buildDegradedDashboard(s: StatusPayload): DashboardMetrics {
  const rowLabels: string[] = [];
  for (let row = 0; row < 7; row++) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - row));
    rowLabels.push(`${d.getMonth() + 1}/${d.getDate()}`);
  }
  return {
    ...s,
    degraded: true,
    http: { activeConnections: 0, totalBytesIn: 0, totalBytesOut: 0 },
    heatmap: {
      matrix: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)),
      max: 0,
      rowLabels,
      columnLabels: Array.from({ length: 24 }, (_, i) => String(i)),
    },
    geoHeatmap: { rows: [], max: 0, total: 0 },
    cpu: null,
    memory: null,
    disk: null,
    gpu: null,
    network: { rxBytesPerSec: 0, txBytesPerSec: 0, rxBytesTotal: 0, txBytesTotal: 0 },
  };
}

/**
 * Loads full metrics. If the server has not been restarted since adding the route,
 * `/api/metrics/dashboard` may return 404 — then we fall back to `/api/status` and
 * return placeholder metrics (`degraded: true`).
 */
export async function fetchDashboardMetrics(): Promise<DashboardMetrics> {
  const res = await fetch('/api/metrics/dashboard');
  if (res.status === 404) {
    const st = await fetchStatus();
    return buildDegradedDashboard(st);
  }
  if (!res.ok) throw new Error(`metrics ${res.status}`);
  const data = await parseJson<DashboardMetrics>(res);
  return { ...data, degraded: false };
}

export async function fetchServerInfo(): Promise<ServerInfo> {
  const res = await fetch('/api/server/info');
  if (!res.ok) throw new Error(`server info ${res.status}`);
  return parseJson<ServerInfo>(res);
}

/** 静态资源基址（兼容） */
export interface LinkBases {
  port: number;
  localhostOrigin?: string;
  lanOrigin: string;
  publicOrigin: string | null;
}

export async function fetchLinkBases(): Promise<LinkBases> {
  const res = await fetch('/api/server/link-bases', { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`link-bases ${res.status}`);
  return parseJson<LinkBases>(res);
}

/** 服务端生成的三种完整静态资源 URL */
export interface StaticLinkUrls {
  localhostUrl: string;
  lanUrl: string;
  publicUrl: string | null;
}

export async function fetchStaticLinkUrls(
  projectId: string,
  rel: string,
  kind: 'file' | 'directory'
): Promise<StaticLinkUrls> {
  const q = new URLSearchParams({ projectId, rel, kind });
  const res = await fetch(`/api/server/static-link-urls?${q}`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`static-link-urls ${res.status}`);
  return parseJson<StaticLinkUrls>(res);
}

export async function patchServerMeta(meta: { description?: string }): Promise<ServerInfo['serverConfig']> {
  const res = await fetch('/api/server/config', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ meta }),
  });
  const data = await parseJson<{ serverConfig?: ServerInfo['serverConfig']; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `config ${res.status}`);
  if (!data.serverConfig) throw new Error('invalid response');
  return data.serverConfig;
}

export async function fetchProjects(): Promise<Project[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error(`projects ${res.status}`);
  const data = await parseJson<{ projects: Project[] }>(res);
  return data.projects ?? [];
}

export async function fetchProject(id: string): Promise<Project> {
  const res = await fetch(`/api/projects/${id}`);
  const data = await parseJson<{ project?: Project; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `project ${res.status}`);
  if (!data.project) throw new Error('invalid response');
  return data.project;
}

export async function createProject(name: string, type: ProjectType): Promise<Project> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, type }),
  });
  const data = await parseJson<{ project?: Project; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `create ${res.status}`);
  if (!data.project) throw new Error('invalid response');
  return data.project;
}

export async function patchProject(
  id: string,
  body: { name?: string; settings?: ProjectSettings }
): Promise<Project> {
  const res = await fetch(`/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await parseJson<{ project?: Project; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `patch ${res.status}`);
  if (!data.project) throw new Error('invalid response');
  return data.project;
}

/** POST 为 GeoTIFF 生成内部金字塔（需服务器安装 GDAL，PATH 中有 gdaladdo） */
export async function postGisPyramidGenerate(projectId: string, layerId: string): Promise<Project> {
  const res = await fetch(`/api/projects/${projectId}/gis/layers/${layerId}/pyramid/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await parseJson<{ project?: Project; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `pyramid ${res.status}`);
  if (!data.project) throw new Error('invalid response');
  return data.project;
}

/** SSE：生成金字塔时实时推送 gdaladdo 输出（与 postGisPyramidGenerate 二选一） */
export type GisPyramidStreamEvent =
  | { type: 'log'; channel: 'stderr' | 'stdout'; line: string }
  | { type: 'done'; project: Project }
  | { type: 'error'; message: string; code?: string };

function parseSseDataLines(block: string, onEvent: (ev: GisPyramidStreamEvent) => void): Project | undefined {
  let project: Project | undefined;
  for (const line of block.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const raw = line.startsWith('data: ') ? line.slice(6) : line.slice(5).trimStart();
    let ev: GisPyramidStreamEvent;
    try {
      ev = JSON.parse(raw) as GisPyramidStreamEvent;
    } catch {
      continue;
    }
    onEvent(ev);
    if (ev.type === 'done' && ev.project) project = ev.project;
    if (ev.type === 'error') throw new Error(ev.message);
  }
  return project;
}

export async function postGisPyramidGenerateStream(
  projectId: string,
  layerId: string,
  onEvent: (ev: GisPyramidStreamEvent) => void
): Promise<Project> {
  const url = `/api/projects/${projectId}/gis/layers/${layerId}/pyramid/generate?stream=1`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const data = await parseJson<{ error?: string }>(res).catch(() => ({}));
    throw new Error(data.error || `pyramid ${res.status}`);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error('no response body');
  const decoder = new TextDecoder();
  let buffer = '';
  let project: Project | undefined;

  const consumeBuffer = (): void => {
    buffer = buffer.replace(/\r\n/g, '\n');
    for (;;) {
      const sep = buffer.indexOf('\n\n');
      if (sep < 0) break;
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const p = parseSseDataLines(block, onEvent);
      if (p) project = p;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: true });
      consumeBuffer();
    }
    if (done) {
      buffer += decoder.decode();
      consumeBuffer();
      if (!project && buffer.trim()) {
        const p = parseSseDataLines(buffer, onEvent);
        if (p) project = p;
      }
      break;
    }
  }
  if (!project) throw new Error('pyramid stream ended without result');
  return project;
}

/** 瓦片预热任务状态（GET /gis/tile-cache/warm/status） */
export interface GisTileWarmStats {
  cacheHits: number;
  cacheReadMs: number;
  renderedCount: number;
  osmMs: number;
  geotiffMs: number;
  pngEncodeMs: number;
  diskWriteMs: number;
}

export interface GisTileWarmBottleneck {
  key: string;
  avgMs: number;
  breakdown: { osm: number; geotiff: number; pngEncode: number; disk: number } | null;
}

export interface GisTileWarmStatus {
  active: boolean;
  cancelled?: boolean;
  done: number;
  total: number;
  minZ?: number;
  maxZ?: number;
  error: string | null;
  percent?: number;
  startedAt?: string | null;
  elapsedMs?: number | null;
  etaMs?: number | null;
  estimatedEndAt?: string | null;
  concurrency?: number | null;
  bottleneck?: GisTileWarmBottleneck | null;
  stats?: GisTileWarmStats | null;
}

/** POST 启动后台预热（需已开 TMS 且开启磁盘缓存） */
export async function postGisTileWarm(
  projectId: string,
  body: { minZ?: number; maxZ?: number; concurrency?: number }
): Promise<{ ok: boolean; total: number; minZ: number; maxZ: number; concurrency?: number }> {
  const res = await fetch(`/api/projects/${projectId}/gis/tile-cache/warm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const data = await parseJson<{
    ok?: boolean;
    total?: number;
    minZ?: number;
    maxZ?: number;
    concurrency?: number;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || `warm ${res.status}`);
  return {
    ok: !!data.ok,
    total: data.total ?? 0,
    minZ: data.minZ ?? 0,
    maxZ: data.maxZ ?? 0,
    concurrency: data.concurrency,
  };
}

export async function getGisTileWarmStatus(projectId: string): Promise<GisTileWarmStatus> {
  const res = await fetch(`/api/projects/${projectId}/gis/tile-cache/warm/status`);
  const data = await parseJson<GisTileWarmStatus>(res);
  if (!res.ok) throw new Error(`warm status ${res.status}`);
  return data;
}

export async function postGisTileWarmStop(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/gis/tile-cache/warm/stop`, { method: 'POST' });
  if (!res.ok) {
    const data = await parseJson<{ error?: string }>(res);
    throw new Error(data.error || `warm stop ${res.status}`);
  }
}

/** DELETE 删除 GeoTIFF 内部金字塔 */
export async function deleteGisPyramid(projectId: string, layerId: string): Promise<Project> {
  const res = await fetch(`/api/projects/${projectId}/gis/layers/${layerId}/pyramid`, {
    method: 'DELETE',
  });
  const data = await parseJson<{ project?: Project; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `pyramid ${res.status}`);
  if (!data.project) throw new Error('invalid response');
  return data.project;
}

/**
 * 将 GIS 图层文件保存到服务器项目目录 `gis/uploads/<layerId>/`。
 * 使用 XHR 以支持上传进度；`onProgress` 传入时回调 0–100。
 */
export function uploadGisLayerFile(
  projectId: string,
  layerId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<GisUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const q = `?layerId=${encodeURIComponent(layerId)}`;
    xhr.open('POST', `/api/projects/${projectId}/gis/upload${q}`);
    xhr.setRequestHeader('X-Layer-Id', layerId);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      let data: GisUploadResult & { error?: string };
      try {
        data = JSON.parse(xhr.responseText || '{}') as GisUploadResult & { error?: string };
      } catch {
        reject(new Error(xhr.statusText || 'invalid response'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.relativePath && data.storedName != null) {
        resolve(data);
        return;
      }
      reject(new Error(data.error || `upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.onabort = () => reject(new Error('aborted'));
    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`/api/projects/${id}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    const data = await parseJson<{ error?: string }>(res);
    throw new Error(data.error || `delete ${res.status}`);
  }
}

export interface FsEntry {
  name: string;
  kind: 'directory' | 'file';
  size: number;
  mtime: string;
}

export interface FsListResult {
  path: string;
  absolutePath: string;
  entries: FsEntry[];
}

export async function listProjectFs(projectId: string, relPath: string): Promise<FsListResult> {
  const q = relPath ? `?path=${encodeURIComponent(relPath)}` : '';
  const res = await fetch(`/api/projects/${projectId}/fs${q}`);
  const data = await parseJson<FsListResult & { error?: string }>(res);
  if (!res.ok) throw new Error(data.error || `fs list ${res.status}`);
  return data;
}

export async function deleteProjectFsEntry(projectId: string, relPath: string): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/fs`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: relPath }),
  });
  if (res.ok || res.status === 204) return;
  const data = await parseJson<{ error?: string }>(res);
  throw new Error(data.error || `fs delete ${res.status}`);
}

export async function mkdirProjectFs(projectId: string, relPath: string): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/fs/mkdir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: relPath }),
  });
  if (res.ok) return;
  const data = await parseJson<{ error?: string }>(res);
  throw new Error(data.error || `mkdir ${res.status}`);
}

export async function renameProjectFsEntry(
  projectId: string,
  path: string,
  newName: string
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/fs/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, newName }),
  });
  if (res.ok) return;
  const data = await parseJson<{ error?: string }>(res);
  throw new Error(data.error || `rename ${res.status}`);
}

export interface UploadFileItem {
  path: string;
  relative: string;
  size: number;
}

export interface UploadFilesResult {
  uploaded: UploadFileItem[];
  count: number;
  totalSize: number;
}

/**
 * 多文件 / 文件夹上传（文件夹需用 webkitdirectory，第三段文件名携带相对路径）。
 * `relativeDir` 为目标父目录（`/ ` 分段），空字符串表示项目根。
 */
export function uploadFilesWithProgress(
  projectId: string,
  files: File[],
  relativeDir: string,
  onProgress?: (percent: number, loaded: number, total: number) => void
): Promise<UploadFilesResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/projects/${projectId}/upload`);
    xhr.onload = () => {
      const raw = xhr.responseText || '';
      let data: UploadFilesResult & { error?: string } = { uploaded: [], count: 0, totalSize: 0 };
      try {
        data = JSON.parse(raw || '{}') as typeof data;
      } catch {
        reject(new Error(raw.slice(0, 200) || `upload ${xhr.status}`));
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(data.error || `upload ${xhr.status}`));
        return;
      }
      resolve(data);
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.upload.onprogress = (e) => {
      if (!onProgress) return;
      if (e.lengthComputable) {
        onProgress(Math.round((100 * e.loaded) / Math.max(1, e.total)), e.loaded, e.total);
      } else {
        onProgress(0, e.loaded, 0);
      }
    };
    const paths = files.map((f) => {
      const rel =
        (f as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\\/g, '/') ||
        f.name;
      return rel;
    });
    const fd = new FormData();
    fd.append('relativeDir', relativeDir);
    /** 与 files 顺序一致；multipart 第三参数在部分环境下会丢路径，故单独传 JSON */
    fd.append('pathList', JSON.stringify(paths));
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      fd.append('files', f, f.name);
    }
    xhr.send(fd);
  });
}

async function readResponseBodyWithProgress(
  res: Response,
  onProgress?: (percent: number, loaded: number, total: number) => void
): Promise<Blob> {
  const lenHeader = res.headers.get('Content-Length');
  const total = lenHeader ? Number(lenHeader) : 0;
  const body = res.body;
  if (!body) return res.blob();
  const reader = body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      if (onProgress && total > 0) {
        onProgress(Math.min(99, Math.round((100 * loaded) / total)), loaded, total);
      }
    }
  }
  if (onProgress && total > 0) onProgress(100, total, total);
  else if (onProgress) onProgress(100, loaded, loaded);
  return new Blob(chunks);
}

/**
 * GET 下载为 Blob，并报告进度（依赖 Content-Length；无长度时仅在结束时完成）。
 * 单文件静态资源可走 HTTP Range 断点续传（由浏览器/下载器发起）。
 */
export function downloadBlobWithProgress(
  url: string,
  onProgress?: (percent: number, loaded: number, total: number) => void
): Promise<Blob> {
  return fetch(url, { credentials: 'same-origin' }).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return readResponseBodyWithProgress(res, onProgress);
  });
}

/** 将选中路径打成 zip 下载（可含目录）。 */
export async function downloadProjectZipBlob(
  projectId: string,
  paths: string[],
  onProgress?: (percent: number, loaded: number, total: number) => void
): Promise<Blob> {
  const res = await fetch(`/api/projects/${projectId}/fs/zip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text.slice(0, 200) || `zip ${res.status}`);
  }
  return readResponseBodyWithProgress(res, onProgress);
}

const DEFAULT_CHUNK_SIZE = 512 * 1024;
const CHUNK_UPLOAD_THRESHOLD = 3 * 1024 * 1024;

export function shouldUseChunkUpload(file: File): boolean {
  return file.size >= CHUNK_UPLOAD_THRESHOLD;
}

/**
 * 分片上传单文件（支持断点续传会话：请按顺序传 chunk；失败可重试同一 uploadId 从下一 chunk 重传，当前服务端仅内存会话）。
 */
export async function uploadFileInChunks(
  projectId: string,
  file: File,
  relativeDir: string,
  onProgress?: (percent: number, loaded: number, total: number) => void,
  chunkSize: number = DEFAULT_CHUNK_SIZE
): Promise<{ relative: string }> {
  const total = file.size;
  const totalChunks = Math.max(1, Math.ceil(total / chunkSize));
  let uploadId = '';
  let loaded = 0;
  /** 与 multipart 一致：文件夹上传时用 webkitRelativePath 保留子目录 */
  const relativeFilePath =
    (file as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\\/g, '/') ||
    file.name;
  for (let i = 0; i < totalChunks; i++) {
    const slice = file.slice(i * chunkSize, Math.min((i + 1) * chunkSize, total));
    const fd = new FormData();
    /** 必须先追加文本字段再追加文件，否则部分环境下 multer 无法填充 req.body，导致 400 */
    fd.append('chunkIndex', String(i));
    fd.append('totalChunks', String(totalChunks));
    fd.append('fileName', relativeFilePath);
    fd.append('relativePath', relativeFilePath);
    fd.append('relativeDir', relativeDir);
    if (uploadId) fd.append('uploadId', uploadId);
    fd.append('chunk', slice, 'chunk');
    const res = await fetch(`/api/projects/${projectId}/fs/upload-chunk`, {
      method: 'POST',
      body: fd,
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as {
      uploadId?: string;
      done?: boolean;
      relative?: string;
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || `chunk ${res.status}`);
    if (data.uploadId) uploadId = data.uploadId;
    loaded = Math.min(total, (i + 1) * chunkSize);
    if (onProgress) onProgress(Math.round((100 * loaded) / Math.max(1, total)), loaded, total);
    if (data.done && data.relative != null) return { relative: data.relative };
  }
  throw new Error('chunk upload incomplete');
}
