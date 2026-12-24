import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import { toggleArticleReaderMode } from '../reading/article-view-reader-mode';
import { saveArticleNoteNow, useServerNote } from './article-view-notes';
import type { EvidenceItem } from '../../../services/api/articles/api-provenance';
import type { Board } from '../../../packages/core/types';
import { snoozeArticle, snoozeUntil, type SnoozeWindow } from '../../../services/reading/snooze';
import type { MenuAnchor } from '../../menu-popover';
import {
    emitClose as emitCloseAction,
    toggleEvidencePicker as toggleEvidencePickerAction,
    toggleProvenanceAction,
    pinEvidenceToBoard as pinEvidenceToBoardAction,
    copyProvenance as copyProvenanceAction,
} from '../chrome/article-view-actions';
import { onArticleChanged as onArticleChangedAction } from './article-view-change';
import { ArticleViewBase } from '../article-view-base';

export abstract class ArticleViewContentStage extends ArticleViewBase {
    protected onArticleChanged(): void {
        onArticleChangedAction(this as never);
    }

    protected openClusterMember(id: string): void {
        this.dispatchEvent(new CustomEvent('open-cluster-member', { detail: { id }, bubbles: true, composed: true }));
    }

    onSnooze = (when: SnoozeWindow): void => {
        const article = this.article;
        if (!article) return;
        snoozeArticle(article, snoozeUntil(when));
        window.dispatchEvent(new CustomEvent('snooze-changed'));
        this.emitClose();
    };

    onReaderModeForFeed = (): void => {
        toggleArticleReaderMode(this.article);
        this.paint();
    };

    onShareSettingsChanged = () => {
        this.paint();
    };

    onArticleNoteInput = (value: string): void => {
        this.articleNoteBody = value;
    };

    onSaveArticleNote = (): void => {
        void saveArticleNoteNow(this as never, this.articleNoteUpdatedAt);
    };

    onUseServerNote = (): void => {
        useServerNote(this as never);
    };

    onKeepMineNote = (): void => {
        void saveArticleNoteNow(this as never, this.articleNoteConflictUpdatedAt);
    };

    onManageFolders(anchor: MenuAnchor): void {
        const a = this.article;
        const id = a?.feedId;
        if (!a || !id || isSnapshotArticle(a) || !this.feedFoldersMenu) return;
        this.feedFoldersMenu.feedId = id;
        this.feedFoldersMenu.anchor = anchor;
        this.feedFoldersMenu.open = true;
    }

    onToggleProvenance = (): void => toggleProvenanceAction(this as never);

    onToggleEvidencePicker = (item: EvidenceItem): void => toggleEvidencePickerAction(this as never, item);

    onPinEvidence = (board: Board, item: EvidenceItem): void =>
        void pinEvidenceToBoardAction(this as never, board, item);

    onCopyProvenance = (): void => copyProvenanceAction(this as never);

    emitClose = (): void => emitCloseAction(this as never);
}
