import { getCitySuggestions, MIN_SEARCH_LENGTH } from './weather-api.js';

// Shareable weather links: /<language>/<country code>/<region>/<city>, or /<language>/<country code>/<city> for places without a region.
// The names are the English ones the site stores, so a place has one link whatever language it is opened in.

const LINK_PATTERN = /^\/(en|el)\/([a-z]{2})\/(?:([^/]+)\/)?([^/]+)\/?$/i;

// "Saint-Étienne" -> "saint-etienne": no accents, lowercase, any run of other characters becomes one hyphen
export function slugify(text) {
    return (text || '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
}

// The path of a place's link, or null for places saved before country codes were stored
export function buildPlaceLink(place, language) {
    const countryCode = place?.countryCode;
    const city = slugify(place?.city ?? place?.name);
    if (!/^[a-z]{2}$/i.test(countryCode || '') || !city) {
        return null;
    }
    const parts = [language, countryCode.toLowerCase(), slugify(place.region), city].filter(Boolean);
    return `/${parts.map(encodeURIComponent).join('/')}`;
}

// A link path -> { language, countryCode, region, city } as slugs, or null for any other path
export function parsePlaceLink(pathname) {
    const match = LINK_PATTERN.exec(pathname);
    if (!match) {
        return null;
    }
    try {
        return {
            language: match[1].toLowerCase(),
            countryCode: match[2].toLowerCase(),
            region: slugify(decodeURIComponent(match[3] || '')),
            city: slugify(decodeURIComponent(match[4])),
        };
    } catch {
        return null; // Malformed %-encoding
    }
}

// Whether a stored place is the one a link names, so it can be shown without searching again
export function isLinkedPlace(place, link) {
    return buildPlaceLink(place, link.language) === buildPlaceLink({ countryCode: link.countryCode, region: link.region, city: link.city }, link.language);
}

// The place a link points to: same city name and country, and the same region if one matches.
export async function findLinkedPlace(link) {
    const suggestions = await getCitySuggestions(link.city.replace(/-/g, ' '), MIN_SEARCH_LENGTH, 'en');
    const sameCity = suggestions.filter((place) =>
        slugify(place.name) === link.city && place.countryCode?.toLowerCase() === link.countryCode
    );
    return sameCity.find((place) => slugify(place.region) === link.region) || sameCity[0] || null;
}
