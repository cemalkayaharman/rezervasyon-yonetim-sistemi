import { checkCredentials, createSessionCookie, hasAppHeader, readJson, send } from './_lib/server.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Yöntem desteklenmiyor' });
  if (!hasAppHeader(req)) return send(res, 403, { error: 'Geçersiz istek' });

  try {
    const { username: submittedUsername, password } = await readJson(req);
    const username = submittedUsername === undefined || (typeof submittedUsername === 'string' && !submittedUsername.trim())
      ? process.env.APP_USERNAME || 'admin'
      : submittedUsername;
    if (!checkCredentials(username, password)) {
      await new Promise(resolve => setTimeout(resolve, 800));
      return send(res, 401, { error: 'Kullanıcı adı veya şifre hatalı' });
    }
    return send(res, 200, { ok: true }, { 'Set-Cookie': createSessionCookie() });
  } catch (error) {
    console.error('Login hatası:', error);
    return send(res, 500, { error: 'Sunucu hatası' });
  }
}
