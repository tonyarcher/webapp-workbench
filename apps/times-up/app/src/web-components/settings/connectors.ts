import {
    followActivityPub,
    followAtprotocol,
    followReddit,
    followYoutube,
    resolveActivityPub,
    resolveAtprotocol,
    resolveReddit,
    resolveYoutube,
} from './activitypub';
import {
    approveNewsletterSender,
    blockNewsletterSender,
    disableNewsletter,
    loadNewsletter,
    regenerateNewsletter,
} from './forms/newsletter';
import { DiscoveryPanel } from './discovery';

/** Connector delegates (ActivityPub, Bluesky, YouTube, Reddit, newsletters), layered on discovery. */
export abstract class ConnectorsPanel extends DiscoveryPanel {
    resolveActivityPub = (): void => void resolveActivityPub(this);
    followActivityPub = (): void => void followActivityPub(this);
    resolveAtprotocol = (): void => void resolveAtprotocol(this);
    followAtprotocol = (): void => void followAtprotocol(this);
    resolveYoutube = (): void => void resolveYoutube(this);
    followYoutube = (): void => void followYoutube(this);
    resolveReddit = (): void => void resolveReddit(this);
    followReddit = (): void => void followReddit(this);
    loadNewsletter = (): void => void loadNewsletter(this);
    regenerateNewsletter = (): void => void regenerateNewsletter(this);
    disableNewsletter = (): void => void disableNewsletter(this);
    approveNewsletterSender = (id: string): void => void approveNewsletterSender(this, id);
    blockNewsletterSender = (id: string): void => void blockNewsletterSender(this, id);
}
