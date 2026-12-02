// ─── Supabase Auth Giriş Sistemi (Sunucu Doğrulamalı JWT) ────────────────────

function showAlert(type, message) {
    const errorEl   = document.getElementById('error');
    const successEl = document.getElementById('success');
    errorEl.style.display   = 'none';
    successEl.style.display = 'none';

    if (!message) return;
    const target = type === 'success' ? successEl : errorEl;
    target.textContent   = message;
    target.style.display = 'block';
}

function translateAuthError(rawMessage) {
    const msg = (rawMessage || '').toLowerCase();
    if (msg.includes('invalid login credentials')) {
        return 'E-posta adresi veya şifre hatalı.';
    }
    if (msg.includes('email not confirmed')) {
        return 'E-posta adresiniz henüz onaylanmamış. Lütfen gelen kutunuzu kontrol edin veya Supabase Auth panelinden onaylayın.';
    }
    if (msg.includes('too many requests') || msg.includes('rate limit')) {
        return 'Çok fazla deneme yapıldı. Lütfen birkaç dakika bekleyip tekrar deneyin.';
    }
    return rawMessage || 'Giriş yapılırken bir hata oluştu.';
}

async function checkExistingSession() {
    // Eski güvensiz sessionStorage anahtarı kalmışsa temizle
    sessionStorage.removeItem('adminLoggedIn');

    // E-posta şifre sıfırlama linkinden (#access_token=...&type=recovery) gelindiyse
    if (window.location.hash && window.location.hash.includes('type=recovery')) {
        const params = new URLSearchParams(window.location.hash.substring(1));
        const accessToken = params.get('access_token');
        if (accessToken) {
            document.getElementById('loginForm').style.display    = 'none';
            document.getElementById('recoveryForm').style.display = 'block';
            window.recoveryAccessToken = accessToken;
            history.replaceState(null, '', window.location.pathname);
            return;
        }
    }

    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return;

    try {
        const session = JSON.parse(raw);
        if (!session || !session.access_token) return;

        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/user`, {
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Authorization': 'Bearer ' + session.access_token
            }
        });

        if (res.ok) {
            window.location.replace('admin-panel.html');
        } else {
            localStorage.removeItem(AUTH_STORAGE_KEY);
        }
    } catch (_) {
        localStorage.removeItem(AUTH_STORAGE_KEY);
    }
}

async function handleLogin(event) {
    event.preventDefault();
    showAlert(null, '');

    const emailInput    = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const submitBtn     = document.getElementById('loginSubmitBtn');

    const email    = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !email.includes('@')) {
        showAlert('error', 'Lütfen geçerli bir e-posta adresi girin.');
        emailInput.focus();
        return;
    }
    if (!password) {
        showAlert('error', 'Lütfen şifrenizi girin.');
        passwordInput.focus();
        return;
    }

    submitBtn.disabled    = true;
    submitBtn.textContent = 'Giriş Yapılıyor...';

    try {
        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });

        const data = await res.json();

        if (!res.ok || !data.access_token) {
            const errMsg = data.msg || data.error_description || data.message || 'Giriş başarısız.';
            showAlert('error', translateAuthError(errMsg));
            return;
        }

        const sessionPayload = {
            access_token:  data.access_token,
            refresh_token: data.refresh_token,
            expires_at:    data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
            user: {
                id:    data.user?.id,
                email: data.user?.email
            }
        };

        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionPayload));
        window.location.replace('admin-panel.html');
    } catch (err) {
        console.error(err);
        showAlert('error', 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.');
    } finally {
        submitBtn.disabled    = false;
        submitBtn.textContent = 'Giriş Yap';
    }
}

async function handleForgotPassword() {
    showAlert(null, '');
    const email = document.getElementById('email').value.trim();
    if (!email || !email.includes('@')) {
        showAlert('error', 'Şifre sıfırlama bağlantısı için önce yukarıya e-posta adresinizi yazın.');
        document.getElementById('email').focus();
        return;
    }

    const btn = document.getElementById('forgotPasswordBtn');
    btn.disabled = true;

    try {
        const redirectUrl = `${window.location.origin}${window.location.pathname}`;
        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectUrl)}`, {
            method: 'POST',
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email })
        });

        if (res.ok) {
            showAlert('success', 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi. Lütfen gelen kutunuzu (ve spam klasörünü) kontrol edin.');
        } else {
            const data = await res.json().catch(() => ({}));
            showAlert('error', translateAuthError(data.msg || data.message || 'İstek gönderilemedi.'));
        }
    } catch (_) {
        showAlert('error', 'Bağlantı hatası oluştu.');
    } finally {
        btn.disabled = false;
    }
}

async function handlePasswordRecovery(event) {
    event.preventDefault();
    showAlert(null, '');

    const newPassword     = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;
    const submitBtn       = document.getElementById('recoverySubmitBtn');

    if (newPassword.length < 8) {
        showAlert('error', 'Yeni şifreniz en az 8 karakter olmalıdır.');
        return;
    }
    if (newPassword !== confirmPassword) {
        showAlert('error', 'Girilen şifreler birbiriyle eşleşmiyor.');
        return;
    }

    submitBtn.disabled    = true;
    submitBtn.textContent = 'Güncelleniyor...';

    try {
        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/user`, {
            method: 'PUT',
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Authorization': 'Bearer ' + window.recoveryAccessToken,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ password: newPassword })
        });

        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            showAlert('error', translateAuthError(data.msg || data.message || 'Şifre güncellenemedi.'));
            return;
        }

        window.recoveryAccessToken = null;
        document.getElementById('recoveryForm').style.display = 'none';
        document.getElementById('loginForm').style.display    = 'block';
        showAlert('success', 'Şifreniz başarıyla güncellendi! Şimdi yeni şifrenizle giriş yapabilirsiniz.');
    } catch (_) {
        showAlert('error', 'Bağlantı hatası oluştu.');
    } finally {
        submitBtn.disabled    = false;
        submitBtn.textContent = 'Şifreyi Güncelle';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    checkExistingSession();

    document.getElementById('loginForm').addEventListener('submit', handleLogin);
    document.getElementById('forgotPasswordBtn').addEventListener('click', handleForgotPassword);
    document.getElementById('recoveryForm').addEventListener('submit', handlePasswordRecovery);

    const toggleBtn = document.getElementById('togglePasswordBtn');
    const pwdInput  = document.getElementById('password');
    toggleBtn.addEventListener('click', () => {
        const isHidden = pwdInput.type === 'password';
        pwdInput.type  = isHidden ? 'text' : 'password';
        toggleBtn.textContent = isHidden ? 'Gizle' : 'Göster';
    });
});
