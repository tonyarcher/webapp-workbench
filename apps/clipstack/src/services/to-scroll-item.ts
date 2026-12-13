import type { ScrollItem } from 'vertical-scroll-component';
import type { ClipLink } from '../types';

export function toScrollItem(link: ClipLink, index: number, total: number): ScrollItem {
    const page = link.pageUrl ?? link.url;
    // The top line shows the posted date; the sidebar list keeps the export date on the link.
    const topDate = link.postedDate ?? link.date;
    const item: ScrollItem = {
        id: link.id,
        title: link.title ?? (link.author ? `@${link.author}` : ''),
        mediaType: 'Video',
        videoUrl: page,
        url: page,
        originalUrl: link.url,
        metaLine: topDate ? `${index + 1} of ${total} · ${topDate}` : `${index + 1} of ${total}`,
    };
    if (topDate !== undefined) item.date = topDate;
    if (link.author !== undefined) item.author = link.author;
    if (link.authorName !== undefined) item.authorName = link.authorName;
    if (link.thumbnailUrl !== undefined) item.thumbnailUrl = link.thumbnailUrl;
    return item;
}
