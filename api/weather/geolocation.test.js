import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMockReq, createMockRes } from '../testUtils/mockReqRes.js';

// The real enforceRateLimits stays, it runs on the mocked rateLimiter below
vi.mock('../lib/http.js', async (importOriginal) => ({
    ...(await importOriginal()),
    sendStatus: (res, status, code, message, extra = {}) => res.status(status).json({ success: status < 400, code, message, ...extra }),
    setCorsHeaders: vi.fn(),
    getClientIp: vi.fn((req) => req.headers['x-forwarded-for'] || req.socket.remoteAddress),
    fetchWithTimeout: vi.fn((url, timeoutMs, options) => global.fetch(url, options)),
}));

vi.mock('../lib/rateLimiter.js', () => ({
    rateLimiter: vi.fn().mockResolvedValue({ allowed: true, ttl: 0 }),
}));

const { rateLimiter } = await import('../lib/rateLimiter.js');
const geolocationHandler = (await import('./geolocation.js')).default;

function stubFetchSuccess(data) {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => data });
}

beforeEach(() => {
    vi.clearAllMocks();
    rateLimiter.mockResolvedValue({ allowed: true, ttl: 0 });
});

describe('geolocation handler', () => {
    it('responds to OPTIONS preflight with 204', async () => {
        const req = createMockReq({ method: 'OPTIONS' });
        const res = createMockRes();
        await geolocationHandler(req, res);
        expect(res.status).toHaveBeenCalledWith(204);
    });

    it('rejects an unknown or missing action with 400, including the removed Nominatim name search', async () => {
        for (const query of [{}, { action: 'forward' }]) {
            const res = createMockRes();
            await geolocationHandler(createMockReq({ body: { city: 'Athens' }, query }), res);
            expect(res.status, JSON.stringify(query)).toHaveBeenCalledWith(400);
        }
    });

    describe('reverse action', () => {
        const mockOsmResult = {
            address: {
                country: 'Greece',
                country_code: 'gr',
                city: 'Athens',
            },
        };

        beforeEach(() => {
            stubFetchSuccess(mockOsmResult);
        });

        it('rejects when rate limited with 429', async () => {
            rateLimiter.mockResolvedValueOnce({ allowed: false, ttl: 30 });
            const req = createMockReq({ body: { lat: 37.9, lon: 23.7 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(res.status).toHaveBeenCalledWith(429);
        });

        it('rejects an invalid latitude with 400', async () => {
            const req = createMockReq({ body: { lat: 999, lon: 23.7 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });

        it('rejects an invalid longitude with 400', async () => {
            const req = createMockReq({ body: { lat: 37.9, lon: -999 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(res.status).toHaveBeenCalledWith(400);
        });

        it('returns formatted location data on a successful lookup', async () => {
            const req = createMockReq({ body: { lat: 11.1, lon: 21.1 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);

            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                country_name: 'Greece',
                country: 'GR',
                city: 'Athens',
            });
        });

        it('reads the position from a GET query and sends Nominatim only a position rounded to about 1 km', async () => {
            const req = createMockReq({ method: 'GET', query: { action: 'reverse', lat: '37.983812', lon: '23.727539' } });
            const res = createMockRes();
            await geolocationHandler(req, res);

            expect(res.status).toHaveBeenCalledWith(200);
            const [url] = global.fetch.mock.calls[0];
            expect(url).toContain('lat=37.98&lon=23.73');
            expect(url).not.toContain('37.983812');
        });

        it('returns the plain place name when Nominatim reports a whole municipality as the city', async () => {
            stubFetchSuccess({
                address: {
                    city: 'Municipal Unit of Tripoli',
                    city_district: 'Tripoli Community',
                    county: 'Arcadia Regional Unit',
                    country: 'Greece',
                    country_code: 'gr',
                },
            });
            const req = createMockReq({ body: { lat: 11.2, lon: 21.2 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);

            expect(res.json).toHaveBeenCalledWith({ country_name: 'Greece', country: 'GR', city: 'Tripoli' });
        });

        it('falls back to the municipality instead of the region when there is no city', async () => {
            stubFetchSuccess({
                address: {
                    municipality: 'Municipality of Mandra-Eidyllia',
                    county: 'Regional Unit of West Attica',
                    country: 'Greece',
                    country_code: 'gr',
                },
            });
            const req = createMockReq({ body: { lat: 11.3, lon: 21.3 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);

            expect(res.json).toHaveBeenCalledWith({ country_name: 'Greece', country: 'GR', city: 'Mandra-Eidyllia' });
        });

        it('propagates an upstream error status', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: false,
                status: 503,
                json: async () => ({ error: 'Service unavailable' }),
            });
            const req = createMockReq({ body: { lat: 11.2, lon: 21.2 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(res.status).toHaveBeenCalledWith(503);
        });

        it('returns 500 when the upstream call throws', async () => {
            global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
            const req = createMockReq({ body: { lat: 11.3, lon: 21.3 }, query: { action: 'reverse' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(res.status).toHaveBeenCalledWith(500);
        });

        it('uses the x-forwarded-for header for the rate-limit key, not req.ip', async () => {
            const req = createMockReq({ body: { lat: 11.4, lon: 21.4 }, query: { action: 'reverse' }, headers: { 'x-forwarded-for': '5.6.7.8' } });
            const res = createMockRes();
            await geolocationHandler(req, res);
            expect(rateLimiter).toHaveBeenCalledWith('reverse_location_attempt:5.6.7.8', 30, 60);
        });
    });

    describe('suggest action', () => {
        const openMeteoResults = {
            results: [
                { id: 734077, name: 'Thessaloniki', latitude: 40.64, longitude: 22.93, country_code: 'GR', country: 'Greece', admin1: 'Central Macedonia' },
                { id: 6164831, name: 'Thessalon', latitude: 46.25, longitude: -83.56, country_code: 'CA', country: 'Canada' },
                { id: 1, name: 'Research Station', latitude: -75, longitude: 0 },
            ],
        };
        const suggest = (query) => createMockReq({ method: 'GET', query: { action: 'suggest', ...query } });

        beforeEach(() => {
            stubFetchSuccess(openMeteoResults);
        });

        it('returns the matches as places, with an empty region when there is none, and drops results without a country', async () => {
            const res = createMockRes();
            await geolocationHandler(suggest({ q: 'Thess' }), res);

            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({
                suggestions: [
                    { id: 734077, name: 'Thessaloniki', region: 'Central Macedonia', country: 'Greece', countryCode: 'GR', latitude: 40.64, longitude: 22.93 },
                    { id: 6164831, name: 'Thessalon', region: '', country: 'Canada', countryCode: 'CA', latitude: 46.25, longitude: -83.56 },
                ],
            });
        });

        it('returns an empty list when nothing matches', async () => {
            stubFetchSuccess({ generationtime_ms: 0.1 });
            const res = createMockRes();
            await geolocationHandler(suggest({ q: 'Xqzv' }), res);
            expect(res.json).toHaveBeenCalledWith({ suggestions: [] });
        });

        it('asks Open-Meteo in the requested language, English for anything unsupported', async () => {
            const askedFor = async (lang) => {
                await geolocationHandler(suggest({ q: 'Θεσσ', lang }), createMockRes());
                return global.fetch.mock.calls.at(-1)[0];
            };

            expect(await askedFor('el')).toContain('language=el');
            expect(await askedFor('fr')).toContain('language=en');
            expect(await askedFor(undefined)).toContain('language=en');
            expect(global.fetch.mock.calls.at(-1)[0]).toContain(`name=${encodeURIComponent('Θεσσ')}`);
        });

        it('rejects missing, too short, too long or non-string text with 400, without calling Open-Meteo', async () => {
            for (const q of [undefined, '', ' a ', 'a'.repeat(101), ['Athens']]) {
                const res = createMockRes();
                await geolocationHandler(suggest({ q }), res);
                expect(res.status, JSON.stringify(q)).toHaveBeenCalledWith(400);
            }
            expect(global.fetch).not.toHaveBeenCalled();
        });

        it('allows more requests per minute than the location lookup, since typing and translations share it', async () => {
            await geolocationHandler(createMockReq({ method: 'GET', query: { action: 'suggest', q: 'Ath' }, headers: { 'x-forwarded-for': '9.9.9.9' } }), createMockRes());
            expect(rateLimiter).toHaveBeenCalledWith('suggest_location_attempt:9.9.9.9', 120, 60);
        });

        it('rejects when rate limited with 429', async () => {
            rateLimiter.mockResolvedValueOnce({ allowed: false, ttl: 30 });
            const res = createMockRes();
            await geolocationHandler(suggest({ q: 'Ath' }), res);
            expect(res.status).toHaveBeenCalledWith(429);
        });

        it('propagates an upstream error status and returns 500 when the call throws', async () => {
            global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: true, reason: 'bad' }) });
            const failed = createMockRes();
            await geolocationHandler(suggest({ q: 'Ath' }), failed);
            expect(failed.status).toHaveBeenCalledWith(400);

            global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
            const thrown = createMockRes();
            await geolocationHandler(suggest({ q: 'Ath' }), thrown);
            expect(thrown.status).toHaveBeenCalledWith(500);
        });
    });

    describe('place action', () => {
        const place = (id) => createMockReq({ method: 'GET', query: { action: 'place', id } });

        it('returns the place with its English names', async () => {
            stubFetchSuccess({ id: 734077, name: 'Thessaloniki', latitude: 40.64, longitude: 22.93, country_code: 'GR', country: 'Greece', admin1: 'Central Macedonia' });
            const res = createMockRes();
            await geolocationHandler(place('734077'), res);

            expect(global.fetch.mock.calls[0][0]).toContain('/get?id=734077&language=en');
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.json).toHaveBeenCalledWith({ id: 734077, name: 'Thessaloniki', region: 'Central Macedonia', country: 'Greece', countryCode: 'GR', latitude: 40.64, longitude: 22.93 });
        });

        it('rejects an id that is not a whole number with 400, without calling Open-Meteo', async () => {
            stubFetchSuccess({});
            for (const id of [undefined, '', '12a', '-5', '1.5', '12345678901', ['1']]) {
                const res = createMockRes();
                await geolocationHandler(place(id), res);
                expect(res.status, JSON.stringify(id)).toHaveBeenCalledWith(400);
            }
            expect(global.fetch).not.toHaveBeenCalled();
        });

        it('returns 404 for an id without a usable place', async () => {
            stubFetchSuccess({ id: 1, name: 'Research Station' });
            const res = createMockRes();
            await geolocationHandler(place('1'), res);
            expect(res.status).toHaveBeenCalledWith(404);
        });

        it('returns 500 when the upstream call throws', async () => {
            global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));
            const res = createMockRes();
            await geolocationHandler(place('734077'), res);
            expect(res.status).toHaveBeenCalledWith(500);
        });
    });
});
