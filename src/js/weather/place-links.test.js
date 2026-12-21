// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { slugify, buildPlaceLink, parsePlaceLink, isLinkedPlace, findLinkedPlace } from './place-links.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('slugify', () => {
    it('drops accents and case and joins words with single hyphens', () => {
        expect(slugify('Saint-Étienne')).toBe('saint-etienne');
        expect(slugify('  New   York ')).toBe('new-york');
        expect(slugify("Provence-Alpes-Côte d'Azur")).toBe('provence-alpes-cote-d-azur');
    });
});

describe('buildPlaceLink', () => {
    it('builds /language/country/region/city from a stored place', () => {
        expect(buildPlaceLink({ city: 'Athens', region: 'Attica', countryCode: 'GR', country: 'Greece' }, 'en')).toBe('/en/gr/attica/athens');
    });

    it('leaves the region out when the place has none', () => {
        expect(buildPlaceLink({ city: 'Singapore', region: '', countryCode: 'SG' }, 'el')).toBe('/el/sg/singapore');
    });

    it('uses the name of a favourite or recent search, which is stored as name', () => {
        expect(buildPlaceLink({ name: 'Patras', region: 'Western Greece', country: 'Greece', countryCode: 'GR' }, 'en')).toBe('/en/gr/western-greece/patras');
    });

    it('returns null for a place saved without a country code, even when its country name is known', () => {
        expect(buildPlaceLink({ name: 'Patras', region: 'Western Greece', country: 'Greece' }, 'en')).toBeNull();
        expect(buildPlaceLink({ name: 'Patras', country: 'Greece', countryCode: 'Greece' }, 'en')).toBeNull();
    });
});

describe('parsePlaceLink', () => {
    it('reads the four parts, whatever their case and with a trailing slash', () => {
        expect(parsePlaceLink('/EL/GR/Attica/Athens/')).toEqual({ language: 'el', countryCode: 'gr', region: 'attica', city: 'athens' });
    });

    it('reads links without a region', () => {
        expect(parsePlaceLink('/en/sg/singapore')).toEqual({ language: 'en', countryCode: 'sg', region: '', city: 'singapore' });
    });

    it.each(['/weather.html', '/', '/fr/gr/attica/athens', '/en/greece/attica/athens', '/en/gr/a/b/c'])('ignores %s', (path) => {
        expect(parsePlaceLink(path)).toBeNull();
    });

    it('ignores malformed %-encoding instead of throwing', () => {
        expect(parsePlaceLink('/en/gr/%E0%A4%A/athens')).toBeNull();
    });
});

describe('isLinkedPlace', () => {
    it('matches a stored place to the link that names it, in any language', () => {
        const link = parsePlaceLink('/el/gr/attica/athens');
        expect(isLinkedPlace({ city: 'Athens', region: 'Attica', country: 'Greece', countryCode: 'GR' }, link)).toBe(true);
        expect(isLinkedPlace({ city: 'Athens', region: 'Attica', country: 'Greece' }, link)).toBe(false);
        expect(isLinkedPlace({ city: 'Athens', region: 'Georgia', countryCode: 'US' }, link)).toBe(false);
    });
});

describe('findLinkedPlace', () => {
    const tripoliGreece = { id: 1, name: 'Tripoli', region: 'Peloponnese', country: 'Greece', countryCode: 'GR', latitude: 37.51, longitude: 22.37 };
    const tripoliLibya = { id: 2, name: 'Tripoli', region: 'Tripoli', country: 'Libya', countryCode: 'LY', latitude: 32.89, longitude: 13.19 };
    const stubSuggestions = (suggestions) => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ suggestions }) }));
    };

    // Each test searches a different city, the suggestions are cached for the session by their text

    it('searches the city in English and picks the one in the linked country and region', async () => {
        stubSuggestions([tripoliLibya, tripoliGreece]);
        expect(await findLinkedPlace(parsePlaceLink('/el/gr/peloponnese/tripoli'))).toEqual(tripoliGreece);
        expect(fetch.mock.calls[0][0]).toBe('/api/Suggest_Location?q=tripoli&lang=en');
    });

    it('falls back to the first city of that name in the country when the region matches nothing', async () => {
        const nafplio = { ...tripoliGreece, id: 3, name: 'Nafplio' };
        stubSuggestions([nafplio]);
        expect(await findLinkedPlace(parsePlaceLink('/en/gr/peloponnese-region/nafplio'))).toEqual(nafplio);
    });

    it('searches hyphenated names with spaces and compares them as slugs', async () => {
        const saintEtienne = { id: 5, name: 'Saint-Étienne', region: 'Auvergne-Rhône-Alpes', country: 'France', countryCode: 'FR', latitude: 45.43, longitude: 4.39 };
        stubSuggestions([saintEtienne]);
        expect(await findLinkedPlace(parsePlaceLink('/en/fr/auvergne-rhone-alpes/saint-etienne'))).toEqual(saintEtienne);
        expect(fetch.mock.calls[0][0]).toBe('/api/Suggest_Location?q=saint%20etienne&lang=en');
    });

    it('returns null when no place of that name is in the country', async () => {
        stubSuggestions([{ ...tripoliLibya, id: 4, name: 'Benghazi', region: 'Benghazi' }]);
        expect(await findLinkedPlace(parsePlaceLink('/en/gr/attica/benghazi'))).toBeNull();
    });
});
