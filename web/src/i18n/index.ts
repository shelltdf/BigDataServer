import { ref, computed } from 'vue';

export type Locale = 'en' | 'zh';

const STORAGE_KEY = 'bigdata-locale';

function readStored(): Locale | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'en' || v === 'zh') return v;
  } catch {
    /* ignore */
  }
  return null;
}

export function detectLocale(): Locale {
  const s = readStored();
  if (s) return s;
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) {
    return 'zh';
  }
  return 'en';
}

const localeRef = ref<Locale>(detectLocale());

export function getLocale(): Locale {
  return localeRef.value;
}

export function setLocale(l: Locale): void {
  localeRef.value = l;
  try {
    localStorage.setItem(STORAGE_KEY, l);
  } catch {
    /* ignore */
  }
}

export const locale = localeRef;

type Msg = Record<string, string>;

const en: Msg = {
  'app.brand': 'BigDataServer',
  'app.admin': 'Admin',
  'app.dashboard': 'Dashboard',
  'app.language': 'Language',
  'app.lang.en': 'English',
  'app.lang.zh': '中文',

  'common.loading': 'Loading…',

  'static.title': 'Static file service — Manage',
  'static.back': '← Back to project list',
  'static.public': 'Public URL: paths under',
  'static.storage': 'Project storage (absolute)',
  'static.config': 'Project config file',
  'static.settings': 'Type settings',
  'static.defaultDoc': 'Default document',
  'static.save': 'Save settings',
  'static.saved': 'Saved to project.json.',
  'static.files': 'File manager',
  'static.filesHint':
    'Explorer: double-click folders; upload and new folder use the path in the address bar. project.json is protected.',
  'static.notStatic': 'This project is not a static file project.',

  'explorer.goRoot': 'Root',
  'explorer.up': 'Up',
  'explorer.refresh': 'Refresh',
  'explorer.newFolder': 'New folder',
  'explorer.newFolderPrompt': 'Folder name (no slashes)',
  'explorer.newFolderDefault': 'new-folder',
  'explorer.uploadFiles': 'Upload files',
  'explorer.uploadFolder': 'Upload folder',
  'explorer.uploadTarget': 'Upload / new folder target:',
  'explorer.root': 'Project root',
  'explorer.address': 'Path',
  'explorer.addressPlaceholder': 'Relative path, e.g. uploads or docs/a',
  'explorer.pathInvalid': 'Invalid path (no .. allowed).',
  'explorer.copyPath': 'Copy',
  'explorer.pathCopied': 'Path copied to clipboard.',
  'explorer.tree': 'Folders',
  'explorer.list': 'Current folder',
  'explorer.view': 'View',
  'explorer.view.details': 'Details',
  'explorer.view.list': 'List',
  'explorer.view.tiles': 'Large icons',
  'explorer.props': 'Properties',
  'explorer.propsEmpty': 'Select a file or folder in the list or tree for details and preview.',
  'explorer.name': 'Name',
  'explorer.type': 'Type',
  'explorer.size': 'Size',
  'explorer.modified': 'Modified',
  'explorer.folder': 'Folder',
  'explorer.file': 'File',
  'explorer.relPath': 'Relative path',
  'explorer.mtime': 'Modified',
  'explorer.preview': 'Preview',
  'explorer.preview.imageFail': 'Could not preview this image.',
  'explorer.preview.textFail': 'Could not load text preview.',
  'explorer.preview.textTruncated': '… (truncated)',
  'explorer.open': 'Open in browser',
  'explorer.copyUrl': 'Copy URL',
  'explorer.urlCopied': 'URL copied.',
  'explorer.qrHint': 'Scan to open (same network / public URL as in address bar)',
  'explorer.selectedN': '{n} items selected',
  'explorer.ctx.open': 'Open',
  'explorer.ctx.openFolder': 'Open folder',
  'explorer.ctx.copyUrl': 'Copy file URL',
  'explorer.ctx.copyPath': 'Copy relative path',
  'explorer.ctx.rename': 'Rename…',
  'explorer.ctx.delete': 'Delete',
  'explorer.ctx.refresh': 'Refresh list',
  'explorer.ctx.selectAll': 'Select all',
  'explorer.ctx.properties': 'Properties',
  'explorer.renameTitle': 'Rename',
  'explorer.renamePrompt': 'New name (no slashes)',
  'explorer.delete': 'Delete',
  'explorer.deleted': 'Deleted.',
  'explorer.folderCreated': 'Folder created.',
  'explorer.deleteConfirm': 'Confirm delete',
  'explorer.deleteDir': 'folder (with contents)',
  'explorer.deleteFile': 'file',
  'explorer.cancel': 'Cancel',
  'explorer.confirm': 'Delete',
  'explorer.loadingTree': 'Loading tree…',
  'explorer.loadingList': 'Loading list…',
  'explorer.emptyFolder': 'This folder is empty.',
  'explorer.treeEmpty': '(empty)',
  'explorer.uploading': 'Uploading',
  'explorer.uploaded': 'Uploaded',
  'explorer.items': 'items',

  'dashboard.geoTitle': 'Visits by region (country/area)',
  'dashboard.geoHint':
    'Estimated from client IP (geoip-lite). Private / LAN addresses count as “Local”.',
};

