// ─── BG Arsa Ofisim — Ana Sayfa İşlevleri ────────────────────────────────────

const sbAnonHeaders = {
    'apikey': BG_CONFIG.SUPABASE_ANON,
    'Authorization': 'Bearer ' + BG_CONFIG.SUPABASE_ANON,
    'Content-Type': 'application/json'
};

let cachedProperties = [];
let activeFilteredList = [];
let currentGalleryImages = [];
let currentGalleryIndex  = 0;
let lastFocusedElement   = null;
let cardObserver         = null;

// ─── Toast Bildirimi ─────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(message) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

// ─── IntersectionObserver ile Dinamik Kart Animasyonu ────────────────────────
function setupScrollObserver() {
    if (!('IntersectionObserver' in window)) {
        document.querySelectorAll('.reveal-card').forEach(el => el.classList.add('is-visible'));
        return;
    }

    if (!cardObserver) {
        cardObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
    }

    document.querySelectorAll('.reveal-card:not(.is-visible)').forEach(card => {
        cardObserver.observe(card);
    });
}

// ─── Supabase İlan Çekme ─────────────────────────────────────────────────────
async function fetchProperties() {
    const res = await fetch(
        `${BG_CONFIG.SUPABASE_URL}/rest/v1/properties?select=*&order=created_at.desc`,
        { headers: sbAnonHeaders }
    );
    if (!res.ok) throw new Error('Veri alınamadı: ' + res.status);
    const rows = await res.json();
    // Yayından kaldırılmış ilanları filtrele (RLS öncesi geriye dönük uyumluluk)
    return rows.filter(p => p.is_published !== false);
}

// ─── Dinamik İlçe / Bölge Seçeneklerini Güncelle ─────────────────────────────
function populateLocationFilter(properties) {
    const select = document.getElementById('konum-filtre');
    if (!select) return;

    const existingValues = new Set(
        Array.from(select.options).map(o => o.value.toLocaleLowerCase('tr-TR'))
    );

    properties.forEach(p => {
        const district = (p.ilce || '').trim();
        if (district) {
            const key = district.toLocaleLowerCase('tr-TR');
            if (!existingValues.has(key)) {
                existingValues.add(key);
                const opt = document.createElement('option');
                opt.value = key;
                opt.textContent = district;
                select.appendChild(opt);
            }
        }
    });
}

