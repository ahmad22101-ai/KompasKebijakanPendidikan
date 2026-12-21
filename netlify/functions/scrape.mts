import { load } from 'cheerio';
import { json, readAuthenticatedJson, readLimited, RequestError, respondError } from '../lib/http.mts';

export const config = {
  path: '/api/scrape',
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

const officialHosts = new Set([
  'peraturan.bpk.go.id', 'jdih.kemendikdasmen.go.id', 'peraturan.go.id', 'www.peraturan.go.id', 'jdih.kemenag.go.id',
]);

function officialUrl(input: unknown, base?: URL) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  try {
    const url = new URL(input, base);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !officialHosts.has(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function compact(text: string) {
  return text.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

export default async function scrape(request: Request) {
  try {
    const data = await readAuthenticatedJson(request, 4096);
    const initial = officialUrl(data.url);
    if (!initial) throw new RequestError(400, 'Gunakan URL HTTPS dari salah satu JDIH resmi yang tercantum di Studio.');

    let url = initial;
    const signal = AbortSignal.timeout(16_000);
    for (let attempt = 0; attempt < 4; attempt++) {
      const upstream = await fetch(url, {
        redirect: 'manual',
        signal,
        headers: { accept: 'text/html, application/pdf, text/plain' },
      });
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        await upstream.body?.cancel();
        const next = officialUrl(upstream.headers.get('location'), url);
        if (!next) throw new RequestError(422, 'Situs mengalihkan ke alamat yang tidak didukung. Unggah PDF atau tempel teks secara manual.');
        url = next;
        continue;
      }
      if (!upstream.ok) {
        await upstream.body?.cancel();
        throw new RequestError(502, `Situs sumber menolak permintaan (HTTP ${upstream.status}). Unggah PDF atau tempel teks secara manual.`);
      }

      const kind = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      const pdf = kind === 'application/pdf' || kind === 'application/octet-stream';
      if (!pdf && !['text/html', 'application/xhtml+xml', 'text/plain'].includes(kind || '')) {
        await upstream.body?.cancel();
        throw new RequestError(415, 'Format sumber tidak didukung. Gunakan halaman web atau dokumen PDF.');
      }
      const content = await readLimited(upstream, pdf ? 4 * 1024 * 1024 : 1_500_000);
      if (pdf) {
        if (!content.subarray(0, 1024).includes('%PDF-')) throw new RequestError(422, 'Situs sumber tidak mengembalikan PDF yang valid.');
        return json({ kind: 'pdf', url: url.href, title: url.pathname.split('/').pop() || 'Dokumen PDF', base64: content.toString('base64'), links: [] });
      }
      if (kind === 'text/plain') return json({ kind: 'text', url: url.href, title: url.hostname, text: compact(content.toString('utf8')).slice(0, 45_000), links: [] });

      const page = load(content.toString('utf8'));
      page('script, style, noscript, svg, iframe, template').remove();
      const title = compact(page('title').first().text() || page('h1').first().text()).slice(0, 200) || url.hostname;
      const links = new Map<string, { url: string; label: string }>();
      page('a[href]').each((_, element) => {
        const link = page(element);
        const target = officialUrl(link.attr('href'), url);
        const label = compact(link.text());
        if (target && (/(?:\.pdf$|\/download\/)/i.test(target.pathname) || /unduh|download/i.test(label)) && target.href !== url.href) {
          links.set(target.href, { url: target.href, label: label.slice(0, 160) || 'Unduh dokumen' });
        }
        return links.size < 12;
      });
      page('nav, header, footer, aside, form').remove();
      page('p, li, h1, h2, h3, tr, br').after('\n');
      const primary = page('main').first().text() || page('article').first().text();
      const text = compact(primary.trim() ? primary : page('body').text()).slice(0, 45_000);
      if (!text && !links.size) throw new RequestError(422, 'Tidak ditemukan teks atau tautan PDF yang bisa dibaca.');
      return json({ kind: 'html', url: url.href, title, text, links: [...links.values()] });
    }
    throw new RequestError(422, 'Terlalu banyak pengalihan dari situs sumber.');
  } catch (error) {
    return respondError(error, 'Situs sumber tidak dapat dihubungi. Unggah PDF atau tempel teks secara manual.');
  }
}
