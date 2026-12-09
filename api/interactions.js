// Địa chỉ Discord gửi tương tác tới: https://<tên-dự-án>.vercel.app/api/interactions
import { env, verifySignature, EPHEMERAL } from '../lib/discord.js';
import { handleInteraction } from '../lib/bot.js';
import { json, later, publicUrl } from '../lib/http.js';

export async function POST(request) {
  const raw = await request.text();
  const ok = verifySignature(
    raw,
    request.headers.get('x-signature-ed25519'),
    request.headers.get('x-signature-timestamp'),
    env().publicKey,
  );
  if (!ok) return new Response('invalid request signature', { status: 401 });

  const interaction = JSON.parse(raw);
  if (interaction.type === 1) return json({ type: 1 }); // PING khi lưu Interactions Endpoint URL

  try {
    return json(await handleInteraction(interaction, { publicUrl: publicUrl(request), later }));
  } catch (err) {
    console.error('[interaction]', err);
    return json({ type: 4, data: { content: `⚠️ Có lỗi xảy ra, thử lại sau nhé.\n\`${String(err.message).slice(0, 150)}\``, flags: EPHEMERAL } });
  }
}

export function GET() {
  return new Response('Endpoint này dành cho Discord. Dán link này vào Interactions Endpoint URL trong Discord Developer Portal.', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
