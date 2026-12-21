// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getLocation, fetchWeather, getCachedWeather, isWeatherDataFresh, getCitySuggestions, getCanonicalPlace, pickTopSuggestion, isSamePlaceText, pickSearchedCity, findSearchedCity, getStoredPlace } from './weather-api.js';
import i18next from '../common/i18n.js';

const geoMock = vi.fn();

Object.defineProperty(window.navigator, 'geolocation', {
    value: { getCurrentPosition: geoMock },
    configurable: true,
});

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

beforeEach(() => {
    localStorage.removeItem('LocationInfo');
    localStorage.removeItem('WeatherInfo');
    geoMock.mockReset();
    vi.stubGlobal('fetch', vi.fn());
});

describe('getLocation', () => {
    it('returns the cached location when it is less than 24 hours old', async () => {
        const cached = { city: 'Athens', country: 'Greece', timestamp: Date.now() };
        localStorage.setItem('LocationInfo', JSON.stringify(cached));

        const result = await getLocation();

        expect(result).toEqual(cached);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('fetches fresh data via geolocation + reverse geocoding when there is no cache', async () => {
        geoMock.mockImplementation((resolve) => resolve({ coords: { latitude: 37.98, longitude: 23.72 } }));
        global.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({ country_name: 'Greece', country: 'GR', city: 'Athens' }),
        });

        const result = await getLocation();

        expect(global.fetch).toHaveBeenCalledWith('/api/Reverse_Location?lat=37.98&lon=23.72', expect.anything());
        expect(result.city).toBe('Athens');
        expect(result.latitude).toBe(37.98);
        expect(JSON.parse(localStorage.getItem('LocationInfo')).city).toBe('Athens');
    });

    it('rounds the position to about 1 km before it leaves the browser, and keeps only the rounded one', async () => {
        geoMock.mockImplementation((resolve) => resolve({ coords: { latitude: 37.983812, longitude: 23.727539 } }));
        global.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({ country_name: 'Greece', country: 'GR', city: 'Athens' }),
        });

        const result = await getLocation();

        expect(global.fetch).toHaveBeenCalledWith('/api/Reverse_Location?lat=37.98&lon=23.73', expect.anything());
        expect(result).toMatchObject({ latitude: 37.98, longitude: 23.73 });
    });

    it('throws a friendly message when the user denies geolocation permission', async () => {
        geoMock.mockImplementation((resolve, reject) =>
            reject({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })
        );

        await expect(getLocation()).rejects.toThrow(/denied the request for Geolocation/);
    });

    it('throws a friendly message when geolocation times out', async () => {
        geoMock.mockImplementation((resolve, reject) =>
            reject({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })
        );

        await expect(getLocation()).rejects.toThrow(/timed out/);
    });
});

describe('city suggestions', () => {
    const thessaloniki = { id: 734077, name: 'Thessaloniki', region: 'Central Macedonia', country: 'Greece', countryCode: 'GR', latitude: 40.64, longitude: 22.93 };

    afterEach(async () => {
        await i18next.changeLanguage('en');
    });

    it('does not ask the server for fewer than 3 letters', async () => {
        expect(await getCitySuggestions(' Th ')).toEqual([]);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('asks for the trimmed text in the site language, and reuses the answer for the same text in any letter case', async () => {
        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [thessaloniki] }) });

        expect(await getCitySuggestions(' Thess ')).toEqual([thessaloniki]);
        expect(await getCitySuggestions('THESS')).toEqual([thessaloniki]);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(global.fetch.mock.calls[0][0]).toBe('/api/Suggest_Location?q=Thess&lang=en');
    });

    it('keeps the answers of each language apart', async () => {
        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [] }) });
        await getCitySuggestions('Lari');
        await i18next.changeLanguage('el');
        await getCitySuggestions('Lari');

        expect(global.fetch.mock.calls.map((call) => call[0])).toEqual(['/api/Suggest_Location?q=Lari&lang=en', '/api/Suggest_Location?q=Lari&lang=el']);
    });

    it('throws on a server error, without remembering it', async () => {
        global.fetch.mockResolvedValue({ ok: false, status: 429 });
        await expect(getCitySuggestions('Patr')).rejects.toThrow();

        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [] }) });
        expect(await getCitySuggestions('Patr')).toEqual([]);
    });

    it('uses an English suggestion as it is, and looks a suggestion in another language up by its id', async () => {
        expect(await getCanonicalPlace(thessaloniki)).toBe(thessaloniki);
        expect(global.fetch).not.toHaveBeenCalled();

        await i18next.changeLanguage('el');
        global.fetch.mockResolvedValue({ ok: true, json: async () => thessaloniki });
        expect(await getCanonicalPlace({ ...thessaloniki, name: 'Θεσσαλονίκη' })).toEqual(thessaloniki);
        expect(global.fetch.mock.calls[0][0]).toBe('/api/Place_Location?id=734077');
    });
});

