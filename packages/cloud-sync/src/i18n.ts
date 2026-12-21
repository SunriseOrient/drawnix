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
  'files.conflictSuffix': string;
  'files.searchPlaceholder': string;
  'files.noResults': string;
  'login.subtitle': string;
  'editor.loading': string;
  'auth.login': string;
  'auth.loginTitle': string;
  'auth.username': string;
  'auth.password': string;
  'auth.submit': string;
  'auth.submitting': string;
  'auth.invalid': string;
  'auth.rateLimited': string;
  'auth.networkError': string;
  'auth.logout': string;
  'auth.sessions': string;
  'auth.currentDevice': string;
  'auth.revoke': string;
  'auth.noSessions': string;
  'auth.close': string;
  'auth.account': string;
  'sync.unauthenticated': string;
  'sync.synced': string;
  'sync.syncing': string;
  'sync.dirty': string;
  'sync.offline': string;
  'sync.error': string;
  'sync.now': string;
  'conflict.title': string;
  'conflict.description': string;
  'conflict.keepCloud': string;
  'conflict.keepLocal': string;
  'conflict.keepBoth': string;
  'conflict.cloudHint': string;
  'conflict.localHint': string;
  'conflict.copyHint': string;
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
  'files.conflictSuffix': '冲突',
  'files.searchPlaceholder': '搜索文件',
  'files.noResults': '没有找到匹配的文件',
  'login.subtitle': '使用管理员分配的账号登录',
  'editor.loading': '正在加载画布…',
  'auth.login': '登录',
  'auth.loginTitle': '登录账号',
  'auth.username': '用户名',
  'auth.password': '密码',
  'auth.submit': '登录',
  'auth.submitting': '登录中…',
  'auth.invalid': '用户名或密码错误',
  'auth.rateLimited': '尝试次数过多，请稍后再试',
  'auth.networkError': '登录失败，请检查网络连接',
  'auth.logout': '退出登录',
  'auth.sessions': '已登录设备',
  'auth.currentDevice': '当前设备',
  'auth.revoke': '下线',
  'auth.noSessions': '暂无其他登录设备',
  'auth.close': '关闭',
  'auth.account': '账号',
  'sync.unauthenticated': '未登录',
  'sync.synced': '已同步',
  'sync.syncing': '同步中',
  'sync.dirty': '待同步',
  'sync.offline': '离线',
  'sync.error': '同步失败',
  'sync.now': '立即同步',
  'conflict.title': '发现同步冲突',
  'conflict.description': '这份文件在其它设备上也有修改。请选择要保留的版本：',
  'conflict.keepCloud': '保留云端版本',
  'conflict.keepLocal': '保留本地版本',
  'conflict.keepBoth': '两者都保留',
  'conflict.cloudHint': '使用云端最新内容，本地的冲突副本会被移除',
  'conflict.localHint': '用本地内容覆盖云端版本',
  'conflict.copyHint': '云端版本保留在原文件，本地版本另存为副本',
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
  'files.conflictSuffix': 'conflict',
  'files.searchPlaceholder': 'Search files',
  'files.noResults': 'No matching files',
  'login.subtitle': 'Sign in with the account provided by your administrator',
  'editor.loading': 'Loading canvas…',
  'auth.login': 'Sign in',
  'auth.loginTitle': 'Sign in',
  'auth.username': 'Username',
  'auth.password': 'Password',
  'auth.submit': 'Sign in',
  'auth.submitting': 'Signing in…',
  'auth.invalid': 'Invalid username or password',
  'auth.rateLimited': 'Too many attempts, please try again later',
  'auth.networkError': 'Sign in failed, please check your connection',
  'auth.logout': 'Sign out',
  'auth.sessions': 'Signed-in devices',
  'auth.currentDevice': 'This device',
  'auth.revoke': 'Revoke',
  'auth.noSessions': 'No signed-in devices',
  'auth.close': 'Close',
  'auth.account': 'Account',
  'sync.unauthenticated': 'Not signed in',
  'sync.synced': 'Synced',
  'sync.syncing': 'Syncing',
  'sync.dirty': 'Pending',
  'sync.offline': 'Offline',
  'sync.error': 'Sync failed',
  'sync.now': 'Sync now',
  'conflict.title': 'Sync conflict',
  'conflict.description':
    'This file was also changed on another device. Choose which version to keep:',
  'conflict.keepCloud': 'Keep cloud version',
  'conflict.keepLocal': 'Keep local version',
  'conflict.keepBoth': 'Keep both',
  'conflict.cloudHint': 'Use the latest cloud content and remove the local conflict copy',
  'conflict.localHint': 'Overwrite the cloud version with local content',
  'conflict.copyHint': 'Keep the cloud version here and save the local version as a copy',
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
