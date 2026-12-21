import { PlaitElement, PlaitTheme, Viewport } from '@plait/core';
import { AppValue } from './ports';

export const DRAWNIX_FORMAT_TYPE = 'drawnix';
export const DRAWNIX_FORMAT_VERSION = 1;

export type DrawnixDocumentData = {
  type: typeof DRAWNIX_FORMAT_TYPE;
  version: number;
  source: 'web';
  elements: PlaitElement[];
  viewport: Viewport;
  theme?: PlaitTheme;
};

export const toDrawnixDocument = (value: AppValue): DrawnixDocumentData => {
  const document: DrawnixDocumentData = {
    type: DRAWNIX_FORMAT_TYPE,
    version: DRAWNIX_FORMAT_VERSION,
    source: 'web',
    elements: value.children,
    viewport: value.viewport ?? { zoom: 1 },
  };
  if (value.theme !== undefined) {
    document.theme = value.theme;
  }
  return document;
};

export const fromDrawnixDocument = (data: DrawnixDocumentData): AppValue => {
  return {
    children: data.elements,
    viewport: data.viewport,
    ...(data.theme !== undefined ? { theme: data.theme } : {}),
  };
};

export const isValidDrawnixDocument = (data: unknown): data is DrawnixDocumentData => {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const candidate = data as Partial<DrawnixDocumentData>;
  return (
    candidate.type === DRAWNIX_FORMAT_TYPE &&
    Array.isArray(candidate.elements) &&
    typeof candidate.viewport === 'object' &&
    candidate.viewport !== null
  );
};

export const parseDrawnixDocument = (value: unknown): AppValue => {
  const data = typeof value === 'string' ? JSON.parse(value) : value;
  if (!isValidDrawnixDocument(data)) {
    throw new Error('Error: invalid file');
  }
  return fromDrawnixDocument(data);
};

export const serializeAsDrawnixJSON = (value: AppValue): string => {
  return JSON.stringify(toDrawnixDocument(value), null, 2);
};

export const sha256Hex = async (input: string): Promise<string> => {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

export const hashBoardValue = (value: AppValue): Promise<string> => {
  return sha256Hex(JSON.stringify(toDrawnixDocument(value)));
};
