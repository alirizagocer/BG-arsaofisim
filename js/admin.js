// ─── BG Arsa Ofisim — Yönetim Paneli (Supabase Auth + Gelişmiş Yönetim) ──────

let currentSession    = null;
let cachedProperties  = [];
let cachedMessages    = [];
let editingPropertyId = null;
let hasExtendedSchema = true;

// Fotoğraf listesi: [{ id, isExisting: bool, url?: string, file?: File, preview: string }]
let imageItems = [];
let draggedImageIndex = null;

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const MAX_IMAGE_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB

// ─── Oturum Doğrulama ve Token Yenileme ──────────────────────────────────────
function getStoredSession() {
    try {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

async function refreshSession(session) {
    if (!session || !session.refresh_token) return null;
    try {
        const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
            method: 'POST',
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ refresh_token: session.refresh_token })
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data.access_token) return null;

        const updated = {
            access_token:  data.access_token,
            refresh_token: data.refresh_token || session.refresh_token,
            expires_at:    data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
            user: {
                id:    data.user?.id || session.user?.id,
                email: data.user?.email || session.user?.email
            }
        };
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updated));
        return updated;
    } catch (_) {
        return null;
    }
}

async function verifyAdminSession() {
    sessionStorage.removeItem('adminLoggedIn');
    let session = getStoredSession();
    if (!session || !session.access_token) {
        window.location.replace('admin-login.html');
        return false;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (session.expires_at && session.expires_at - nowSec < 90) {
        session = await refreshSession(session);
        if (!session) {
            localStorage.removeItem(AUTH_STORAGE_KEY);
            window.location.replace('admin-login.html');
            return false;
        }
    }

    try {
        let res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/user`, {
            headers: {
                'apikey': BG_CONFIG.SUPABASE_ANON,
                'Authorization': 'Bearer ' + session.access_token
            }
        });

        if (res.status === 401) {
            session = await refreshSession(session);
            if (session) {
                res = await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/user`, {
                    headers: {
                        'apikey': BG_CONFIG.SUPABASE_ANON,
                        'Authorization': 'Bearer ' + session.access_token
                    }
                });
            }
        }

        if (!res.ok) {
            localStorage.removeItem(AUTH_STORAGE_KEY);
            window.location.replace('admin-login.html');
            return false;
        }

        const user = await res.json();
        currentSession = session;
        const emailEl = document.getElementById('adminUserEmail');
        if (emailEl && user.email) emailEl.textContent = user.email;
        document.body.classList.remove('auth-checking');
        return true;
    } catch (err) {
        console.error('Oturum doğrulama hatası:', err);
        window.location.replace('admin-login.html');
        return false;
    }
}

function getAuthHeaders(extra = {}) {
    const token = currentSession?.access_token || BG_CONFIG.SUPABASE_ANON;
    return {
        'apikey': BG_CONFIG.SUPABASE_ANON,
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...extra
    };
}

// ─── Supabase Veritabanı İşlemleri ───────────────────────────────────────────
async function sbGetProperties() {
    const res = await fetch(
        `${BG_CONFIG.SUPABASE_URL}/rest/v1/properties?select=*&order=created_at.desc`,
        { headers: getAuthHeaders() }
    );
    if (!res.ok) throw new Error('İlanlar okunamadı (HTTP ' + res.status + ')');
    const rows = await res.json();

    if (rows.length > 0 && !('category' in rows[0]) && !('is_published' in rows[0])) {
        hasExtendedSchema = false;
        document.getElementById('schemaWarningBanner').style.display = 'block';
    }
    return rows;
}

function stripExtendedFields(data) {
    return {
        title:    data.title,
        type:     data.type,
        price:    data.price,
        location: data.location,
        features: data.features,
        images:   data.images
    };
}

