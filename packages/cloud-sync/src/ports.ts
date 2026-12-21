import type React from 'react';
import { PlaitElement, PlaitTheme, Viewport } from '@plait/core';
import type { DrawnixToolState, Language } from '@drawnix/drawnix';

export type AppValue = {
  children: PlaitElement[];
  viewport?: Viewport;
  theme?: PlaitTheme;
};

export type BoardPreference = {
  language: Language;
  copyTransparent: boolean;
  exportTransparent: boolean;
};

export type LoadedAppState = {
  content: AppValue | null;
  toolState: Partial<DrawnixToolState> | null;
  preference: BoardPreference | null;
};

/**
 * Persistence port consumed by the upstream `App` component.
 * Defaults to the original localforage implementation when not provided.
 */
export interface AppPersistence {
  load(): Promise<LoadedAppState>;
  saveContent(value: AppValue): void;
  saveToolState(toolState: Partial<DrawnixToolState>): void;
  savePreference(preference: BoardPreference): void;
}

export type AppComponent = React.ComponentType<{
  persistence?: AppPersistence;
}>;
