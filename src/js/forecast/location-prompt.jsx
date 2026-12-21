import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorMessage } from './functions.jsx';
import { applyTheme, clearTheme, getSavedTheme, getSystemPreferredTheme } from '../common/theme.js';
import { getLocationPermission } from '../weather/weather-api.js';

// Tracks whether this site's location permission is blocked, live, so unblocking it in the browser settings is noticed without a reload
function useLocationBlocked() {
    const [blocked, setBlocked] = useState(false);

    useEffect(() => {
        let status = null;
        let cancelled = false;
        const update = () => setBlocked(status.state === 'denied');
        getLocationPermission().then((permission) => {
            if (cancelled || !permission) return;
            status = permission;
            update();
            status.addEventListener('change', update);
        });
        return () => {
            cancelled = true;
            status?.removeEventListener('change', update);
        };
    }, []);

    return blocked;
}

// The browser asks for location permission itself when the location button is pressed.
export default function LocationPrompt({ error, onSearch }) {
    const { t } = useTranslation();
    const permissionBlocked = useLocationBlocked();

    const blocked = permissionBlocked || error === t('geo-denied');

    useEffect(() => {
        applyTheme(getSavedTheme() || getSystemPreferredTheme());
        document.body.classList.add('location-prompt-open');
        return () => {
            clearTheme();
            document.body.classList.remove('location-prompt-open');
        };
    }, []);

    return (
        <div id="main-content" className="flex-grow-1 d-flex align-items-center justify-content-center px-3 py-5">
            <section className="location-prompt text-center p-4 p-md-5 col-12 col-md-8 col-lg-6">
                {/* The blocked text below already says what the "denied" error would */}
                {error && !(blocked && error === t('geo-denied')) && <ErrorMessage error={error} />}
                <h1 className="fs-2 mb-4">{t('fc-search-title')}</h1>
                <button type="button" className="btn btn-lg btn-lighten border border-2 border-white mb-3" onClick={onSearch}>
                    <i className="bi bi-search me-2" aria-hidden="true"></i>
                    {t('fc-search-city')}
                </button>
                <p className="fs-5 mb-0">{t(blocked ? 'fc-location-blocked' : 'fc-location-hint')}</p>
            </section>
        </div>
    );
}