// ─── Güvenli İlan Kartı Oluşturma (XSS Korumalı + Klavye Erişilebilir) ───────
function createPropertyCard(property) {
    const id        = Number(property.id);
    const safeTitle = escapeHtml(property.title);
    const safeLoc   = escapeHtml(property.location);
    const catLabel  = escapeHtml(getCategoryLabel(property));
    const priceText = escapeHtml(formatPrice(property.price, property.type));
    const waUrl     = buildWhatsAppUrl(property);

    const hasImage  = Array.isArray(property.images) && property.images.length > 0;
    const thumbUrl  = hasImage ? optimizeImageUrl(property.images[0], 600) : '';

    const imageHtml = thumbUrl
        ? `<img src="${escapeHtml(thumbUrl)}" alt="${safeTitle} - ${safeLoc}" loading="lazy" decoding="async">`
        : `<div class="no-image" aria-hidden="true">🏞️</div>`;

    const badgeClass = property.type === 'kiralik' ? 'badge-rent' : 'badge-sale';
    const badgeText  = property.type === 'kiralik' ? 'Kiralık' : 'Satılık';

    // Öne çıkan teknik rozetler (Arsa için m², imar, tapu kritik)
    const pills = [];
    if (property.m2) {
        pills.push(`<span class="spec-pill">📐 ${escapeHtml(Number(property.m2).toLocaleString('tr-TR'))} m²</span>`);
    }
    if (property.imar_durumu) {
        pills.push(`<span class="spec-pill">🏗️ ${escapeHtml(property.imar_durumu)}</span>`);
    }
    if (property.tapu_durumu) {
        pills.push(`<span class="spec-pill spec-pill-neutral">📜 ${escapeHtml(property.tapu_durumu)}</span>`);
    }

    if (pills.length < 3 && property.features) {
        property.features
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean)
            .slice(0, 3 - pills.length)
            .forEach(feat => {
                pills.push(`<span class="spec-pill spec-pill-neutral">${escapeHtml(feat)}</span>`);
            });
    }

    return `
        <article class="property-card reveal-card ${property.is_sold ? 'card-sold' : ''}"
                 tabindex="0"
                 role="button"
                 aria-label="${safeTitle} ilan detaylarını aç"
                 onclick="showPropertyDetails(${id})"
                 onkeydown="handleCardKeydown(event, ${id})">
            <div class="property-image">
                ${imageHtml}
                <div class="card-badges-top">
                    <div class="badge-group-left">
                        <span class="property-badge badge-cat">${catLabel}</span>
                        ${property.is_featured ? '<span class="property-badge badge-featured">⭐ Öne Çıkan</span>' : ''}
                    </div>
                    <span class="property-badge ${badgeClass}">${badgeText}</span>
                </div>
                ${property.is_sold ? `<div class="sold-ribbon"><span>${property.type === 'kiralik' ? 'KİRALANDI' : 'SATILDI'}</span></div>` : ''}
            </div>

            <div class="property-content">
                <div class="property-meta-top">
                    <span>${property.ilan_no ? 'İlan No: ' + escapeHtml(property.ilan_no) : 'İlan #' + id}</span>
                    ${property.ada_parsel ? `<span>Ada/Parsel: ${escapeHtml(property.ada_parsel)}</span>` : ''}
                </div>
                <h3 class="property-title">${safeTitle}</h3>
                <p class="property-location">📍 ${safeLoc}</p>
                <div class="property-specs-pills">${pills.join('')}</div>

                <div class="property-footer">
                    <div class="property-price">${priceText}</div>
                    <div class="card-action-row">
                        <button type="button" class="property-button" onclick="event.stopPropagation(); showPropertyDetails(${id})">
                            Detayları Gör
                        </button>
                        <a href="${escapeHtml(waUrl)}"
                           target="_blank"
                           rel="noopener"
                           class="card-wa-btn"
                           aria-label="${safeTitle} ilanı için WhatsApp'tan mesaj gönder"
                           onclick="event.stopPropagation()">
                            💬 Sor
                        </a>
                    </div>
                </div>
            </div>
        </article>`;
}

function handleCardKeydown(event, propertyId) {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        showPropertyDetails(propertyId);
    }
}

// ─── Sıralama Mantığı ────────────────────────────────────────────────────────
function sortProperties(list, sortMode) {
    const copy = [...list];
    switch (sortMode) {
        case 'fiyat-artan':
            return copy.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
        case 'fiyat-azalan':
            return copy.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
        case 'm2-azalan':
            return copy.sort((a, b) => (Number(b.m2) || 0) - (Number(a.m2) || 0));
        case 'yeni':
            return copy.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
        case 'varsayilan':
        default:
            // Satılmamış ve öne çıkanlar üstte, sonra en yeniler
            return copy.sort((a, b) => {
                if (Boolean(a.is_sold) !== Boolean(b.is_sold)) return a.is_sold ? 1 : -1;
                if (Boolean(a.is_featured) !== Boolean(b.is_featured)) return a.is_featured ? -1 : 1;
                return new Date(b.created_at || 0) - new Date(a.created_at || 0);
            });
    }
}