const zh: Msg = {
  'app.brand': 'BigDataServer',
  'app.admin': '管理',
  'app.dashboard': '仪表盘',
  'app.language': '语言',
  'app.lang.en': 'English',
  'app.lang.zh': '中文',

  'common.loading': '加载中…',

  'static.title': '静态文件服务 — 管理',
  'static.back': '← 返回项目列表',
  'static.public': '公开访问：',
  'static.storage': '项目存储（绝对路径）',
  'static.config': '项目配置文件',
  'static.settings': '类型设置',
  'static.defaultDoc': '默认文档',
  'static.save': '保存设置',
  'static.saved': '已保存到 project.json。',
  'static.files': '文件管理',
  'static.filesHint':
    '类似资源管理器：地址栏为相对路径；上传与新建文件夹均针对当前路径。project.json 受保护不可删除。',
  'static.notStatic': '该项目不是静态文件类型。',

  'explorer.goRoot': '根目录',
  'explorer.up': '向上',
  'explorer.refresh': '刷新',
  'explorer.newFolder': '新建文件夹',
  'explorer.newFolderPrompt': '文件夹名称（不含 \\ /）',
  'explorer.newFolderDefault': '新建文件夹',
  'explorer.uploadFiles': '上传文件',
  'explorer.uploadFolder': '上传文件夹',
  'explorer.uploadTarget': '上传 / 新建目标：',
  'explorer.root': '项目根目录',
  'explorer.address': '路径',
  'explorer.addressPlaceholder': '相对路径，例如 uploads 或 docs/a',
  'explorer.pathInvalid': '路径无效（禁止使用 ..）。',
  'explorer.copyPath': '复制',
  'explorer.pathCopied': '已复制到剪贴板。',
  'explorer.tree': '文件夹树',
  'explorer.list': '当前文件夹',
  'explorer.view': '视图',
  'explorer.view.details': '详细信息',
  'explorer.view.list': '列表',
  'explorer.view.tiles': '大图标',
  'explorer.props': '属性',
  'explorer.propsEmpty': '在列表或树中选择文件或文件夹以查看详情与预览。',
  'explorer.name': '名称',
  'explorer.type': '类型',
  'explorer.size': '大小',
  'explorer.modified': '修改日期',
  'explorer.folder': '文件夹',
  'explorer.file': '文件',
  'explorer.relPath': '相对路径',
  'explorer.mtime': '修改时间',
  'explorer.preview': '预览',
  'explorer.preview.imageFail': '无法预览此图片。',
  'explorer.preview.textFail': '无法加载文本预览。',
  'explorer.preview.textTruncated': '…（已截断）',
  'explorer.open': '在浏览器中打开',
  'explorer.copyUrl': '复制 URL',
  'explorer.urlCopied': '已复制 URL。',
  'explorer.qrHint': '手机扫码打开（需与当前地址栏同网段或可公网访问）',
  'explorer.selectedN': '已选 {n} 项',
  'explorer.ctx.open': '打开',
  'explorer.ctx.openFolder': '打开文件夹',
  'explorer.ctx.copyUrl': '复制文件 URL',
  'explorer.ctx.copyPath': '复制相对路径',
  'explorer.ctx.rename': '重命名…',
  'explorer.ctx.delete': '删除',
  'explorer.ctx.refresh': '刷新列表',
  'explorer.ctx.selectAll': '全选',
  'explorer.ctx.properties': '属性',
  'explorer.renameTitle': '重命名',
  'explorer.renamePrompt': '新名称（不含 \\ /）',
  'explorer.delete': '删除',
  'explorer.deleted': '已删除。',
  'explorer.folderCreated': '已创建文件夹。',
  'explorer.deleteConfirm': '确认删除',
  'explorer.deleteDir': '文件夹（含内容）',
  'explorer.deleteFile': '文件',
  'explorer.cancel': '取消',
  'explorer.confirm': '确认删除',
  'explorer.loadingTree': '读取中…',
  'explorer.loadingList': '读取列表…',
  'explorer.emptyFolder': '此文件夹为空。',
  'explorer.treeEmpty': '（空）',
  'explorer.uploading': '上传中',
  'explorer.uploaded': '已上传',
  'explorer.items': '项',

  'dashboard.geoTitle': '全球访问地区分布（按国家/地区）',
  'dashboard.geoHint': '根据客户端 IP 估算（geoip-lite）。内网/局域网记为 Local。',
};

const catalogs: Record<Locale, Msg> = { en, zh };

export function useI18n() {
  const t = (key: string) => catalogs[localeRef.value][key] ?? catalogs.en[key] ?? key;
  const isZh = computed(() => localeRef.value === 'zh');
  return { locale: localeRef, t, setLocale, isZh };
}
