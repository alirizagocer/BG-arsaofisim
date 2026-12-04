// ─── Ortak Yapılandırma ve Güvenlik Yardımcıları ─────────────────────────────
const BG_CONFIG = {
    SUPABASE_URL:  'https://bsddhbdtexrqphaxxtfo.supabase.co',
    SUPABASE_ANON: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJzZGRoYmR0ZXhycXBoYXh4dGZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAxMjUwMDUsImV4cCI6MjA5NTcwMTAwNX0.v_V72MrdaZHEurlaGHuA_QhROMJvlARWbWzALMTstd4',
    CLOUDINARY_CLOUD_NAME:    'ddoy6aifm',
    CLOUDINARY_UPLOAD_PRESET: 'arsaofisim_preset',
    CLOUDINARY_FOLDER:        'bgarsaofisim',
    WHATSAPP_NUMBER: '905327843330',
    PHONE_DISPLAY:   '+90 532 784 33 30',
    EMAIL:           'bgarsaofisim@gmail.com',
    SITE_URL:        'https://bgarsaofisim.com',
    // Google Analytics 4 kullanmak isterseniz 'G-XXXXXXXXXX' kimliğinizi buraya yazın:
    GA4_MEASUREMENT_ID: '',

    // ─── Sosyal Medya Hesapları ───────────────────────────────────────────
    // Linki dolu olan hesaplar "Bizi Takip Edin" bölümünde otomatik görünür,
    // boş bırakılanlar gizlenir. handle: kartın altında yazacak kısa ad.
    SOCIAL_LINKS: {
        instagram:  { url: 'https://www.instagram.com/bgarsaofisim/', handle: '@bgarsaofisim' },
        facebook:   { url: '', handle: 'BG Arsa Ofisim' },
        youtube:    { url: '', handle: 'Arazi Videoları' },
        tiktok:     { url: '', handle: '@bgarsaofisim' },
        sahibinden: { url: '', handle: 'İlan Mağazamız' },
        linktree:   { url: 'https://linktr.ee/bgarsaofisim', handle: 'Tüm Bağlantılarımız' }
    }
};

const AUTH_STORAGE_KEY = 'bg_sb_auth_session';

/**
 * XSS Koruması: Kullanıcı/veritabanı kaynaklı metinleri güvenli HTML metnine dönüştürür.
 */
function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * URL güvenliği: javascript: veya data: gibi zararlı protokolleri engeller.
 */
function sanitizeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
}

/**
 * Cloudinary resimlerini otomatik boyutlandırır ve WebP/AVIF formatında sıkıştırır.
 */
function optimizeImageUrl(url, width = 600) {
    const safe = sanitizeUrl(url);
    if (!safe) return '';
    if (safe.includes('res.cloudinary.com') && safe.includes('/image/upload/')) {
        // Zaten dönüşüm parametresi eklenmişse tekrar ekleme
        if (/\/image\/upload\/[^/]*(w_|f_auto|q_auto)/.test(safe)) {
            return safe;
        }
        return safe.replace(
            '/image/upload/',
            `/image/upload/f_auto,q_auto,w_${Number(width) || 600},c_limit/`
        );
    }
    return safe;
}

/**
 * Fiyat biçimlendirme (₺)
 */
function formatPrice(price, type) {
    const num = Number(price);
    if (!Number.isFinite(num) || num <= 0) return 'Fiyat Sorunuz';
    const formatted = '₺' + num.toLocaleString('tr-TR');
    return type === 'kiralik' ? `${formatted} / ay` : formatted;
}

/**
 * Kategori etiketi döndürür
 */
const CATEGORY_LABELS = {
    'arsa':    'Arsa',
    'tarla':   'Tarla / Arazi',
    'villa':   'Villa / Müstakil',
    'daire':   'Daire / Konut',
    'is-yeri': 'İş Yeri / Ticari',
    'diger':   'Diğer'
};

function getPropertyCategory(property) {
    if (property.category && CATEGORY_LABELS[property.category]) {
        return property.category;
    }
    const text = ((property.title || '') + ' ' + (property.features || '')).toLocaleLowerCase('tr-TR');
    if (text.includes('daire') || text.includes('1+1') || text.includes('2+1') || text.includes('3+1')) return 'daire';
    if (text.includes('villa') || text.includes('müstakil')) return 'villa';
    if (text.includes('tarla')) return 'tarla';
    if (text.includes('ofis') || text.includes('dükkan') || text.includes('mağaza') || text.includes('iş yeri') || text.includes('ticari')) return 'is-yeri';
    if (text.includes('arsa') || text.includes('imarlı') || text.includes('parsel')) return 'arsa';
    return '';
}

function getCategoryLabel(property) {
    const cat = getPropertyCategory(property);
    return CATEGORY_LABELS[cat] || 'Gayrimenkul';
}

/**
 * İlan için WhatsApp mesaj linki üretir
 */
function buildWhatsAppUrl(property) {
    if (!property) {
        const defaultMsg = 'Merhaba BG Arsa Ofisim, ilanlarınız hakkında bilgi almak istiyorum.';
        return `https://wa.me/${BG_CONFIG.WHATSAPP_NUMBER}?text=${encodeURIComponent(defaultMsg)}`;
    }
    const ilanNo = property.ilan_no ? ` (İlan No: ${property.ilan_no})` : ` (#${property.id})`;
    const shareLink = `${window.location.origin}${window.location.pathname}#ilan-${property.id}`;
    const msg = `Merhaba, "${property.title}"${ilanNo} başlıklı ilanınız hakkında bilgi almak istiyorum.\nKonum: ${property.location || '-'}\nFiyat: ${formatPrice(property.price, property.type)}\nİlan Linki: ${shareLink}`;
    return `https://wa.me/${BG_CONFIG.WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
}