// ─── İlan Listesini Ekrana Bas ("Tümü" Tekrar Hatası Düzeltildi) ─────────────
function renderListings(list) {
    activeFilteredList = list;
    const featuredContainer = document.getElementById('featuredPropertiesContainer');
    const allContainer      = document.getElementById('allPropertiesContainer');
    const showAllContainer  = document.getElementById('showAllContainer');
    const showAllButton     = document.getElementById('showAllButton');
    const allSection        = document.getElementById('allPropertiesSection');

    if (list.length === 0) {
        featuredContainer.innerHTML = `
            <div class="empty-state">
                <h3>Aradığınız Kriterlere Uygun İlan Bulunamadı</h3>
                <p>Filtreleri sıfırlayarak tüm güncel portföyümüzü inceleyebilirsiniz.</p>
            </div>`;
        allContainer.innerHTML = '';
        showAllContainer.style.display = 'none';
        allSection.classList.remove('show');
        return;
    }

    const firstSix  = list.slice(0, 6);
    const remaining = list.slice(6);

    featuredContainer.innerHTML = firstSix.map(createPropertyCard).join('');
    allContainer.innerHTML      = remaining.map(createPropertyCard).join('');

    if (remaining.length > 0) {
        showAllContainer.style.display = 'block';
        const isExpanded = allSection.classList.contains('show');
        showAllButton.textContent = isExpanded
            ? 'Daha Az Göster'
            : `Diğer İlanları Göster (+${remaining.length})`;
    } else {
        showAllContainer.style.display = 'none';
        allSection.classList.remove('show');
    }

    setupScrollObserver();
}

async function loadProperties() {
    const featuredContainer = document.getElementById('featuredPropertiesContainer');
    featuredContainer.innerHTML = '<div class="empty-state"><p>İlanlar yükleniyor...</p></div>';

    try {
        cachedProperties = await fetchProperties();
    } catch (err) {
        console.error(err);
        featuredContainer.innerHTML = `
            <div class="empty-state">
                <h3>Bağlantı Kurulamadı</h3>
                <p>Lütfen sayfayı yenileyin veya doğrudan telefon/WhatsApp hattımızdan bize ulaşın.</p>
            </div>`;
        return;
    }

    if (cachedProperties.length === 0) {
        featuredContainer.innerHTML = `
            <div class="empty-state">
                <h3>Portföyümüz Güncelleniyor</h3>
                <p>Güncel arsa ve gayrimenkul fırsatlarımız için WhatsApp hattımızdan bilgi alabilirsiniz.</p>
            </div>`;
        return;
    }

    populateLocationFilter(cachedProperties);
    const sorted = sortProperties(cachedProperties, 'varsayilan');
    renderListings(sorted);

    // URL'de #ilan-12 gibi paylaşım linki varsa ilgili ilanı otomatik aç
    checkHashForProperty();
}

