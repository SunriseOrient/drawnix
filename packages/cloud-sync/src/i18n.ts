import type { Language } from '@drawnix/drawnix';

type CloudTranslations = {
  'files.title': string;
  'files.new': string;
  'files.trash': string;
  'files.back': string;
  'files.empty': string;
  'files.trashEmpty': string;
  'files.rename': string;
  'files.duplicate': string;
  'files.delete': string;
  'files.restore': string;
  'files.deleteForever': string;
  'files.confirmDelete': string;
  'files.cancel': string;
  'files.close': string;
  'files.updatedAt': string;
  'files.untitled': string;
  'files.copySuffix': string;
  'files.dirty': string;
  'files.saved': string;
  'files.open': string;
};

const zh: CloudTranslations = {
  'files.title': '我的文件',
  'files.new': '新建白板',
  'files.trash': '回收站',
  'files.back': '返回文件列表',
  'files.empty': '还没有文件，新建一个开始创作吧',
  'files.trashEmpty': '回收站是空的',
  'files.rename': '重命名',
  'files.duplicate': '创建副本',
  'files.delete': '删除',
  'files.restore': '恢复',
  'files.deleteForever': '彻底删除',
  'files.confirmDelete': '确认删除？',
  'files.cancel': '取消',
  'files.close': '关闭',
  'files.updatedAt': '更新于',
  'files.untitled': '未命名白板',
  'files.copySuffix': '副本',
  'files.dirty': '待同步',
  'files.saved': '已保存',
  'files.open': '打开',
};

const en: CloudTranslations = {
  'files.title': 'My files',
  'files.new': 'New board',
  'files.trash': 'Trash',
  'files.back': 'Back to files',
  'files.empty': 'No files yet. Create one to get started.',
  'files.trashEmpty': 'Trash is empty',
  'files.rename': 'Rename',
  'files.duplicate': 'Duplicate',
  'files.delete': 'Delete',
  'files.restore': 'Restore',
  'files.deleteForever': 'Delete forever',
  'files.confirmDelete': 'Delete this file?',
  'files.cancel': 'Cancel',
  'files.close': 'Close',
  'files.updatedAt': 'Updated',
  'files.untitled': 'Untitled board',
  'files.copySuffix': 'copy',
  'files.dirty': 'Pending sync',
  'files.saved': 'Saved',
  'files.open': 'Open',
};

export type CloudLanguage = 'zh' | 'en';

export const normalizeCloudLanguage = (language?: Language | string | null): CloudLanguage => {
  if (typeof language === 'string' && language.startsWith('en')) {
    return 'en';
  }
  return 'zh';
};

export const detectCloudLanguage = (): CloudLanguage => {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return normalizeCloudLanguage(navigator.language);
  }
  return 'zh';
};

export const createCloudTranslator = (language: CloudLanguage) => {
  const translations = language === 'zh' ? zh : en;
  return (key: keyof CloudTranslations): string => translations[key];
};

export type CloudTranslator = ReturnType<typeof createCloudTranslator>;
