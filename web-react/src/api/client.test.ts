import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, coverUrl, getRadioTop, getTracks, login, streamUrl } from './client';

function mockFetchOnce(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('api()', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('GET /api/tracks con credentials same-origin', async () => {
    const fetchMock = mockFetchOnce(200, [{ id: 1, title: 'X' }]);
    const tracks = await getTracks();
    expect(tracks).toEqual([{ id: 1, title: 'X' }]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tracks',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
  });

  it('login manda JSON y la sesión viaja por cookie (no en el body)', async () => {
    const fetchMock = mockFetchOnce(200, { username: 'osvaldo', role: 'user' });
    await login('osvaldo', 'secreto');
    const [, opts] = fetchMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(opts.body).toBe(JSON.stringify({ username: 'osvaldo', password: 'secreto' }));
    expect(opts.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('un 401 se convierte en ApiError con el mensaje del servidor', async () => {
    mockFetchOnce(401, { error: 'credenciales inválidas' });
    await expect(login('x', 'y')).rejects.toMatchObject({ status: 401 } as Partial<ApiError>);
    await expect(login('x', 'y')).rejects.toThrow('credenciales inválidas');
  });

  it('el token de invitado viaja en X-Guest-Token', async () => {
    localStorage.setItem(
      'musics.guest',
      JSON.stringify({ guestToken: 'tok123', roomCode: 'ABC123', nickname: 'Ana', guestId: 'g1' }),
    );
    const fetchMock = mockFetchOnce(200, { stations: [] });
    await getRadioTop(12);
    const [, opts] = fetchMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(opts.headers).toMatchObject({ 'X-Guest-Token': 'tok123' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/radio/top?limit=12');
  });

  it('coverUrl agrega ?guestToken= para invitados (las <img> no mandan headers)', () => {
    expect(coverUrl(7)).toBe('/api/cover/7');
    expect(
      coverUrl(7, { guestToken: 'tok123', roomCode: 'ABC123', nickname: 'Ana', guestId: 'g1' }),
    ).toBe('/api/cover/7?guestToken=tok123');
  });

  it('streamUrl usa el id tal cual', () => {
    expect(streamUrl(42)).toBe('/api/stream/42');
  });
});