// ─── Filtreleme ve Arama ─────────────────────────────────────────────────────
function searchProperties(shouldScroll = true) {
    const keyword   = (document.getElementById('kelime-ara')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const emlakTipi = document.getElementById('emlak-tipi')?.value || '';
    const islemTipi = document.getElementById('islem-tipi')?.value || '';
    const konum     = (document.getElementById('konum-filtre')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const minFiyat  = Number(document.getElementById('min-fiyat')?.value || 0);
    const maxFiyat  = Number(document.getElementById('max-fiyat')?.value || 0);
    const sortMode  = document.getElementById('siralama')?.value || 'varsayilan';

    const filtered = cachedProperties.filter(p => {
        const price = Number(p.price) || 0;

        if (keyword) {
            const haystack = `${p.title || ''} ${p.location || ''} ${p.ilan_no || ''} ${p.ilce || ''} ${p.features || ''} ${p.description || ''}`.toLocaleLowerCase('tr-TR');
            if (!haystack.includes(keyword)) return false;
        }
        if (emlakTipi && getPropertyCategory(p) !== emlakTipi) return false;
        if (islemTipi && p.type !== islemTipi) return false;
        if (konum) {
            const locHay = `${p.location || ''} ${p.il || ''} ${p.ilce || ''}`.toLocaleLowerCase('tr-TR');
            if (!locHay.includes(konum)) return false;
        }
        if (minFiyat > 0 && price < minFiyat) return false;
        if (maxFiyat > 0 && price > maxFiyat) return false;
        return true;
    });

    const sorted = sortProperties(filtered, sortMode);
    renderListings(sorted);

    const subtitle = document.getElementById('listingsSubtitle');
    if (subtitle) {
        subtitle.textContent = filtered.length === cachedProperties.length
            ? `Sizin için seçtiğimiz güncel arsa ve gayrimenkul fırsatları (${filtered.length} ilan)`
            : `Arama kriterlerinize uygun ${filtered.length} ilan bulundu`;
    }

    if (shouldScroll) {
        document.getElementById('ilanlar')?.scrollIntoView({ behavior: 'smooth' });
    }
}

function resetFilters() {
    document.getElementById('searchFilterForm')?.reset();
    searchProperties(false);
}

// ─── Harita Embed URL Oluşturucu ─────────────────────────────────────────────
function buildPropertyMapInfo(property) {
    const raw = (property.map_url || '').trim();
    const fallbackQuery = (property.location || '').trim();

    if (!raw && !fallbackQuery) return null;

    // Eğer doğrudan Google Maps embed linki yapıştırılmışsa
    if (/^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/i.test(raw)) {
        return {
            embedUrl: raw,
            externalUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackQuery || property.title)}`
        };
    }

    // Google Maps paylaşım linki içinde @41.123,28.456 koordinatı varsa yakala
    let queryTarget = raw || fallbackQuery;
    const atMatch = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
        queryTarget = `${atMatch[1]},${atMatch[2]}`;
    } else if (/^https?:\/\//i.test(raw)) {
        // Kısa harita linki ise dış link olarak koru, embed için konumu kullan
        return {
            embedUrl: fallbackQuery ? `https://maps.google.com/maps?q=${encodeURIComponent(fallbackQuery)}&z=14&output=embed` : '',
            externalUrl: sanitizeUrl(raw)
        };
    }

    return {
        embedUrl: `https://maps.google.com/maps?q=${encodeURIComponent(queryTarget)}&z=14&output=embed`,
        externalUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryTarget)}`
    };
}

// ─── İlan Detay Modalı, Galeri ve Paylaşılabilir #ilan-ID Linki ──────────────
function showPropertyDetails(propertyId, updateHash = true) {
    const property = cachedProperties.find(p => Number(p.id) === Number(propertyId));
    if (!property) {
        showToast('İlan bulunamadı veya yayından kaldırılmış.');
        return;
    }

    lastFocusedElement = document.activeElement;
    currentGalleryImages = Array.isArray(property.images) ? property.images.filter(Boolean) : [];
    currentGalleryIndex  = 0;

    const safeTitle = escapeHtml(property.title);
    const priceText = escapeHtml(formatPrice(property.price, property.type));
    const badgeClass = property.type === 'kiralik' ? 'badge-rent' : 'badge-sale';
    const badgeText  = property.type === 'kiralik' ? 'Kiralık' : 'Satılık';
    const catLabel   = escapeHtml(getCategoryLabel(property));
    const waUrl      = buildWhatsAppUrl(property);

    // Galeri HTML
    let galleryHtml = '';
    if (currentGalleryImages.length > 0) {
        const mainImg = optimizeImageUrl(currentGalleryImages[0], 1200);
        const navBtns = currentGalleryImages.length > 1 ? `
            <button type="button" class="gallery-arrow gallery-prev" onclick="stepModalGallery(-1)" aria-label="Önceki fotoğraf">&#10094;</button>
            <button type="button" class="gallery-arrow gallery-next" onclick="stepModalGallery(1)" aria-label="Sonraki fotoğraf">&#10095;</button>
        ` : '';

        const thumbsHtml = currentGalleryImages.length > 1 ? `
            <div class="gallery-thumbs" id="modalGalleryThumbs">
                ${currentGalleryImages.map((url, idx) => `
                    <button type="button" class="gallery-thumb-btn ${idx === 0 ? 'active' : ''}" onclick="setModalGalleryImage(${idx})" aria-label="Fotoğraf ${idx + 1}">
                        <img src="${escapeHtml(optimizeImageUrl(url, 200))}" alt="${safeTitle} küçük görsel ${idx + 1}" loading="lazy">
                    </button>
                `).join('')}
            </div>
        ` : '';

        galleryHtml = `
            <div class="gallery-wrapper">
                <div class="gallery-main-stage" id="modalGalleryStage">
                    <img id="modalMainImage" src="${escapeHtml(mainImg)}" alt="${safeTitle}" onclick="openLightbox(currentGalleryIndex)">
                    ${navBtns}
                    <span class="gallery-counter" id="modalGalleryCounter">1 / ${currentGalleryImages.length}</span>
                    <button type="button" class="gallery-zoom-hint" onclick="openLightbox(currentGalleryIndex)">🔍 Büyüt</button>
                </div>
                ${thumbsHtml}
            </div>
        `;
    }

    // Teknik Detay Kutuları
    const specItems = [
        { label: 'İlan No', value: property.ilan_no || `#${property.id}` },
        { label: 'Kategori', value: getCategoryLabel(property) },
        { label: 'İşlem Durumu', value: property.is_sold ? (property.type === 'kiralik' ? 'Kiralandı' : 'Satıldı') : badgeText }
    ];
    if (property.m2)          specItems.push({ label: 'Alan (m²)', value: `${Number(property.m2).toLocaleString('tr-TR')} m²` });
    if (property.imar_durumu) specItems.push({ label: 'İmar Durumu', value: property.imar_durumu });
    if (property.tapu_durumu) specItems.push({ label: 'Tapu Durumu', value: property.tapu_durumu });
    if (property.ada_parsel)  specItems.push({ label: 'Ada / Parsel', value: property.ada_parsel });
    if (property.il || property.ilce) {
        specItems.push({ label: 'İl / İlçe', value: [property.ilce, property.il].filter(Boolean).join(' / ') });
    }

    const specsHtml = `
        <div class="specs-grid">
            ${specItems.map(item => `
                <div class="spec-item">
                    <span>${escapeHtml(item.label)}</span>
                    <strong>${escapeHtml(item.value)}</strong>
                </div>
            `).join('')}
        </div>
    `;

    const descHtml = property.description ? `
        <h3 class="modal-section-heading">İlan Açıklaması</h3>
        <p class="modal-description">${escapeHtml(property.description)}</p>
    ` : '';

    const featureLines = (property.features || '').split('\n').map(f => f.trim()).filter(Boolean);
    const featuresHtml = featureLines.length > 0 ? `
        <h3 class="modal-section-heading">Öne Çıkan Özellikler</h3>
        <div class="modal-features-list">
            ${featureLines.map(f => `<span class="spec-pill">✓ ${escapeHtml(f)}</span>`).join('')}
        </div>
    ` : '';

    const mapInfo = buildPropertyMapInfo(property);
    const mapHtml = mapInfo ? `
        <div class="modal-map-box">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <h3 class="modal-section-heading" style="margin:0;">Konum &amp; Harita</h3>
                ${mapInfo.externalUrl ? `<a href="${escapeHtml(mapInfo.externalUrl)}" target="_blank" rel="noopener" style="font-size:0.88rem;font-weight:700;color:#D9820B;">🗺️ Büyük Haritada Aç ↗</a>` : ''}
            </div>
            ${mapInfo.embedUrl ? `<iframe title="${safeTitle} Harita Konumu" src="${escapeHtml(mapInfo.embedUrl)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>` : ''}
        </div>
    ` : '';

    document.getElementById('modal-body').innerHTML = `
        <div class="modal-top-bar">
            <span class="property-badge badge-cat">${catLabel}</span>
            <span class="property-badge ${badgeClass}">${badgeText}</span>
            ${property.is_sold ? '<span class="property-badge" style="background:#DC2626;">SATILDI</span>' : ''}
        </div>

        <h2 id="modalPropertyTitle" class="modal-title">${safeTitle}</h2>
        <p style="color:#4B5563;font-weight:600;">📍 ${escapeHtml(property.location)}</p>

        <div class="modal-price-row">
            <span class="modal-price">${priceText}</span>
            <button type="button" class="share-link-btn" onclick="shareProperty(${Number(property.id)})">
                🔗 İlan Linkini Paylaş
            </button>
        </div>

        ${galleryHtml}
        ${specsHtml}
        ${descHtml}
        ${featuresHtml}
        ${mapHtml}

        <div class="modal-cta-box">
            <div>
                <strong style="font-size:1.08rem;color:#F5A01F;display:block;">BG Arsa Ofisim Danışmanlık</strong>
                <span style="font-size:0.9rem;color:#D1D5DB;">Detaylı bilgi, parsel sorgu ve yer gösterimi için ulaşın</span>
            </div>
            <div class="modal-cta-actions">
                <a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener" class="modal-btn-wa">
                    💬 WhatsApp'tan Sor
                </a>
                <a href="tel:+905327843330" class="modal-btn-call">
                    📞 Hemen Ara
                </a>
            </div>
        </div>
    `;

    attachGallerySwipe();

    const modal = document.getElementById('propertyModal');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');

    if (updateHash) {
        history.replaceState(null, '', `#ilan-${property.id}`);
    }

    document.getElementById('closePropertyModalBtn')?.focus();
}