describe('picking the suggestion to show', () => {
    const georgios = { id: 1, name: 'Agios Georgios', region: 'Crete', country: 'Greece' };
    const georgiosNorth = { id: 2, name: 'Agios Georgios', region: 'Central Macedonia', country: 'Greece' };
    const thessaloniki = { id: 3, name: 'Θεσσαλονίκη', region: 'Κεντρική Μακεδονία', country: 'Ελλάδα' };
    const noRegion = { id: 4, name: 'Agios Nikolaos', region: '', country: 'Cyprus' };

    it('shows nothing for fewer than 3 letters', () => {
        expect(pickTopSuggestion([georgios], 'Ag', '', '')).toBeNull();
    });

    it('takes the first suggestion that starts with the typed city, ignoring letter case and accents', () => {
        expect(pickTopSuggestion([georgios, georgiosNorth], 'agios g', '', '')).toBe(georgios);
        expect(pickTopSuggestion([thessaloniki], 'θεσσαλονικ', '', '')).toBe(thessaloniki);
    });

    it('lets a typed region or country choose another suggestion, and shows nothing when none fits', () => {
        expect(pickTopSuggestion([georgios, georgiosNorth], 'Agios', 'cent', '')).toBe(georgiosNorth);
        expect(pickTopSuggestion([georgios, georgiosNorth], 'Agios', '', 'gre')).toBe(georgios);
        expect(pickTopSuggestion([georgios, georgiosNorth], 'Agios', 'Attica', '')).toBeNull();
        expect(pickTopSuggestion([noRegion], 'Agios', 'Paphos', '')).toBeNull();
    });

    it('skips a suggestion whose name does not start with the typed text (matched on another name)', () => {
        expect(pickTopSuggestion([georgios], 'Saint', '', '')).toBeNull();
    });

    it('recognises the accepted suggestion while the boxes still hold it, in any letter case or spacing', () => {
        expect(isSamePlaceText(georgios, 'agios georgios ', 'CRETE', 'Greece')).toBe(true);
        expect(isSamePlaceText(noRegion, 'Agios Nikolaos', '', 'Cyprus')).toBe(true);
        expect(isSamePlaceText(georgios, 'Agios Georgios', '', 'Greece')).toBe(false);
        expect(isSamePlaceText(null, 'Agios Georgios', 'Crete', 'Greece')).toBe(false);
    });
});

