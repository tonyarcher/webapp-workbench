import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    defaultReadingDepthSettings,
    loadReadingDepthSettings,
    parseReadingDepthSettings,
    readingDepthFor,
    saveReadingDepthSettings,
    withReadingDepth,
} from '../../src/services/content/reading-depth';

describe('reading depth settings', () => {
    it('defaults to standard with no folder overrides', () => {
        expect(parseReadingDepthSettings(null)).to.deep.equal(defaultReadingDepthSettings());
        expect(parseReadingDepthSettings('junk')).to.deep.equal(defaultReadingDepthSettings());
        expect(parseReadingDepthSettings({ default: 'deep', folders: { f1: 'skim' } })).to.deep.equal({
            default: 'deep',
            folders: { f1: 'skim' },
        });
    });

    it('drops invalid depths and non-object folder maps', () => {
        const parsed = parseReadingDepthSettings({ default: 'tiny', folders: { f1: 'skim', f2: 'huge' } });
        expect(parsed).to.deep.equal({ default: 'standard', folders: { f1: 'skim' } });
        expect(parseReadingDepthSettings({ default: 'deep', folders: 'nope' })).to.deep.equal({
            default: 'deep',
            folders: {},
        });
    });

    it('folder override wins over the global default', () => {
        const base = { default: 'skim' as const, folders: { f1: 'deep' as const } };
        expect(readingDepthFor(base, 'f1')).to.equal('deep');
        expect(readingDepthFor(base, 'other')).to.equal('skim');
        expect(readingDepthFor(base, null)).to.equal('skim');
    });

    it('withReadingDepth remembers per folder or as global default', () => {
        const start = defaultReadingDepthSettings();
        const perFolder = withReadingDepth(start, 'f1', 'deep');
        expect(perFolder.folders).to.deep.equal({ f1: 'deep' });
        expect(perFolder.default).to.equal('standard');
        const global = withReadingDepth(perFolder, null, 'skim');
        expect(global.default).to.equal('skim');
        expect(global.folders).to.deep.equal({ f1: 'deep' });
        expect(start.folders).to.deep.equal({});
    });

    it('save and load round-trips through storage', () => {
        saveReadingDepthSettings({ default: 'skim', folders: { f9: 'deep' } });
        expect(loadReadingDepthSettings()).to.deep.equal({ default: 'skim', folders: { f9: 'deep' } });
        saveReadingDepthSettings(defaultReadingDepthSettings());
    });
});
