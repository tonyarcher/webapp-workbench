import type { ReaderFont, ReaderLine, ReaderSize, ReaderWidth } from '../../../services/reading/reader-mode';
import { el, hint, selectField, type SelectOption } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

const FONT_OPTIONS: SelectOption[] = [
    { value: 'sans', label: 'Sans' },
    { value: 'serif', label: 'Serif' },
    { value: 'dyslexia', label: 'Dyslexia-friendly' },
];

const SIZE_OPTIONS: SelectOption[] = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
];

const LINE_OPTIONS: SelectOption[] = [
    { value: 'compact', label: 'Compact' },
    { value: 'normal', label: 'Normal' },
    { value: 'relaxed', label: 'Relaxed' },
];

const WIDTH_OPTIONS: SelectOption[] = [
    { value: 'narrow', label: 'Narrow' },
    { value: 'medium', label: 'Medium' },
    { value: 'wide', label: 'Wide' },
];

function readerModeFields(host: PanelHost): HTMLElement {
    const mode = host.readerMode;
    const grid = el('div', 'view-defaults');
    grid.append(
        selectField('Font', FONT_OPTIONS, mode.font, (value) =>
            host.setReaderMode({ ...host.readerMode, font: value as ReaderFont }),
        ),
        selectField('Size', SIZE_OPTIONS, mode.size, (value) =>
            host.setReaderMode({ ...host.readerMode, size: value as ReaderSize }),
        ),
        selectField('Line spacing', LINE_OPTIONS, mode.line, (value) =>
            host.setReaderMode({ ...host.readerMode, line: value as ReaderLine }),
        ),
        selectField('Width', WIDTH_OPTIONS, mode.width, (value) =>
            host.setReaderMode({ ...host.readerMode, width: value as ReaderWidth }),
        ),
    );
    return grid;
}

/** Reader section: article typography defaults. */
export class ReaderSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Reader';

    protected buildBody(host: PanelHost): Node[] {
        return [
            readerModeFields(host),
            hint('Text size, font and width for the article reader. List layout lives in the list toolbar.'),
        ];
    }
}
