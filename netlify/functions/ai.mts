import { GoogleGenAI } from '@google/genai';
import { json, readAuthenticatedJson, RequestError, respondError } from '../lib/http.mts';

export const config = {
  path: '/api/ai',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

function safeSource(uri: unknown) {
  if (typeof uri !== 'string') return null;
  try {
    const url = new URL(uri);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export default async function ai(request: Request) {
  try {
    const { prompt, systemInstruction = '', expectJson = false, useSearch = false } = await readAuthenticatedJson(request, 220_000);
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 50_000 ||
        typeof systemInstruction !== 'string' || systemInstruction.length > 4_000 ||
        typeof expectJson !== 'boolean' || typeof useSearch !== 'boolean' || (expectJson && useSearch)) {
      throw new RequestError(400, 'Permintaan AI tidak valid atau teks terlalu panjang.');
    }

    const client = new GoogleGenAI({});
    const result = await client.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        systemInstruction: systemInstruction || undefined,
        maxOutputTokens: 8192,
        abortSignal: AbortSignal.timeout(22_000),
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
        ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
      },
    });

    const text = result.text?.trim();
    if (!text || result.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
      throw new RequestError(502, 'Gemini tidak mengembalikan jawaban lengkap. Coba gunakan teks yang lebih pendek.');
    }
    if (expectJson) {
      try { JSON.parse(text); } catch {
        throw new RequestError(502, 'Gemini tidak mengembalikan data terstruktur yang valid. Coba lagi.');
      }
    }

    const grounding = result.candidates?.[0]?.groundingMetadata;
    const sources = new Map<string, { uri: string; title: string }>();
    for (const chunk of grounding?.groundingChunks ?? []) {
      const uri = safeSource(chunk.web?.uri);
      if (uri && !sources.has(uri) && sources.size < 12) {
        sources.set(uri, { uri, title: chunk.web?.title?.slice(0, 180) || new URL(uri).hostname });
      }
    }
    if (useSearch && !sources.size) {
      throw new RequestError(502, 'Riset belum menemukan sumber web yang dapat ditampilkan. Coba topik yang lebih spesifik.');
    }
    return json({ text, sources: [...sources.values()], searchSuggestions: grounding?.searchEntryPoint?.renderedContent || '' });
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error && error.status === 429) {
      return json({ error: 'Batas penggunaan Gemini tercapai. Coba lagi nanti.' }, 429);
    }
    return respondError(error, 'Gemini belum dapat dihubungi. Coba lagi nanti.');
  }
}
