// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../common/fetchWithTimeout.js', () => ({
    fetchWithTimeout: vi.fn(),
}));

vi.mock('../common/toast.js', () => ({
    showToast: vi.fn(),
}));

// Node's global localStorage shadows jsdom's and is missing removeItem/clear - replace it
function createMemoryStorage() {
    let store = {};
    return {
        getItem: (key) => (key in store ? store[key] : null),
        setItem: (key, value) => { store[key] = String(value); },
        removeItem: (key) => { delete store[key]; },
        clear: () => { store = {}; },
    };
}

Object.defineProperty(globalThis, 'localStorage', {
    value: createMemoryStorage(),
    configurable: true,
});

const { fetchWithTimeout } = await import('../common/fetchWithTimeout.js');
const { showToast } = await import('../common/toast.js');
const { loadRecents, addRecents, clearRecents, fetchAccountRecents } = await import('./recent.js');

const athens = { city: 'Athens', country: 'Greece', countryCode: 'GR', region: 'Attica', latitude: 37.98, longitude: 23.72 };
const patras = { city: 'Patras', country: 'Greece', region: 'Western Greece', latitude: 38.25, longitude: 21.73 };

const logIn = () => { document.cookie = 'session-active=true; path=/'; };
const logOut = () => { document.cookie = 'session-active=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; };
const stored = (key) => JSON.parse(localStorage.getItem(key));
// Lets the background request of addRecents / clearRecents finish
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    localStorage.clear();
    logOut();
    vi.clearAllMocks();
    fetchWithTimeout.mockResolvedValue({ ok: true, json: async () => ({ list: [] }) });
});

describe('logged out', () => {
    it('keeps the history in this browser only, newest first, one entry per place, at most 10', async () => {
        const towns = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        const places = [athens, patras, ...towns.map((n) => ({ ...athens, city: `Town ${n}`, latitude: n, longitude: n }))];
        places.forEach((place) => addRecents(place));
        addRecents({ ...patras, city: 'Πάτρα' }); // same place, other language

        // 11 places were searched, so the oldest (Athens) is gone
        const list = loadRecents();
        expect(list.map((entry) => entry.name)).toEqual(['Πάτρα', ...[...towns].reverse().map((n) => `Town ${n}`)]);
        expect(stored('recentCities')).toEqual(list);
        expect(localStorage.getItem('accountRecentCities')).toBeNull();
        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    it('clears only this browser, and never asks the server', async () => {
        addRecents(athens);
        expect(clearRecents()).toEqual([]);
        await settle();
        expect(loadRecents()).toEqual([]);
        expect(fetchWithTimeout).not.toHaveBeenCalled();
        expect(await fetchAccountRecents()).toBeNull();
    });
});

describe('logged in', () => {
    beforeEach(logIn);

    it('shows the account history instead of the browser one, never mixing the two', () => {
        localStorage.setItem('recentCities', JSON.stringify([{ name: 'Local only' }]));
        localStorage.setItem('accountRecentCities', JSON.stringify([{ name: 'From the account' }]));
        expect(loadRecents()).toEqual([{ name: 'From the account' }]);
    });

    it('saves each search to the account in the background, with the place in the shape the server checks', async () => {
        const list = addRecents(athens);
        await settle();

        expect(list[0]).toMatchObject({ name: 'Athens', countryCode: 'GR' });
        expect(stored('accountRecentCities')).toEqual(list);
        expect(localStorage.getItem('recentCities')).toBeNull();
        const [url, options] = fetchWithTimeout.mock.calls[0];
        expect(url).toBe('/api/history');
        expect(options.method).toBe('POST');
        expect(JSON.parse(options.body)).toEqual({ place: { name: 'Athens', country: 'Greece', countryCode: 'GR', region: 'Attica', latitude: 37.98, longitude: 23.72 } });
    });

    it('keeps the search on screen when saving it fails, and only logs that', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchWithTimeout.mockResolvedValue({ ok: false, status: 500 });

        expect(addRecents(athens)).toHaveLength(1);
        await settle();

        expect(consoleError).toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it('loads the account history in the local shape and caches it', async () => {
        fetchWithTimeout.mockResolvedValue({
            ok: true,
            json: async () => ({ list: [{ id: 3, name: 'Athens', country: 'Greece', countryCode: 'GR', region: null, latitude: '37.98', longitude: '23.72', searchedAt: '2026-12-14T10:00:00.000Z' }] }),
        });

        const list = await fetchAccountRecents();

        expect(fetchWithTimeout).toHaveBeenCalledWith('/api/history');
        expect(list).toEqual([{ name: 'Athens', country: 'Greece', countryCode: 'GR', region: undefined, latitude: '37.98', longitude: '23.72', searchedAt: Date.parse('2026-12-14T10:00:00.000Z') }]);
        expect(stored('accountRecentCities')).toEqual(JSON.parse(JSON.stringify(list)));
    });

    it('keeps the cached copy when the account history cannot be loaded', async () => {
        localStorage.setItem('accountRecentCities', JSON.stringify([{ name: 'Cached' }]));
        fetchWithTimeout.mockResolvedValue({ ok: false, status: 503 });

        expect(await fetchAccountRecents()).toBeNull();
        expect(loadRecents()).toEqual([{ name: 'Cached' }]);
    });

    it('clears the account history on the server too, and tells the user when that fails', async () => {
        addRecents(athens);
        await settle();
        fetchWithTimeout.mockClear();

        expect(clearRecents()).toEqual([]);
        await settle();
        expect(fetchWithTimeout).toHaveBeenCalledWith('/api/history', { method: 'DELETE' });
        expect(loadRecents()).toEqual([]);
        expect(showToast).not.toHaveBeenCalled();

        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchWithTimeout.mockResolvedValue({ ok: false, status: 500 });
        clearRecents();
        await settle();
        expect(showToast).toHaveBeenCalledWith(expect.any(String), 'danger');
        consoleError.mockRestore();
    });
});
