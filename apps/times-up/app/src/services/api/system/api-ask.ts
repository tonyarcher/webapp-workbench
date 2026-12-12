import type { AskRequestBody, AskResult } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** Ask-your-feeds: one request returns ranked, cited rows. */
export class AskApi extends ApiDomain {
    async ask(request: AskRequestBody): Promise<AskResult[]> {
        const data = await this.query<{ results: AskResult[] }>('/ask', request);
        return data.results;
    }
}

export const askApi = new AskApi();
