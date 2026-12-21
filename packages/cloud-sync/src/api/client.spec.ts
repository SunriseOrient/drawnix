import { CloudApi } from './client';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('CloudApi', () => {
  it('login stores token and sends it on subsequent requests', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const api = new CloudApi({
      baseUrl: 'http://api.test',
      deviceName: () => 'test-device',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (url.endsWith('/api/auth/login')) {
          return jsonResponse(200, {
            accessToken: 'token-1',
            expiresIn: 900,
            user: { id: 'u1', username: 'alice' },
          });
        }
        return jsonResponse(200, { id: 'u1', username: 'alice' });
      },
    });

    const user = await api.login('alice', 'secret');
    expect(user.username).toBe('alice');
    expect(api.getAuthSnapshot().accessToken).toBe('token-1');

    await api.me();
    const meCall = calls[1];
    const headers = new Headers(meCall.init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer token-1');
    expect(headers.get('x-device-name')).toBe('test-device');
  });

  it('refreshes once when a request returns 401', async () => {
    let refreshCount = 0;
    let documentCalls = 0;
    const api = new CloudApi({
      baseUrl: '',
      fetchImpl: async (url) => {
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return jsonResponse(200, {
            accessToken: 'token-2',
            expiresIn: 900,
            user: { id: 'u1', username: 'alice' },
          });
        }
        if (url.endsWith('/api/documents')) {
          documentCalls += 1;
          if (documentCalls === 1) {
            return jsonResponse(401, { code: 'AUTH_UNAUTHORIZED', message: 'expired' });
          }
          return jsonResponse(200, { items: [], nextCursor: null, hasMore: false });
        }
        return jsonResponse(404, { code: 'NOT_FOUND', message: 'not found' });
      },
    });

    const result = await api.listDocuments();
    expect(result.items).toEqual([]);
    expect(refreshCount).toBe(1);
    expect(documentCalls).toBe(2);
    expect(api.getAuthSnapshot().accessToken).toBe('token-2');
  });

  it('surfaces API error codes', async () => {
    const api = new CloudApi({
      baseUrl: '',
      fetchImpl: async () =>
        jsonResponse(409, {
          code: 'DOC_CONFLICT',
          message: 'conflict',
          currentRevision: 3,
        }),
    });
    await expect(
      api.updateDocument('doc-1', {
        content: {
          type: 'drawnix',
          version: 1,
          source: 'web',
          elements: [],
          viewport: { zoom: 1 },
        },
        base_revision: 1,
      })
    ).rejects.toMatchObject({ status: 409, code: 'DOC_CONFLICT' });
  });
});
