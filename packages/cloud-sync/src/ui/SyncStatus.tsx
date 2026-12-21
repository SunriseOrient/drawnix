import type { CloudTranslator } from '../i18n';
import type { SyncStatus as SyncStatusValue } from '../sync/engine';
import { CloudIcon, SyncIcon } from './icons';

export type SyncStatusProps = {
  status: SyncStatusValue;
  t: CloudTranslator;
  onSyncNow: () => void;
};

export const SyncStatus = ({ status, t, onSyncNow }: SyncStatusProps) => {
  if (status === 'unauthenticated') {
    return null;
  }
  const label = t(`sync.${status}`);
  const active = status === 'syncing';
  return (
    <button
      type="button"
      className={`cloud-toolbar__button cloud-sync-status cloud-sync-status--${status}`}
      onClick={() => {
        if (!active) {
          onSyncNow();
        }
      }}
      title={`${label} · ${t('sync.now')}`}
      aria-label={`${label} · ${t('sync.now')}`}
      data-testid="cloud-sync-status"
      data-status={status}
    >
      {status === 'synced' ? <CloudIcon /> : <SyncIcon />}
      <span>{label}</span>
    </button>
  );
};