async function sbInsertProperty(data) {
    let res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/properties`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Prefer': 'return=representation' }),
        body: JSON.stringify(data)
    });

    if (!res.ok) {
        const errText = await res.text();
        if (errText.includes('PGRST204')) {
            hasExtendedSchema = false;
            document.getElementById('schemaWarningBanner').style.display = 'block';
            res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/properties`, {
                method: 'POST',
                headers: getAuthHeaders({ 'Prefer': 'return=representation' }),
                body: JSON.stringify(stripExtendedFields(data))
            });
            if (!res.ok) throw new Error('Ekleme hatası: ' + await res.text());
            return await res.json();
        }
        throw new Error('Ekleme hatası: ' + errText);
    }
    return await res.json();
}

async function sbUpdateProperty(id, data) {
    let res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/properties?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAuthHeaders({ 'Prefer': 'return=representation' }),
        body: JSON.stringify(data)
    });

    if (!res.ok) {
        const errText = await res.text();
        if (errText.includes('PGRST204')) {
            hasExtendedSchema = false;
            document.getElementById('schemaWarningBanner').style.display = 'block';
            res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/properties?id=eq.${encodeURIComponent(id)}`, {
                method: 'PATCH',
                headers: getAuthHeaders({ 'Prefer': 'return=representation' }),
                body: JSON.stringify(stripExtendedFields(data))
            });
            if (!res.ok) throw new Error('Güncelleme hatası: ' + await res.text());
            return await res.json();
        }
        throw new Error('Güncelleme hatası: ' + errText);
    }
    return await res.json();
}

async function sbDeleteProperty(id) {
    const res = await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/properties?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error('Silme hatası (HTTP ' + res.status + ')');
}

// ─── Cloudinary Güvenli Yükleme ──────────────────────────────────────────────
async function uploadSingleImage(file) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('upload_preset', BG_CONFIG.CLOUDINARY_UPLOAD_PRESET);
    if (BG_CONFIG.CLOUDINARY_FOLDER) {
        fd.append('folder', BG_CONFIG.CLOUDINARY_FOLDER);
    }

    const res = await fetch(
        `https://api.cloudinary.com/v1_1/${BG_CONFIG.CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: 'POST', body: fd }
    );
    const data = await res.json();
    if (!res.ok || !data.secure_url) {
        throw new Error(data.error?.message || 'Fotoğraf yüklenemedi.');
    }
    return data.secure_url;
}

// ─── Fotoğraf Yöneticisi (Tek Tek Silme + Sürükle-Bırak Sıralama) ────────────
function handleFilesAdded(fileList) {
    const errors = [];
    Array.from(fileList).forEach(file => {
        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
            errors.push(`"${file.name}" desteklenmeyen dosya türü (Sadece JPG, PNG, WEBP, AVIF).`);
            return;
        }
        if (file.size > MAX_IMAGE_SIZE_BYTES) {
            errors.push(`"${file.name}" 8 MB sınırını aşıyor.`);
            return;
        }
        if (imageItems.length >= 20) {
            errors.push('Bir ilana en fazla 20 fotoğraf eklenebilir.');
            return;
        }
        const preview = URL.createObjectURL(file);
        imageItems.push({
            id:         'new_' + Math.random().toString(36).slice(2),
            isExisting: false,
            file,
            preview
        });
    });

    if (errors.length > 0) {
        showFormError(errors.join(' '));
    }
    renderImageManager();
}

