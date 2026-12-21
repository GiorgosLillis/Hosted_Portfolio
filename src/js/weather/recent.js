import { isSameLocation } from './location-match.js';
import { getCookie } from '../common/getcookie.js';
import { fetchWithTimeout } from '../common/fetchWithTimeout.js';
import { showToast } from '../common/toast.js';
import i18next from '../common/i18n.js';

// A logged-out browser keeps its own history. A logged-in one shows the account's
const LOCAL_RECENT_KEY = 'recentCities';
const ACCOUNT_RECENT_KEY = 'accountRecentCities';
const MAX_CITIES = 10;
const isLoggedIn = () => getCookie('session-active') === 'true';
const storageKey = () => (isLoggedIn() ? ACCOUNT_RECENT_KEY : LOCAL_RECENT_KEY);

function readList(key) {
    try {
        const list = JSON.parse(localStorage.getItem(key));
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

function writeList(key, list) {
    try {
        localStorage.setItem(key, JSON.stringify(list));
    } catch (error) {
        console.error('Failed to save recent cities:', error);
    }
}

// Server rows carry the time as a date string and an empty region as null, the page keeps the local history's shape
const toRecent = ({ name, country, countryCode, region, latitude, longitude, searchedAt }) =>
    ({ name, country, countryCode: countryCode || undefined, region: region || undefined, latitude, longitude, searchedAt: new Date(searchedAt).getTime() });

export function loadRecents() {
    return readList(storageKey());
}

// The account's history from the server
export async function fetchAccountRecents() {
    if (!isLoggedIn()) {
        return null;
    }
    try {
        const res = await fetchWithTimeout('/api/history');
        if (!res.ok) {
            return null;
        }
        const { list } = await res.json();
        const recents = list.map(toRecent);
        writeList(ACCOUNT_RECENT_KEY, recents);
        return recents;
    } catch (error) {
        console.error('Could not load the search history:', error);
        return null;
    }
}

// Newest first, deduped by place (a city searched in another language counts as the same), capped at MAX_CITIES. Returns the updated list.
// Logged in, the search is also saved to the account in the background. A failed save only costs that one entry, so it is just logged.
export function addRecents({ city, country, countryCode, region, latitude, longitude }) {
    const sameCity = (entry) => isSameLocation(entry, { city, country, latitude, longitude });
    const key = storageKey();

    const updated = [
        { name: city, country, countryCode, region, latitude, longitude, searchedAt: Date.now() },
        ...readList(key).filter(entry => !sameCity(entry)),
    ].slice(0, MAX_CITIES);
    writeList(key, updated);

    if (key === ACCOUNT_RECENT_KEY) {
        fetchWithTimeout('/api/history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ place: { name: city, country, countryCode, region, latitude, longitude } }),
        })
            .then((res) => {
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }
            })
            .catch((error) => console.error('Could not save the search to the account:', error));
    }
    return updated;
}

// Logged in, the account's history is deleted too. If that fails it would come back on the next visit, so the user is told.
export function clearRecents() {
    const key = storageKey();
    try {
        localStorage.removeItem(key);
    } catch (error) {
        console.error('Failed to clear recent cities:', error);
    }

    if (key === ACCOUNT_RECENT_KEY) {
        fetchWithTimeout('/api/history', { method: 'DELETE' })
            .then((res) => {
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }
            })
            .catch((error) => {
                console.error('Could not clear the account search history:', error);
                showToast(i18next.t('fc-recent-clear-failed'), 'danger');
            });
    }
    return [];
}
