// Command registry: brief triggers and board filing ride the act verb.
import { buildCommands, type CommandContext } from '../../src/services/reading/commands';
import { assert } from '../smoke-assert';

const calls: string[] = [];
const ctx: CommandContext = {
    navigate: () => calls.push('navigate'),
    star: () => calls.push('star'),
    markShownRead: () => calls.push('markShownRead'),
    refresh: () => calls.push('refresh'),
    setListView: () => calls.push('setListView'),
    setSort: () => calls.push('setSort'),
    toggleUnread: () => calls.push('toggleUnread'),
    toggleSelect: () => calls.push('toggleSelect'),
    openSettings: () => calls.push('openSettings'),
    openShortcuts: () => calls.push('openShortcuts'),
    ask: (question) => calls.push(`ask:${question}`),
    refreshBrief: () => calls.push('refreshBrief'),
    currentArticleId: 'article-1',
    fileToBoard: (boardId, articleId) => calls.push(`file:${boardId}:${articleId}`),
};
const lib = {
    folders: [],
    feeds: [],
    savedSearches: [],
    boards: [{ id: 'b1', title: 'Hardware' }],
};

const commands = buildCommands(lib, ctx);
const briefRefresh = commands.find((c) => c.id === 'brief-refresh');
assert(briefRefresh !== undefined, 'registry has a brief refresh command');
briefRefresh?.run();
assert(calls.includes('refreshBrief'), 'brief refresh command runs the context action');

const boardCommands = commands.filter((c) => c.id.startsWith('board:'));
assert(boardCommands.length === 1, 'one board filing command per board');
boardCommands[0]?.run();
assert(calls.includes('file:b1:article-1'), 'board filing command files the current article');

const noArticle = buildCommands(lib, { ...ctx, currentArticleId: null });
assert(!noArticle.some((c) => c.id.startsWith('board:')), 'no board filing without a current article');

console.log('smoke-commands: ok');
