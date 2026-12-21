import type { DrawnixDocumentData } from '../format';

export type RemoteUser = {
  id: string;
  username: string;
};

export type RemoteSession = {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
};

export type RemoteDocumentMeta = {
  id: string;
  name: string;
  revision: number;
  contentHash: string;
  size: number;
  lastDevice: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type RemoteDocument = RemoteDocumentMeta & {
  content: DrawnixDocumentData;
};

export type DocumentListResponse = {
  items: RemoteDocumentMeta[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type LoginResponse = {
  accessToken: string;
  expiresIn: number;
  user: RemoteUser;
};

export type AuthSnapshot = {
  user: RemoteUser | null;
  accessToken: string | null;
};
