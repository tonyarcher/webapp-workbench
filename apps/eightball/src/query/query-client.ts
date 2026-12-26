import { QueryClient } from 'query-client';

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: { retry: 1 },
    },
});
