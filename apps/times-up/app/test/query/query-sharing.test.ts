import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    alertsKey,
    fetchAlerts,
    fetchClusterMembers,
    fetchTopClusters,
    queryClient,
} from '../../src/packages/data/query';

const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;
const CLUSTER_LIMIT = 100;
const SMALL_CLUSTER_LIMIT = 20;

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('shared cluster and alert queries', () => {
    const originalFetch = globalThis.fetch;
    let calls: string[] = [];

    beforeEach(() => {
        queryClient.clear();
        calls = [];
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            calls.push(url);
            if (url.includes('/clusters/') && url.includes('/members')) return json({ members: [] });
            if (url.includes('/clusters?')) return json({ clusters: [] });
            if (url.includes('/alerts')) return json({ alerts: [] });
            return json({});
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        queryClient.clear();
    });

    it('shares one top-clusters request between consumers', async () => {
        await Promise.all([fetchTopClusters(CLUSTER_LIMIT), fetchTopClusters(CLUSTER_LIMIT)]);
        await fetchTopClusters(CLUSTER_LIMIT);
        expect(calls.length).to.equal(1);
    });

    it('keys top clusters by limit', async () => {
        await fetchTopClusters(SMALL_CLUSTER_LIMIT);
        await fetchTopClusters(CLUSTER_LIMIT);
        expect(calls.length).to.equal(2);
    });

    it('shares alerts and refetches after invalidation', async () => {
        await fetchAlerts();
        await fetchAlerts();
        expect(calls.length).to.equal(1);
        await queryClient.invalidateQueries({ queryKey: alertsKey() });
        await fetchAlerts();
        expect(calls.length).to.equal(2);
    });

    it('shares cluster members by cluster id', async () => {
        await fetchClusterMembers('c1');
        await fetchClusterMembers('c1');
        await fetchClusterMembers('c2');
        expect(calls.length).to.equal(2);
    });
});
