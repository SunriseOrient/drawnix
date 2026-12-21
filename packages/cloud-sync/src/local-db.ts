import localforage from 'localforage';
import { KeyValueStorage } from './store';

export const createCloudStorage = (): KeyValueStorage => {
  const instance = localforage.createInstance({
    name: 'Drawnix',
    storeName: 'drawnix_cloud',
    description: 'Drawnix cloud sync local documents',
  });
  return {
    getItem: <T>(key: string) => instance.getItem<T>(key),
    setItem: <T>(key: string, value: T) => instance.setItem<T>(key, value),
    removeItem: (key: string) => instance.removeItem(key),
  };
};

export const createLegacyStorage = (): KeyValueStorage => {
  localforage.config({
    name: 'Drawnix',
    storeName: 'drawnix_store',
    driver: [localforage.INDEXEDDB, localforage.LOCALSTORAGE],
  });
  return {
    getItem: <T>(key: string) => localforage.getItem<T>(key),
    setItem: <T>(key: string, value: T) => localforage.setItem<T>(key, value),
    removeItem: (key: string) => localforage.removeItem(key),
  };
};
