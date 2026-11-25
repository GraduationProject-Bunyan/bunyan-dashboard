import { createClient } from '@supabase/supabase-js';

let client;
let recovery = false;
const $ = id => document.getElementById(id);

function showLogin(message = '') {
  document.querySelector('.app-shell').hidden = true;
  $('auth-panel').hidden = false;
  $('login-form').hidden = recovery;
  $('password-form').hidden = !recovery;
  $('auth-message').textContent = message;
  $('auth-message').hidden = !message;
}

function showApp() {
  $('auth-panel').hidden = true;
  document.querySelector('.app-shell').hidden = false;
}

export async function initializeAuth() {
  showLogin();
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    const config = await response.json().catch(() => null);
    if (!response.ok || !config) throw new Error(config?.error || 'خادم Netlify غير جاهز. افتح دليل الإعداد المرفق وأكمل نشر Functions.');
    client = createClient(config.url, config.anonKey);
    client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        recovery = true;
        showLogin('اختر كلمة مرور جديدة لحسابك.');
      }
      if (event === 'SIGNED_OUT') showLogin('سجّل الدخول لمتابعة العمل.');
    });
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    $('login-submit').disabled = false;
    $('reset-password').disabled = false;
    if (!data.session || recovery) return false;
    showApp();
    return true;
  } catch (error) {
    showLogin(error.message || 'تعذّر الاتصال بخدمة تسجيل الدخول.');
    return false;
  }
}

export async function authenticatedFetch(path, options = {}) {
  if (!client) throw new Error('أكمل إعداد تسجيل الدخول أولًا.');
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) {
    showLogin('انتهت الجلسة. سجّل الدخول مجددًا.');
    throw new Error('سجّل الدخول إلى بُنيان.');
  }
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + data.session.access_token);
  const response = await fetch(path, { ...options, headers });
  if (response.status === 401) showLogin('انتهت الجلسة أو لم يتم تأكيد البريد. سجّل الدخول بحساب مؤكد.');
  return response;
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!client) return;
  const button = $('login-submit');
  button.disabled = true;
  $('auth-message').hidden = true;
  try {
    const { error } = await client.auth.signInWithPassword({ email: $('login-email').value.trim(), password: $('login-password').value });
    if (error) {
      showLogin('تعذّر تسجيل الدخول. تحقق من البريد وكلمة المرور وتأكيد حسابك في Supabase.');
      return;
    }
    location.assign('/');
  } catch {
    showLogin('تعذّر الاتصال بخدمة الدخول. أعد المحاولة.');
  } finally {
    button.disabled = false;
  }
});

$('reset-password').addEventListener('click', async () => {
  if (!client) return;
  const email = $('login-email');
  if (!email.value.trim() || !email.checkValidity()) {
    email.reportValidity();
    return;
  }
  $('reset-password').disabled = true;
  try {
    const { error } = await client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + '/' });
    showLogin(error ? 'تعذّر طلب الاستعادة. أعد المحاولة لاحقًا أو راجع مدير الفريق.' : 'إذا كان البريد مسجّلًا، ستصلك رسالة استعادة حسب إعداد بريد Supabase.');
  } catch {
    showLogin('تعذّر الاتصال. أعد المحاولة.');
  } finally {
    $('reset-password').disabled = false;
  }
});

$('password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('save-password');
  button.disabled = true;
  try {
    const { error } = await client.auth.updateUser({ password: $('new-password').value });
    if (error) {
      showLogin('تعذّر حفظ كلمة المرور. تأكد من استيفاء سياسة كلمات المرور في Supabase.');
      return;
    }
    location.assign('/');
  } catch {
    showLogin('تعذّر الاتصال. أعد المحاولة.');
  } finally {
    button.disabled = false;
  }
});

$('sign-out').addEventListener('click', async () => {
  if (!client) return;
  $('sign-out').disabled = true;
  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw error;
    location.assign('/');
  } catch {
    window.alert('تعذّر تسجيل الخروج. أعد المحاولة.');
    $('sign-out').disabled = false;
  }
});