function setModalGalleryImage(index) {
    if (!currentGalleryImages.length) return;
    currentGalleryIndex = (index + currentGalleryImages.length) % currentGalleryImages.length;

    const mainImg = document.getElementById('modalMainImage');
    const counter = document.getElementById('modalGalleryCounter');
    if (mainImg) {
        mainImg.src = optimizeImageUrl(currentGalleryImages[currentGalleryIndex], 1200);
    }
    if (counter) {
        counter.textContent = `${currentGalleryIndex + 1} / ${currentGalleryImages.length}`;
    }

    document.querySelectorAll('#modalGalleryThumbs .gallery-thumb-btn').forEach((btn, idx) => {
        btn.classList.toggle('active', idx === currentGalleryIndex);
    });
}

function stepModalGallery(delta) {
    setModalGalleryImage(currentGalleryIndex + delta);
}

function attachGallerySwipe() {
    const stage = document.getElementById('modalGalleryStage');
    if (!stage || currentGalleryImages.length <= 1) return;

    let touchStartX = 0;
    stage.addEventListener('touchstart', e => {
        touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });

    stage.addEventListener('touchend', e => {
        const diff = e.changedTouches[0].screenX - touchStartX;
        if (Math.abs(diff) > 45) {
            stepModalGallery(diff < 0 ? 1 : -1);
        }
    }, { passive: true });
}

