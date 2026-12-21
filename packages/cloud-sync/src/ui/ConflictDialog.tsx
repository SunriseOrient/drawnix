import type { CloudTranslator } from '../i18n';
import type { SyncConflict, SyncConflictChoice } from '../sync/engine';

export type ConflictDialogProps = {
  conflict: SyncConflict | null;
  t: CloudTranslator;
  onResolve: (choice: SyncConflictChoice) => Promise<void>;
};

export const ConflictDialog = ({ conflict, t, onResolve }: ConflictDialogProps) => {
  if (!conflict) {
    return null;
  }
  return (
    <div className="cloud-dialog-overlay">
      <div
        className="cloud-dialog cloud-conflict"
        role="dialog"
        aria-modal="true"
        aria-label={t('conflict.title')}
        data-testid="cloud-conflict-dialog"
      >
        <div className="cloud-dialog__header">
          <h2 className="cloud-dialog__title">{t('conflict.title')}</h2>
        </div>
        <p className="cloud-conflict__description">{t('conflict.description')}</p>
        <div className="cloud-conflict__file" title={conflict.documentName}>
          {conflict.documentName}
        </div>
        <div className="cloud-conflict__options">
          <button
            type="button"
            className="cloud-conflict__option"
            onClick={() => void onResolve('both')}
            data-testid="cloud-conflict-both"
          >
            <span className="cloud-conflict__option-title">{t('conflict.keepBoth')}</span>
            <span className="cloud-conflict__option-hint">{t('conflict.copyHint')}</span>
          </button>
          <button
            type="button"
            className="cloud-conflict__option"
            onClick={() => void onResolve('cloud')}
            data-testid="cloud-conflict-cloud"
          >
            <span className="cloud-conflict__option-title">{t('conflict.keepCloud')}</span>
            <span className="cloud-conflict__option-hint">{t('conflict.cloudHint')}</span>
          </button>
          <button
            type="button"
            className="cloud-conflict__option cloud-conflict__option--danger"
            onClick={() => void onResolve('local')}
            data-testid="cloud-conflict-local"
          >
            <span className="cloud-conflict__option-title">{t('conflict.keepLocal')}</span>
            <span className="cloud-conflict__option-hint">{t('conflict.localHint')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
