import { createClient } from '@supabase/supabase-js';
import domain from '../../server/domain.mjs';
import { createDatabase } from '../../server/database.mjs';

const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'BUNYAN_ADMIN_EMAIL'];
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const failure = (error, status) => Response.json({ error }, { status, headers: noStore });

export function createApiHandler({ env = process.env, clientFactory = createClient } = {}) {
  return async function handler(request) {
    const url = new URL(request.url);
    const endpoint = url.pathname.startsWith('/.netlify/functions/api/')
      ? url.pathname.slice('/.netlify/functions/api/'.length)
      : url.pathname.slice('/api/'.length);
    if (!['config', 'state', 'action'].includes(endpoint)) return failure('الصفحة غير موجودة.', 404);
    const missing = required.filter(key => !env[key]?.trim());
    if (missing.length) return failure('أكمل إعداد Netlify وSupabase حسب دليل الإعداد. المتغيرات المطلوبة: ' + missing.join(', '), 503);
    if (endpoint === 'config') {
      if (request.method !== 'GET') return failure('طريقة الطلب غير مسموحة.', 405);
      return Response.json({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY }, { headers: noStore });
    }
    if (!((endpoint === 'state' && request.method === 'GET') || (endpoint === 'action' && request.method === 'POST'))) {
      return failure('طريقة الطلب غير مسموحة.', 405);
    }
    if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) {
      return failure('أرسل الطلب من داخل لوحة بُنيان.', 403);
    }
    const authorization = request.headers.get('Authorization') || '';
    if (!authorization.startsWith('Bearer ')) return failure('سجّل الدخول إلى بُنيان.', 401);
    try {
      const auth = clientFactory(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, clientOptions);
      const { data, error } = await auth.auth.getUser(authorization.slice(7));
      if (error || !data?.user?.email || !data.user.email_confirmed_at) {
        return failure('انتهت الجلسة أو لم يتم تأكيد البريد. سجّل الدخول بحساب مؤكد.', 401);
      }
      const user = data.user;
      const forwarded = new Request(new URL('/api/' + endpoint, url), request);
      for (const name of [...forwarded.headers.keys()]) {
        if (name.toLowerCase().startsWith('oai-')) forwarded.headers.delete(name);
      }
      forwarded.headers.set('oai-authenticated-user-id', user.id);
      forwarded.headers.set('oai-authenticated-user-email', user.email);
      forwarded.headers.set('oai-authenticated-user-full-name', encodeURIComponent(user.user_metadata?.full_name || user.email));
      forwarded.headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf8');
      const database = clientFactory(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, clientOptions);
      return await domain.fetch(forwarded, {
        DB: createDatabase(database),
        BUNYAN_ADMIN_EMAIL: env.BUNYAN_ADMIN_EMAIL,
        GITHUB_TOKEN: env.GITHUB_TOKEN,
      });
    } catch {
      return failure('تعذّر الاتصال بخدمة الدخول أو قاعدة البيانات. راجع إعداد Supabase ثم أعد المحاولة.', 503);
    }
  };
}

export default createApiHandler();
