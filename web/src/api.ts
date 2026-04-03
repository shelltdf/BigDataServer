export type ProjectType = 'static' | 'gis';

export type GisLayerType = 'vector' | 'raster' | 'terrain';

export interface GisLayer {
  id: string;
  name: string;
  visible: boolean;
  type: GisLayerType;
}

export interface ProjectSettings {
  static?: {
    defaultDocument?: string;
  };
  gis?: {
    notes?: string;
    layers?: GisLayer[];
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