// ─── Lightbox (Tam Ekran Büyütme) ────────────────────────────────────────────
function openLightbox(index) {
    if (!currentGalleryImages.length) return;
    currentGalleryIndex = index;
    updateLightboxView();

    const lb = document.getElementById('lightboxModal');
    lb.classList.add('open');
    lb.setAttribute('aria-hidden', 'false');
}

function updateLightboxView() {
    const img     = document.getElementById('lightboxImg');
    const counter = document.getElementById('lightboxCounter');
    if (img) {
        img.src = optimizeImageUrl(currentGalleryImages[currentGalleryIndex], 1600);
    }
    if (counter) {
        counter.textContent = `${currentGalleryIndex + 1} / ${currentGalleryImages.length}`;
    }
}

function stepLightbox(delta) {
    if (!currentGalleryImages.length) return;
    currentGalleryIndex = (currentGalleryIndex + delta + currentGalleryImages.length) % currentGalleryImages.length;
    updateLightboxView();
    setModalGalleryImage(currentGalleryIndex);
}

function closeLightbox() {
    const lb = document.getElementById('lightboxModal');
    lb.classList.remove('open');
    lb.setAttribute('aria-hidden', 'true');
}

// ─── Paylaşım Linki Kopyalama ────────────────────────────────────────────────
async function shareProperty(propertyId) {
    const property = cachedProperties.find(p => Number(p.id) === Number(propertyId));
    const shareUrl = `${window.location.origin}${window.location.pathname}#ilan-${propertyId}`;

    if (navigator.share && property) {
        try {
            await navigator.share({
                title: `${property.title} | BG Arsa Ofisim`,
                text: `${property.title} - ${formatPrice(property.price, property.type)}`,
                url: shareUrl
            });
            return;
        } catch (_) {
            // Kullanıcı iptal ettiyse veya başarısızsa panoya kopyala
        }
    }

    try {
        await navigator.clipboard.writeText(shareUrl);
        showToast('✅ İlan bağlantısı panoya kopyalandı!');
    } catch (_) {
        prompt('İlan bağlantısını kopyalayın:', shareUrl);
    }
}