describe('the Enter search', () => {
    const georgiosCrete = { id: 11, name: 'Agios Georgios', region: 'Crete', country: 'Greece', countryCode: 'GR', latitude: 35.1, longitude: 25.4 };
    const georgiosNorth = { id: 12, name: 'Agios Georgios', region: 'Central Macedonia', country: 'Greece', countryCode: 'GR', latitude: 40.6, longitude: 22.2 };
    const georgiosCyprus = { id: 13, name: 'Agios Georgios', region: 'Paphos', country: 'Cyprus', countryCode: 'CY', latitude: 34.9, longitude: 32.3 };
    const georgiosLonger = { id: 14, name: 'Agios Georgios Nilias', region: 'Thessaly', country: 'Greece', countryCode: 'GR', latitude: 39.3, longitude: 22.1 };

    afterEach(async () => {
        await i18next.changeLanguage('en');
    });

    it('needs the exact name, so a longer name or the start of one is not taken', () => {
        expect(pickSearchedCity([georgiosLonger, georgiosCrete], 'agios georgios', '', '')).toBe(georgiosCrete);
        expect(pickSearchedCity([georgiosLonger], 'Agios Georg', '', '')).toBeNull();
    });

    it('lets a typed region, country or country code choose between places with the same name', () => {
        const all = [georgiosCrete, georgiosNorth, georgiosCyprus];
        expect(pickSearchedCity(all, 'Agios Georgios', 'central', '')).toBe(georgiosNorth);
        expect(pickSearchedCity(all, 'Agios Georgios', '', 'Cyp')).toBe(georgiosCyprus);
        expect(pickSearchedCity(all, 'Agios Georgios', '', 'cy')).toBe(georgiosCyprus);
        expect(pickSearchedCity(all, 'Agios Georgios', 'Attica', '')).toBeNull();
    });

    it('asks the suggestion endpoint, also for a 2-letter name, and returns the matching place', async () => {
        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [georgiosCrete, georgiosNorth] }) });
        expect(await findSearchedCity('Agios Georgios', 'Greece', 'Central Macedonia')).toBe(georgiosNorth);
        expect(global.fetch.mock.calls[0][0]).toBe('/api/Suggest_Location?q=Agios%20Georgios&lang=en');

        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [{ ...georgiosCrete, name: 'Ii' }] }) });
        expect((await findSearchedCity('Ii')).name).toBe('Ii');
    });

    it('throws "city not found" when nothing matches, and passes a server error on', async () => {
        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ suggestions: [] }) });
        await expect(findSearchedCity('Nowhereville')).rejects.toThrow(/City not found/);

        global.fetch.mockResolvedValue({ ok: false, status: 503 });
        await expect(findSearchedCity('Downtown')).rejects.toThrow(/503/);
    });

    it('turns a suggestion into a stored place, in English, with an empty region when there is none', async () => {
        expect(await getStoredPlace(georgiosCyprus)).toEqual({ city: 'Agios Georgios', country: 'Cyprus', countryCode: 'CY', region: 'Paphos', latitude: 34.9, longitude: 32.3 });
        expect((await getStoredPlace({ ...georgiosCyprus, region: undefined })).region).toBe('');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('stores the English names of a Greek suggestion, and keeps the shown names if they cannot be fetched', async () => {
        await i18next.changeLanguage('el');
        const greek = { ...georgiosNorth, name: 'Άγιος Γεώργιος', region: 'Κεντρική Μακεδονία', country: 'Ελλάδα' };

        global.fetch.mockResolvedValue({ ok: true, json: async () => georgiosNorth });
        expect((await getStoredPlace(greek)).city).toBe('Agios Georgios');

        global.fetch.mockResolvedValue({ ok: false, status: 500 });
        expect((await getStoredPlace(greek)).city).toBe('Άγιος Γεώργιος');
    });
});

describe('fetchWeather', () => {
    const locationInfo = { latitude: 37.98, longitude: 23.72, city: 'Athens', country: 'Greece' };

    it('fetches weather data, caches it, and returns it on success', async () => {
        global.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({ current: { temperature: 20 }, hourly: {}, daily: {} }),
        });

        const result = await fetchWeather(locationInfo);

        expect(global.fetch).toHaveBeenCalledWith('/api/weather?lat=37.98&lon=23.72', expect.anything());
        expect(result.current.temperature).toBe(20);
        expect(result.city).toBe('Athens');
        expect(JSON.parse(localStorage.getItem('WeatherInfo')).city).toBe('Athens');
    });

    it('throws when the response is not ok', async () => {
        global.fetch.mockResolvedValue({ ok: false, status: 500 });
        await expect(fetchWeather(locationInfo)).rejects.toThrow();
    });

    it('asks for the weather with a GET and coordinates rounded to about 1 km', async () => {
        global.fetch.mockResolvedValue({ ok: true, json: async () => ({ current: {}, hourly: {}, daily: {} }) });

        await fetchWeather({ ...locationInfo, latitude: 37.983812, longitude: '23.727539' });

        const [url, options] = global.fetch.mock.calls[0];
        expect(url).toBe('/api/weather?lat=37.98&lon=23.73');
        expect(options.method).toBeUndefined();
    });
});

describe('getCachedWeather / isWeatherDataFresh', () => {
    it('returns null when there is no cached weather', () => {
        expect(getCachedWeather({ city: 'Athens', country: 'Greece' })).toBeNull();
    });

    it('returns the cached weather when fresh and the city matches', () => {
        const cached = { city: 'Athens', country: 'Greece', time: Date.now(), current: {} };
        localStorage.setItem('WeatherInfo', JSON.stringify(cached));

        expect(isWeatherDataFresh()).toBe(true);
        expect(getCachedWeather({ city: 'Athens', country: 'Greece' })).toEqual(cached);
    });

    it('returns null when the cached weather is for a different city', () => {
        const cached = { city: 'Athens', country: 'Greece', time: Date.now(), current: {} };
        localStorage.setItem('WeatherInfo', JSON.stringify(cached));

        expect(getCachedWeather({ city: 'Thessaloniki', country: 'Greece' })).toBeNull();
    });

    it('reports stale weather data as not fresh', () => {
        const staleTime = Date.now() - 2 * 60 * 60 * 1000; // 2 hours ago
        localStorage.setItem('WeatherInfo', JSON.stringify({ city: 'Athens', country: 'Greece', time: staleTime }));

        expect(isWeatherDataFresh()).toBe(false);
    });
});