function renderImageManager() {
    const container = document.getElementById('imagePreview');
    if (imageItems.length === 0) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = imageItems.map((item, idx) => {
        const imgSrc = item.isExisting ? optimizeImageUrl(item.url, 300) : item.preview;
        return `
            <div class="img-manage-card" draggable="true" data-index="${idx}">
                ${idx === 0 ? '<span class="cover-badge">Kapak</span>' : ''}
                <button type="button" class="img-remove-btn" title="Fotoğrafı Kaldır" onclick="removeImageAt(${idx})">&times;</button>
                <img src="${escapeHtml(imgSrc)}" alt="İlan fotoğrafı ${idx + 1}">
                <div class="img-order-bar">
                    <button type="button" onclick="moveImage(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} aria-label="Sola taşı">◀</button>
                    <span>#${idx + 1}</span>
                    <button type="button" onclick="moveImage(${idx}, 1)" ${idx === imageItems.length - 1 ? 'disabled' : ''} aria-label="Sağa taşı">▶</button>
                </div>
            </div>
        `;
    }).join('');

    container.querySelectorAll('.img-manage-card').forEach(card => {
        card.addEventListener('dragstart', e => {
            draggedImageIndex = Number(card.dataset.index);
            card.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            draggedImageIndex = null;
        });
        card.addEventListener('dragover', e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        });
        card.addEventListener('drop', e => {
            e.preventDefault();
            const targetIndex = Number(card.dataset.index);
            if (draggedImageIndex === null || draggedImageIndex === targetIndex) return;
            const [moved] = imageItems.splice(draggedImageIndex, 1);
            imageItems.splice(targetIndex, 0, moved);
            draggedImageIndex = null;
            renderImageManager();
        });
    });
}

function removeImageAt(index) {
    const removed = imageItems[index];
    if (removed && !removed.isExisting && removed.preview) {
        URL.revokeObjectURL(removed.preview);
    }
    imageItems.splice(index, 1);
    renderImageManager();
}

function moveImage(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= imageItems.length) return;
    const [moved] = imageItems.splice(index, 1);
    imageItems.splice(target, 0, moved);
    renderImageManager();
}

function clearImageItems() {
    imageItems.forEach(item => {
        if (!item.isExisting && item.preview) URL.revokeObjectURL(item.preview);
    });
    imageItems = [];
    renderImageManager();
}