function checkHashForProperty() {
    const match = (window.location.hash || '').match(/^#ilan-(\d+)$/);
    if (match && cachedProperties.length > 0) {
        const propId = Number(match[1]);
        showPropertyDetails(propId, false);
    }
}

function closeModal() {
    const modal = document.getElementById('propertyModal');
    if (!modal.classList.contains('open')) return;

    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');

    if ((window.location.hash || '').startsWith('#ilan-')) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
    }

    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
    }
}

// ─── KVKK Modal ve Çerez / Analitik Yönetimi ─────────────────────────────────
function openKvkkModal() {
    const m = document.getElementById('kvkkModal');
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
}

function closeKvkkModal() {
    const m = document.getElementById('kvkkModal');
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    if (!document.getElementById('propertyModal').classList.contains('open')) {
        document.body.classList.remove('modal-open');
    }
}

function loadAnalyticsIfConfigured() {
    const gaId = (BG_CONFIG.GA4_MEASUREMENT_ID || '').trim();
    if (!gaId || window.gaLoaded) return;
    window.gaLoaded = true;

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    document.head.appendChild(script);

    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', gaId, { anonymize_ip: true });
}

function initCookieConsent() {
    const consent = localStorage.getItem('bg_cookie_consent');
    if (!consent) {
        document.getElementById('cookieBanner').style.display = 'block';
    } else if (consent === 'all') {
        loadAnalyticsIfConfigured();
    }
}

function acceptCookies(allowAnalytics) {
    localStorage.setItem('bg_cookie_consent', allowAnalytics ? 'all' : 'essential');
    document.getElementById('cookieBanner').style.display = 'none';
    if (allowAnalytics) loadAnalyticsIfConfigured();
}

// ─── İletişim Formu Gönderimi (Supabase + WhatsApp Yedekli) ──────────────────
async function handleContactFormSubmit(event) {
    event.preventDefault();
    const feedback = document.getElementById('contactFormFeedback');
    const btn      = document.getElementById('contactSubmitBtn');

    const fullName = document.getElementById('c-name').value.trim();
    const phone    = document.getElementById('c-phone').value.trim();
    const email    = document.getElementById('c-email').value.trim();
    const subject  = document.getElementById('c-subject').value;
    const message  = document.getElementById('c-message').value.trim();
    const kvkkOk   = document.getElementById('c-kvkk').checked;

    feedback.style.display = 'none';

    if (fullName.length < 2) {
        feedback.className = 'contact-feedback error';
        feedback.textContent = 'Lütfen adınızı ve soyadınızı girin.';
        feedback.style.display = 'block';
        return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
        feedback.className = 'contact-feedback error';
        feedback.textContent = 'Lütfen geçerli bir telefon numarası girin.';
        feedback.style.display = 'block';
        return;
    }
    if (message.length < 5) {
        feedback.className = 'contact-feedback error';
        feedback.textContent = 'Lütfen mesajınızı kısaca yazın.';
        feedback.style.display = 'block';
        return;
    }
    if (!kvkkOk) {
        feedback.className = 'contact-feedback error';
        feedback.textContent = 'Devam etmek için KVKK Aydınlatma Metni onay kutusunu işaretleyin.';
        feedback.style.display = 'block';
        return;
    }

    btn.disabled    = true;
    btn.textContent = 'Gönderiliyor...';

    try {
        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/contact_messages`, {
            method: 'POST',
            headers: {
                ...sbAnonHeaders,
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify({
                full_name: fullName,
                phone,
                email: email || null,
                subject,
                message
            })
        });

        if (!res.ok) throw new Error('Tablo hazır değil');

        feedback.className = 'contact-feedback success';
        feedback.textContent = '✅ Mesajınız başarıyla iletildi! En kısa sürede size dönüş yapacağız.';
        feedback.style.display = 'block';
        event.target.reset();
    } catch (_) {
        // Tablo henüz oluşturulmamışsa müşteriyi kaybetmemek için doğrudan WhatsApp'a yönlendirme seçeneği sun
        const waFallback = `https://wa.me/${BG_CONFIG.WHATSAPP_NUMBER}?text=${encodeURIComponent(`Merhaba, ben ${fullName} (${phone}).\nKonu: ${subject}\nMesajım: ${message}`)}`;
        feedback.className = 'contact-feedback success';
        feedback.innerHTML = `Mesajınızı anında iletmek için WhatsApp hattımız hazır: <a href="${escapeHtml(waFallback)}" target="_blank" rel="noopener" style="color:#4ADE80;font-weight:700;text-decoration:underline;">WhatsApp ile Gönder →</a>`;
        feedback.style.display = 'block';
    } finally {
        btn.disabled    = false;
        btn.textContent = 'Mesajı Gönder';
    }
}

