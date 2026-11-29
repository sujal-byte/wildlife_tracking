(function (window, document) {
    'use strict';

    const KEYS = {
        USER_PENDING: 'wildtrack_user_pending_v1',
        MODERATED_DEFAULTS: 'wildtrack_moderated_defaults_v1',
        APPROVED_RECORDS: 'wildtrack_approved_records_v1',
        NEXT_ID: 'wildtrack_next_id_v1',
        THROUGHPUT_DELTA: 'wildtrack_throughput_delta_v1'
    };

    const STATUS_MAP = {
        EN: { label: 'Endangered (EN)', badgeClass: 'bg-error-container text-on-error-container', dotClass: 'bg-error' },
        CR: { label: 'Critically Endangered (CR)', badgeClass: 'bg-error-container text-on-error-container', dotClass: 'bg-error animate-pulse' },
        VU: { label: 'Vulnerable (VU)', badgeClass: 'bg-surface-container-highest text-on-surface', dotClass: 'bg-secondary' },
        LC: { label: 'Least Concern (LC)', badgeClass: 'bg-primary-fixed text-primary', dotClass: 'bg-secondary' }
    };

    const DEFAULT_THUMBNAIL =
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
            '<rect width="64" height="64" rx="12" fill="#e5eeff"/>' +
            '<path d="M20 44c4-9 10-14 18-16-4 7-3 12 2 16-6 3-14 3-20 0z" fill="#1b4332" opacity="0.85"/>' +
            '<circle cx="24" cy="24" r="5" fill="#006c48" opacity="0.7"/>' +
            '</svg>'
        );

    function readJSON(key, fallback) {
        try {
            const raw = window.localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (err) {
            return fallback;
        }
    }

    function writeJSON(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            // Ignore storage quota or private mode failures gracefully
        }
    }

    function escapeHTML(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDisplayDate(isoDate) {
        if (!isoDate) return 'Today';
        const parts = isoDate.split('-');
        if (parts.length !== 3) return isoDate;
        const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        if (Number.isNaN(date.getTime())) return isoDate;
        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }

    function normalizeZoneKey(zoneText) {
        const lower = String(zoneText || '').toLowerCase();
        if (lower.includes('zone a')) return 'Zone A';
        if (lower.includes('zone b')) return 'Zone B';
        if (lower.includes('zone c')) return 'Zone C';
        if (lower.includes('zone d')) return 'Zone D';
        if (lower.includes('zone e')) return 'Zone E';
        return zoneText || 'Zone A';
    }

    function parseSpeciesInput(rawSpecies) {
        const clean = String(rawSpecies || '').trim();
        const match = clean.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
        if (match) {
            return { common: match[1].trim(), scientific: match[2].trim() };
        }
        return { common: clean || 'Unclassified Specimen', scientific: 'Taxon pending verification' };
    }

    function nextRecordId() {
        const current = readJSON(KEYS.NEXT_ID, 8947);
        writeJSON(KEYS.NEXT_ID, current + 1);
        return '#WT-' + current;
    }

    function addPendingSighting(payload) {
        const parsed = parseSpeciesInput(payload.speciesName);
        const categoryLabel = payload.category
            ? payload.category.charAt(0).toUpperCase() + payload.category.slice(1).toLowerCase()
            : 'Mammal';
        const roleLabels = {
            ranger: 'Ranger',
            citizen: 'Citizen',
            ecologist: 'Ecologist'
        };
        const record = {
            id: nextRecordId(),
            observerName: String(payload.observerName || '').trim() || 'Field Observer',
            observerRole: roleLabels[String(payload.observerRole || '').toLowerCase()] || payload.observerRole || 'Ranger',
            speciesName: parsed.common,
            scientificName: parsed.scientific,
            category: categoryLabel,
            status: String(payload.conservationStatus || 'VU').toUpperCase(),
            count: (payload.animalCount || '1') + ' observed',
            zone: String(payload.forestZone || '').trim() || 'Zone A — Core Reserve',
            zoneKey: normalizeZoneKey(payload.forestZone),
            dateISO: payload.sightingDate || new Date().toISOString().split('T')[0],
            displayDate: formatDisplayDate(payload.sightingDate),
            displayTime: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            notes: String(payload.observationNotes || '').trim() || 'Field observation submitted for taxonomic review.',
            attachmentName: payload.attachmentName || '',
            source: 'user'
        };

        const pending = readJSON(KEYS.USER_PENDING, []);
        pending.unshift(record);
        writeJSON(KEYS.USER_PENDING, pending);

        fetch('/api/sightings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(payload).toString()
        }).catch(function () { });
        return record;
    }

    function getUserPending() {
        return readJSON(KEYS.USER_PENDING, []);
    }

    function getModeratedDefaults() {
        return readJSON(KEYS.MODERATED_DEFAULTS, {});
    }

    function getApprovedRecords() {
        return readJSON(KEYS.APPROVED_RECORDS, []);
    }

    function getThroughputDelta() {
        return Number(readJSON(KEYS.THROUGHPUT_DELTA, 0)) || 0;
    }

    function moderateRecord(recordObj, action) {
        const id = recordObj && recordObj.id;
        if (!id) return;

        const pending = getUserPending();
        const isUserRecord = pending.some(function (item) { return item.id === id; });

        if (isUserRecord) {
            const remaining = pending.filter(function (item) { return item.id !== id; });
            writeJSON(KEYS.USER_PENDING, remaining);
        } else {
            const moderated = getModeratedDefaults();
            moderated[id] = action;
            writeJSON(KEYS.MODERATED_DEFAULTS, moderated);
        }

        if (action === 'approved') {
            const approved = getApprovedRecords();
            if (!approved.some(function (item) { return item.id === id; })) {
                approved.unshift(recordObj);
                writeJSON(KEYS.APPROVED_RECORDS, approved);
            }
            writeJSON(KEYS.THROUGHPUT_DELTA, getThroughputDelta() + 1);
        }

        fetch('/api/moderate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ id: id, action: action }).toString()
        }).catch(function () { });
    }

    function downloadCSV(filename, headers, rows) {
        const escapeCell = function (val) {
            const str = String(val == null ? '' : val).replace(/\s+/g, ' ').trim();
            return '"' + str.replace(/"/g, '""') + '"';
        };
        const lines = [headers.map(escapeCell).join(',')];
        rows.forEach(function (row) {
            lines.push(row.map(escapeCell).join(','));
        });
        const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    }

    function showBannerToast(message, isError) {
        let toast = document.getElementById('wildtrack-global-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'wildtrack-global-toast';
            toast.className = 'fixed bottom-6 right-6 z-50 hidden items-center gap-2.5 px-4 py-3 rounded-xl bg-inverse-surface text-inverse-on-surface shadow-xl font-body-sm text-body-sm';
            toast.innerHTML =
                '<span class="material-symbols-outlined text-[18px] text-secondary-fixed" id="wt-toast-icon">check_circle</span>' +
                '<span id="wt-toast-msg"></span>';
            document.body.appendChild(toast);
        }
        const icon = document.getElementById('wt-toast-icon');
        const msg = document.getElementById('wt-toast-msg');
        if (msg) msg.textContent = message;
        if (icon) {
            icon.textContent = isError ? 'info' : 'check_circle';
            icon.className = 'material-symbols-outlined text-[18px] ' + (isError ? 'text-error-container' : 'text-secondary-fixed');
        }
        toast.classList.remove('hidden');
        toast.classList.add('flex');
        window.clearTimeout(window.__wtGlobalToastTimer);
        window.__wtGlobalToastTimer = window.setTimeout(function () {
            toast.classList.add('hidden');
            toast.classList.remove('flex');
        }, 3000);
    }

    function initMobileNav() {
        const header = document.querySelector('header');
        if (!header || document.getElementById('wt-mobile-menu-btn')) return;

        const container = header.firstElementChild;
        if (!container) return;

        const currentPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
        const links = [
            { href: 'index.html', label: 'Home' },
            { href: 'report.html', label: 'Report Sighting' },
            { href: 'search.html', label: 'Search Records' },
            { href: 'admin.html', label: 'Admin Login' }
        ];

        const btn = document.createElement('button');
        btn.id = 'wt-mobile-menu-btn';
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Toggle navigation menu');
        btn.setAttribute('aria-expanded', 'false');
        btn.className = 'md:hidden inline-flex items-center justify-center p-2 rounded-lg text-on-surface hover:bg-surface-container transition-colors';
        btn.innerHTML = '<span class="material-symbols-outlined text-[22px]">menu</span>';

        const rightGroup = container.lastElementChild;
        if (rightGroup) {
            rightGroup.appendChild(btn);
        }

        const drawer = document.createElement('div');
        drawer.id = 'wt-mobile-menu';
        drawer.className = 'hidden md:hidden bg-surface-container-lowest border-t border-surface-container px-6 py-3 flex-col gap-1.5 shadow-md';

        links.forEach(function (item) {
            const a = document.createElement('a');
            a.href = item.href;
            const isActive = currentPage === item.href || (currentPage === '' && item.href === 'index.html');
            a.className = isActive
                ? 'block px-3 py-2 rounded-lg bg-primary-container text-on-primary font-semibold font-body-md text-body-md'
                : 'block px-3 py-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface font-body-md text-body-md transition-colors';
            a.textContent = item.label;
            drawer.appendChild(a);
        });

        header.appendChild(drawer);

        btn.addEventListener('click', function () {
            const isOpen = !drawer.classList.contains('hidden');
            if (isOpen) {
                drawer.classList.add('hidden');
                drawer.classList.remove('flex');
                btn.setAttribute('aria-expanded', 'false');
            } else {
                drawer.classList.remove('hidden');
                drawer.classList.add('flex');
                btn.setAttribute('aria-expanded', 'true');
            }
        });
    }

    document.addEventListener('DOMContentLoaded', initMobileNav);

    window.WildTrackStore = {
        STATUS_MAP: STATUS_MAP,
        DEFAULT_THUMBNAIL: DEFAULT_THUMBNAIL,
        escapeHTML: escapeHTML,
        normalizeZoneKey: normalizeZoneKey,
        addPendingSighting: addPendingSighting,
        getUserPending: getUserPending,
        getModeratedDefaults: getModeratedDefaults,
        getApprovedRecords: getApprovedRecords,
        getThroughputDelta: getThroughputDelta,
        moderateRecord: moderateRecord,
        downloadCSV: downloadCSV,
        showToast: showBannerToast
    };
})(window, document);
