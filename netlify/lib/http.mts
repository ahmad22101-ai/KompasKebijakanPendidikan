import { getUser } from '@netlify/identity';

export class RequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(body: object, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
}

export async function readAuthenticatedJson(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (request.method !== 'POST') throw new RequestError(405, 'Gunakan metode POST.');
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) throw new RequestError(403, 'Asal permintaan tidak diizinkan.');
  if (!await getUser()) throw new RequestError(401, 'Silakan masuk terlebih dahulu.');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Permintaan harus berformat JSON.');
  }

  let data: unknown;
  try {
    data = JSON.parse(await new Response(await readLimited(request, maxBytes)).text());
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Permintaan JSON tidak valid.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new RequestError(400, 'Permintaan JSON tidak valid.');
  return data as Record<string, unknown>;
}

export async function readLimited(message: Request | Response, limit: number) {
  if (Number(message.headers.get('content-length')) > limit) {
    await message.body?.cancel();
    throw new RequestError(413, 'Ukuran dokumen atau permintaan melebihi batas.');
  }
  const reader = message.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RequestError(413, 'Ukuran dokumen atau permintaan melebihi batas.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function respondError(error: unknown, fallback: string) {
  if (error instanceof RequestError) {
    return json({ error: error.message }, error.status, error.status === 405 ? { allow: 'POST' } : {});
  }
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) {
    return json({ error: 'Layanan tidak merespons tepat waktu. Coba lagi nanti.' }, 504);
  }
  return json({ error: fallback }, 502);
}
