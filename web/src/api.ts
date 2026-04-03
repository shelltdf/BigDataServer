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
    rowLabels.push(
      `${d.getMonth() + 1}/${d.getDate()} ${['日', '一', '二', '三', '四', '五', '六'][d.getDay()]}`
    );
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
    const fd = new FormData();
    fd.append('relativeDir', relativeDir);
    for (const f of files) {
      const rel =
        (f as File & { webkitRelativePath?: string }).webkitRelativePath?.replace(/\\/g, '/') ||
        f.name;
      fd.append('files', f, rel);
    }
    xhr.send(fd);
  });
}