// ─── Başlatma ve Event Listener'lar ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    const yearEl = document.getElementById('currentYear');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    setupScrollObserver();
    loadProperties();
    initCookieConsent();

    // "Diğer İlanlar" aç/kapat
    const showAllBtn = document.getElementById('showAllButton');
    showAllBtn?.addEventListener('click', function () {
        const section  = document.getElementById('allPropertiesSection');
        const expanded = section.classList.toggle('show');
        this.setAttribute('aria-expanded', String(expanded));
        const remCount = Math.max(0, activeFilteredList.length - 6);
        this.textContent = expanded ? 'Daha Az Göster' : `Diğer İlanları Göster (+${remCount})`;
        if (expanded) setupScrollObserver();
    });

    // Mobil menü kontrolü
    const mobileBtn = document.getElementById('mobileMenuBtn');
    const navLinks  = document.getElementById('primaryNav');
    mobileBtn?.addEventListener('click', () => {
        const isOpen = navLinks.classList.toggle('open');
        mobileBtn.setAttribute('aria-expanded', String(isOpen));
    });

    // Menü linkine tıklanınca mobil menüyü kapat
    navLinks?.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', () => {
            navLinks.classList.remove('open');
            mobileBtn?.setAttribute('aria-expanded', 'false');
        });
    });

    // Modal kapatma ve Lightbox kontrolleri
    document.getElementById('closePropertyModalBtn')?.addEventListener('click', closeModal);
    document.getElementById('lightboxCloseBtn')?.addEventListener('click', closeLightbox);
    document.getElementById('lightboxPrevBtn')?.addEventListener('click', () => stepLightbox(-1));
    document.getElementById('lightboxNextBtn')?.addEventListener('click', () => stepLightbox(1));

    window.addEventListener('click', e => {
        if (e.target === document.getElementById('propertyModal')) closeModal();
        if (e.target === document.getElementById('kvkkModal')) closeKvkkModal();
        if (e.target === document.getElementById('lightboxModal')) closeLightbox();
    });

    // Klavye kısayolları (Escape ile kapatma, Ok tuşları ile galeri geçişi)
    document.addEventListener('keydown', e => {
        const lbOpen    = document.getElementById('lightboxModal')?.classList.contains('open');
        const kvkkOpen  = document.getElementById('kvkkModal')?.classList.contains('open');
        const propOpen  = document.getElementById('propertyModal')?.classList.contains('open');

        if (e.key === 'Escape') {
            if (lbOpen) closeLightbox();
            else if (kvkkOpen) closeKvkkModal();
            else if (propOpen) closeModal();
            else if (navLinks?.classList.contains('open')) {
                navLinks.classList.remove('open');
                mobileBtn?.setAttribute('aria-expanded', 'false');
            }
        } else if (lbOpen || propOpen) {
            if (e.key === 'ArrowLeft')  lbOpen ? stepLightbox(-1) : stepModalGallery(-1);
            if (e.key === 'ArrowRight') lbOpen ? stepLightbox(1)  : stepModalGallery(1);
        }
    });

    window.addEventListener('hashchange', checkHashForProperty);
    document.getElementById('contactForm')?.addEventListener('submit', handleContactFormSubmit);
});