// ─── Form Sıfırlama, Doğrulama ve Kaydetme ───────────────────────────────────
function showFormError(msg) {
    const box = document.getElementById('formErrorBox');
    if (!msg) {
        box.style.display = 'none';
        box.textContent   = '';
        return;
    }
    box.textContent   = msg;
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function generateIlanNo() {
    const rnd = Math.floor(10000 + Math.random() * 90000);
    document.getElementById('f-ilan-no').value = `BG-${rnd}`;
}

function resetPropertyForm() {
    editingPropertyId = null;
    const form = document.getElementById('propertyForm');
    form.reset();
    document.getElementById('f-il').value        = 'İstanbul';
    document.getElementById('f-ilce').value      = 'Çatalca';
    document.getElementById('f-published').checked = true;
    document.getElementById('f-featured').checked  = false;
    document.getElementById('f-sold').checked      = false;

    document.getElementById('formPageTitle').textContent     = 'Yeni İlan Ekle';
    document.getElementById('propertySubmitBtn').textContent = 'İlanı Kaydet';
    document.getElementById('cancelEditBtn').style.display   = 'none';

    showFormError('');
    clearImageItems();
}

function startNewProperty() {
    resetPropertyForm();
    showSection('add-property');
}

function editProperty(id) {
    const property = cachedProperties.find(p => p.id === id);
    if (!property) return;

    resetPropertyForm();
    editingPropertyId = property.id;

    const form = document.getElementById('propertyForm');
    form.elements['title'].value       = property.title || '';
    form.elements['category'].value    = getPropertyCategory(property) || 'arsa';
    form.elements['type'].value        = property.type || 'satilik';
    form.elements['price'].value       = property.price || '';
    form.elements['ilan_no'].value     = property.ilan_no || '';
    form.elements['m2'].value          = property.m2 || '';
    form.elements['ada_parsel'].value  = property.ada_parsel || '';
    form.elements['imar_durumu'].value = property.imar_durumu || '';
    form.elements['tapu_durumu'].value = property.tapu_durumu || '';
    form.elements['il'].value          = property.il || 'İstanbul';
    form.elements['ilce'].value        = property.ilce || 'Çatalca';
    form.elements['location'].value    = property.location || '';
    form.elements['map_url'].value     = property.map_url || '';
    form.elements['description'].value = property.description || '';
    form.elements['features'].value    = property.features || '';

    document.getElementById('f-published').checked = property.is_published !== false;
    document.getElementById('f-featured').checked  = Boolean(property.is_featured);
    document.getElementById('f-sold').checked      = Boolean(property.is_sold);

    imageItems = (property.images || []).map((url, idx) => ({
        id:         `existing_${idx}`,
        isExisting: true,
        url,
        preview:    url
    }));
    renderImageManager();

    document.getElementById('formPageTitle').textContent     = `İlanı Düzenle (#${property.id})`;
    document.getElementById('propertySubmitBtn').textContent = 'Değişiklikleri Kaydet';
    document.getElementById('cancelEditBtn').style.display   = 'inline-block';

    showSection('add-property');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function handlePropertySubmit(event) {
    event.preventDefault();
    showFormError('');

    const form     = event.target;
    const title    = form.elements['title'].value.trim();
    const category = form.elements['category'].value;
    const type     = form.elements['type'].value;
    const price    = Number(form.elements['price'].value);
    const location = form.elements['location'].value.trim();
    const m2Raw    = form.elements['m2'].value.trim();
    const m2       = m2Raw ? Number(m2Raw) : null;

    // Kaydetmeden önce sıkı form doğrulaması
    if (title.length < 5) {
        showFormError('İlan başlığı en az 5 karakter olmalıdır.');
        form.elements['title'].focus();
        return;
    }
    if (!['satilik', 'kiralik'].includes(type)) {
        showFormError('Lütfen geçerli bir işlem tipi seçin.');
        return;
    }
    if (!Number.isFinite(price) || price <= 0) {
        showFormError('Lütfen 0\'dan büyük geçerli bir fiyat girin.');
        form.elements['price'].focus();
        return;
    }
    if (m2 !== null && (!Number.isFinite(m2) || m2 <= 0)) {
        showFormError('Metrekare (m²) değeri pozitif bir sayı olmalıdır.');
        form.elements['m2'].focus();
        return;
    }
    if (location.length < 3) {
        showFormError('Lütfen geçerli bir mahalle / konum bilgisi girin.');
        form.elements['location'].focus();
        return;
    }

    const submitBtn    = document.getElementById('propertySubmitBtn');
    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;

    try {
        // Sıralamayı koruyarak fotoğrafları hazırla
        const finalUrls = [];
        let uploadCount = 0;
        const newCount  = imageItems.filter(i => !i.isExisting).length;

        for (const item of imageItems) {
            if (item.isExisting) {
                finalUrls.push(item.url);
            } else {
                uploadCount++;
                submitBtn.textContent = `Fotoğraflar Yükleniyor (${uploadCount}/${newCount})...`;
                const uploadedUrl = await uploadSingleImage(item.file);
                finalUrls.push(uploadedUrl);
            }
        }

        submitBtn.textContent = 'Veritabanına Kaydediliyor...';

        let ilanNo = form.elements['ilan_no'].value.trim();
        if (!ilanNo && !editingPropertyId) {
            ilanNo = 'BG-' + Math.floor(10000 + Math.random() * 90000);
        }

        const payload = {
            title,
            category,
            type,
            price,
            ilan_no:      ilanNo || null,
            m2,
            ada_parsel:   form.elements['ada_parsel'].value.trim() || null,
            imar_durumu:  form.elements['imar_durumu'].value || null,
            tapu_durumu:  form.elements['tapu_durumu'].value || null,
            il:           form.elements['il'].value.trim() || 'İstanbul',
            ilce:         form.elements['ilce'].value.trim() || null,
            location,
            map_url:      form.elements['map_url'].value.trim() || null,
            description:  form.elements['description'].value.trim() || null,
            features:     form.elements['features'].value.trim() || null,
            is_published: document.getElementById('f-published').checked,
            is_featured:  document.getElementById('f-featured').checked,
            is_sold:      document.getElementById('f-sold').checked,
            images:       finalUrls
        };

        const wasEditing = editingPropertyId !== null;
        if (wasEditing) {
            await sbUpdateProperty(editingPropertyId, payload);
        } else {
            await sbInsertProperty(payload);
        }

        resetPropertyForm();
        await loadProperties();
        renderDashboard();

        alert(wasEditing ? 'İlan başarıyla güncellendi!' : 'Yeni ilan başarıyla eklendi!');
        showSection('property-list');
    } catch (err) {
        console.error(err);
        showFormError(err.message || 'Kaydetme sırasında beklenmeyen bir hata oluştu.');
    } finally {
        submitBtn.disabled = false;
        if (editingPropertyId === null) {
            submitBtn.textContent = 'İlanı Kaydet';
        } else {
            submitBtn.textContent = originalText;
        }
    }
}

// ─── Hızlı Durum Geçişleri (Satıldı / Öne Çıkan / Yayında) ───────────────────
async function quickToggleField(id, field) {
    const property = cachedProperties.find(p => p.id === id);
    if (!property) return;

    const currentVal = field === 'is_published'
        ? property.is_published !== false
        : Boolean(property[field]);
    const nextVal = !currentVal;

    try {
        await sbUpdateProperty(id, { [field]: nextVal });
        property[field] = nextVal;
        renderPropertyList();
        renderDashboard();
    } catch (err) {
        alert('Durum güncellenemedi: ' + err.message + '\n(supabase-setup.sql dosyasını çalıştırdığınızdan emin olun.)');
    }
}

// ─── İlanları Listele, Ara ve Filtrele ───────────────────────────────────────
async function loadProperties() {
    const container = document.getElementById('propertyListContainer');
    container.innerHTML = '<p style="color:#6B7280;padding:20px;">İlanlar yükleniyor...</p>';

    try {
        cachedProperties = await sbGetProperties();
        renderPropertyList();
    } catch (err) {
        container.innerHTML = `<p style="color:#DC2626;padding:20px;">Hata: ${escapeHtml(err.message)}</p>`;
    }
}

function renderPropertyList() {
    const container = document.getElementById('propertyListContainer');
    const query     = (document.getElementById('adminSearchInput')?.value || '').toLocaleLowerCase('tr-TR').trim();
    const catFilter = document.getElementById('adminCategoryFilter')?.value || '';
    const stFilter  = document.getElementById('adminStatusFilter')?.value || '';

    const filtered = cachedProperties.filter(p => {
        if (query) {
            const hay = `${p.title || ''} ${p.ilan_no || ''} ${p.location || ''} ${p.ada_parsel || ''} ${p.ilce || ''}`.toLocaleLowerCase('tr-TR');
            if (!hay.includes(query)) return false;
        }
        if (catFilter && getPropertyCategory(p) !== catFilter) return false;
        if (stFilter === 'published' && p.is_published === false) return false;
        if (stFilter === 'draft'     && p.is_published !== false) return false;
        if (stFilter === 'featured'  && !p.is_featured) return false;
        if (stFilter === 'sold'      && !p.is_sold) return false;
        return true;
    });

    if (filtered.length === 0) {
        container.innerHTML = '<p style="color:#6B7280;padding:24px;">Filtreye uygun ilan bulunamadı.</p>';
        return;
    }

    container.innerHTML = filtered.map(p => {
        const isPublished = p.is_published !== false;
        const thumbUrl    = (p.images && p.images.length > 0) ? optimizeImageUrl(p.images[0], 400) : '';
        const catLabel    = getCategoryLabel(p);

        return `
            <article class="property-card ${!isPublished ? 'is-unpublished' : ''}">
                <div class="property-image">
                    ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(p.title)}" loading="lazy">` : '🏞️'}
                    <div class="admin-card-badges">
                        <span class="pill-badge ${p.type === 'kiralik' ? 'pill-rent' : 'pill-sale'}">
                            ${p.type === 'kiralik' ? 'Kiralık' : 'Satılık'}
                        </span>
                        ${p.is_featured ? '<span class="pill-badge pill-featured">⭐ Öne Çıkan</span>' : ''}
                        ${p.is_sold ? '<span class="pill-badge pill-sold">SATILDI</span>' : ''}
                        ${!isPublished ? '<span class="pill-badge pill-draft">Gizli</span>' : ''}
                    </div>
                </div>
                <div class="property-info">
                    <h3>${escapeHtml(p.title)}</h3>
                    <p>📂 ${escapeHtml(catLabel)} ${p.ilan_no ? `• <strong>${escapeHtml(p.ilan_no)}</strong>` : ''}</p>
                    <p>📍 ${escapeHtml(p.location)}</p>
                    ${p.m2 ? `<p>📐 ${escapeHtml(p.m2)} m² ${p.imar_durumu ? '• ' + escapeHtml(p.imar_durumu) : ''}</p>` : ''}
                    <p class="admin-price">${escapeHtml(formatPrice(p.price, p.type))}</p>
                </div>
                <div class="quick-toggles">
                    <button type="button" class="toggle-chip ${p.is_featured ? 'active-featured' : ''}" onclick="quickToggleField(${Number(p.id)}, 'is_featured')">
                        ⭐ Öne Çıkar
                    </button>
                    <button type="button" class="toggle-chip ${p.is_sold ? 'active-sold' : ''}" onclick="quickToggleField(${Number(p.id)}, 'is_sold')">
                        🏷️ ${p.is_sold ? 'Satıldı' : 'Satışta'}
                    </button>
                    <button type="button" class="toggle-chip ${isPublished ? 'active-pub' : ''}" onclick="quickToggleField(${Number(p.id)}, 'is_published')">
                        👁️ ${isPublished ? 'Yayında' : 'Gizli'}
                    </button>
                </div>
                <div class="property-actions">
                    <button type="button" class="edit-btn" onclick="editProperty(${Number(p.id)})">✏️ Düzenle</button>
                    <button type="button" class="delete-btn" onclick="deleteProperty(${Number(p.id)})">🗑️ Sil</button>
                </div>
            </article>
        `;
    }).join('');
}

async function deleteProperty(id) {
    const prop = cachedProperties.find(p => p.id === id);
    const label = prop ? `"${prop.title}"` : `#${id}`;
    if (!confirm(`${label} ilanını kalıcı olarak silmek istediğinizden emin misiniz?`)) return;

    try {
        await sbDeleteProperty(id);
        if (editingPropertyId === id) resetPropertyForm();
        await loadProperties();
        renderDashboard();
    } catch (err) {
        alert('Silme hatası: ' + err.message);
    }
}

// ─── Dashboard ve Son Eklenenler ─────────────────────────────────────────────
function renderDashboard() {
    const total     = cachedProperties.length;
    const published = cachedProperties.filter(p => p.is_published !== false).length;
    const featured  = cachedProperties.filter(p => p.is_featured).length;
    const sold      = cachedProperties.filter(p => p.is_sold).length;
    const unreadMsg = cachedMessages.filter(m => !m.is_read).length;

    document.getElementById('dashboardStats').innerHTML = `
        <div class="stat-card">
            <div class="stat-number">${total}</div>
            <div class="stat-label">Toplam İlan</div>
        </div>
        <div class="stat-card">
            <div class="stat-number">${published}</div>
            <div class="stat-label">Yayındaki İlan</div>
        </div>
        <div class="stat-card">
            <div class="stat-number">${featured}</div>
            <div class="stat-label">Öne Çıkan</div>
        </div>
        <div class="stat-card">
            <div class="stat-number">${sold}</div>
            <div class="stat-label">Satıldı / Kiralandı</div>
        </div>
        <div class="stat-card">
            <div class="stat-number">${unreadMsg}</div>
            <div class="stat-label">Okunmamış Mesaj</div>
        </div>
    `;

    const recentWrap = document.getElementById('recentPropertiesContainer');
    const recent     = cachedProperties.slice(0, 6);

    if (recent.length === 0) {
        recentWrap.innerHTML = '<p style="color:#6B7280;padding:12px 0;">Henüz eklenmiş ilan bulunmuyor.</p>';
        return;
    }

    recentWrap.innerHTML = `
        <table class="recent-table">
            <thead>
                <tr>
                    <th>İlan Başlığı</th>
                    <th>Kategori</th>
                    <th>Konum</th>
                    <th>Fiyat</th>
                    <th>Durum</th>
                    <th>İşlem</th>
                </tr>
            </thead>
            <tbody>
                ${recent.map(p => `
                    <tr>
                        <td><strong>${escapeHtml(p.title)}</strong></td>
                        <td>${escapeHtml(getCategoryLabel(p))}</td>
                        <td>${escapeHtml(p.location)}</td>
                        <td>${escapeHtml(formatPrice(p.price, p.type))}</td>
                        <td>${p.is_sold ? '🔴 Satıldı' : (p.is_published === false ? '⚪ Gizli' : '🟢 Yayında')}</td>
                        <td>
                            <button type="button" class="text-btn" onclick="editProperty(${Number(p.id)})">Düzenle</button>
                        </td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

// ─── İletişim Mesajları Yönetimi ─────────────────────────────────────────────
async function loadMessages() {
    const container = document.getElementById('messagesContainer');
    try {
        const res = await fetch(
            `${BG_CONFIG.SUPABASE_URL}/rest/v1/contact_messages?select=*&order=created_at.desc`,
            { headers: getAuthHeaders() }
        );
        if (!res.ok) {
            container.innerHTML = '<p style="color:#6B7280;padding:16px;">Mesajlar tablosu henüz oluşturulmamış. Lütfen <code>supabase-setup.sql</code> dosyasını Supabase SQL Editor\'de çalıştırın.</p>';
            return;
        }
        cachedMessages = await res.json();
        updateUnreadBadge();
        renderMessages();
        renderDashboard();
    } catch (_) {
        container.innerHTML = '<p style="color:#6B7280;padding:16px;">Mesajlar yüklenemedi.</p>';
    }
}

function updateUnreadBadge() {
    const unread = cachedMessages.filter(m => !m.is_read).length;
    const badge  = document.getElementById('unreadBadge');
    if (unread > 0) {
        badge.textContent   = unread;
        badge.style.display = 'inline-block';
    } else {
        badge.style.display = 'none';
    }
}

function renderMessages() {
    const container = document.getElementById('messagesContainer');
    if (cachedMessages.length === 0) {
        container.innerHTML = '<p style="color:#6B7280;padding:20px;">Henüz iletişim formundan gelen mesaj yok.</p>';
        return;
    }

    container.innerHTML = cachedMessages.map(m => {
        const dateStr   = m.created_at ? new Date(m.created_at).toLocaleString('tr-TR') : '';
        const cleanPhone = String(m.phone || '').replace(/\D/g, '');
        const waPhone    = cleanPhone.startsWith('0') ? '90' + cleanPhone.slice(1) : (cleanPhone.startsWith('90') ? cleanPhone : '90' + cleanPhone);
        const waReplyUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(`Merhaba ${m.full_name || ''}, BG Arsa Ofisim'e gönderdiğiniz mesajınız için dönüş yapıyoruz.`)}`;

        return `
            <div class="message-card ${!m.is_read ? 'unread' : ''}">
                <div class="message-header">
                    <div>
                        <span class="message-sender">${escapeHtml(m.full_name)}</span>
                        ${m.subject ? `<span class="message-meta"> — ${escapeHtml(m.subject)}</span>` : ''}
                    </div>
                    <span class="message-meta">${escapeHtml(dateStr)}</span>
                </div>
                <div class="message-meta">
                    📞 <a href="tel:${escapeHtml(m.phone)}">${escapeHtml(m.phone)}</a>
                    ${m.email ? ` • ✉️ <a href="mailto:${escapeHtml(m.email)}">${escapeHtml(m.email)}</a>` : ''}
                </div>
                <div class="message-body">${escapeHtml(m.message)}</div>
                <div class="message-actions">
                    <a href="${escapeHtml(waReplyUrl)}" target="_blank" rel="noopener" class="msg-btn msg-btn-wa">💬 WhatsApp ile Yanıtla</a>
                    <button type="button" class="msg-btn" onclick="toggleMessageRead(${Number(m.id)}, ${!m.is_read})">
                        ${m.is_read ? '📩 Okunmadı İşaretle' : '✅ Okundu İşaretle'}
                    </button>
                    <button type="button" class="msg-btn msg-btn-del" onclick="deleteMessage(${Number(m.id)})">🗑️ Sil</button>
                </div>
            </div>
        `;
    }).join('');
}

async function toggleMessageRead(id, isRead) {
    try {
        await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/contact_messages?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: getAuthHeaders(),
            body: JSON.stringify({ is_read: isRead })
        });
        const msg = cachedMessages.find(m => m.id === id);
        if (msg) msg.is_read = isRead;
        updateUnreadBadge();
        renderMessages();
        renderDashboard();
    } catch (err) {
        alert('İşlem başarısız: ' + err.message);
    }
}

async function deleteMessage(id) {
    if (!confirm('Bu mesajı silmek istediğinize emin misiniz?')) return;
    try {
        await fetch(`${BG_CONFIG.SUPABASE_URL}/rest/v1/contact_messages?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        cachedMessages = cachedMessages.filter(m => m.id !== id);
        updateUnreadBadge();
        renderMessages();
        renderDashboard();
    } catch (err) {
        alert('Mesaj silinemedi: ' + err.message);
    }
}

// ─── Sekme Geçişi ve Güvenli Çıkış ──────────────────────────────────────────
function showSection(sectionId) {
    document.querySelectorAll('.section').forEach(s => { s.style.display = 'none'; });
    const sec = document.getElementById(sectionId);
    if (sec) sec.style.display = 'block';

    document.querySelectorAll('.sidebar-menu .menu-link').forEach(link => {
        link.classList.toggle('active', link.dataset.section === sectionId);
    });
}

async function logout() {
    if (!confirm('Yönetim panelinden çıkış yapmak istediğinize emin misiniz?')) return;

    try {
        if (currentSession?.access_token) {
            await fetch(`${BG_CONFIG.SUPABASE_URL}/auth/v1/logout`, {
                method: 'POST',
                headers: {
                    'apikey': BG_CONFIG.SUPABASE_ANON,
                    'Authorization': 'Bearer ' + currentSession.access_token
                }
            });
        }
    } catch (_) {
        // Ağ hatası olsa bile yerel oturumu sil
    } finally {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        sessionStorage.removeItem('adminLoggedIn');
        window.location.replace('admin-login.html');
    }
}

// ─── Başlatma ────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    const ok = await verifyAdminSession();
    if (!ok) return;

    const form = document.getElementById('propertyForm');
    form.addEventListener('submit', handlePropertySubmit);

    const fileInput = document.getElementById('f-images');
    fileInput.addEventListener('change', e => {
        if (e.target.files?.length) {
            handleFilesAdded(e.target.files);
            fileInput.value = '';
        }
    });

    const dropZone = document.getElementById('fileDropZone');
    dropZone.addEventListener('dragover', e => {
        e.preventDefault();
        dropZone.classList.add('drag-active');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-active'));
    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('drag-active');
        if (e.dataTransfer?.files?.length) {
            handleFilesAdded(e.dataTransfer.files);
        }
    });

    showSection('dashboard');
    await loadProperties();
    await loadMessages();
    renderDashboard();
});
