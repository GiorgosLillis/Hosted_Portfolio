import i18next from '../common/i18n.js';
import { fetchWithTimeout } from '../common/fetchWithTimeout.js';

// Stored cities (recents, favorites, location caches) always keep their one canonical name. Translations live here, keyed by
// coordinates, and are only applied when drawing the screen, so switching language never rewrites stored data.
const NAMES_KEY = 'placeNames';
const REQUEST_GAP_MS = 1100; // about 55 a minute, leaving room for typing under the suggestion endpoint's 120 per minute
const MAX_MATCH_DISTANCE_KM = 20; // a located place's coordinates are where the user stood, which can be a few km from the town's point
export const PLACE_NAMES_EVENT = 'placenames-updated';

const toNumber = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value));
const hasCoordinates = (place) => Number.isFinite(toNumber(place?.latitude)) && Number.isFinite(toNumber(place?.longitude));

const placeKey = (place) => `${Number(place.latitude).toFixed(2)},${Number(place.longitude).toFixed(2)}`;

function loadNames() {
    try {
        return JSON.parse(localStorage.getItem(NAMES_KEY)) || {};
    } catch {
        return {};
    }
}

function saveNames(names) {
    try {
        localStorage.setItem(NAMES_KEY, JSON.stringify(names));
    } catch (error) {
        console.error('Failed to save translated place names:', error);
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// City, country and region (when known) of a place in the active language, its stored (English) names until the translation is known.
// Accepts {city, country} and {name, country}.
export function localName(place) {
    const canonical = { city: place.city ?? place.name, country: place.country, region: place.region };
    const lang = i18next.language;
    if (lang === 'en' || !hasCoordinates(place)) {
        return canonical;
    }
    const translated = loadNames()[placeKey(place)]?.[lang];
    // A place without a known region never shows one, a translation of the first match's region could belong to another place with that name
    return translated ? { ...translated, region: place.region ? translated.region || place.region : undefined } : canonical;
}

// Rough distance, plenty to tell same-named places apart
function distanceKm(a, b) {
    const latKm = (Number(a.latitude) - Number(b.latitude)) * 111;
    const lonKm = (Number(a.longitude) - Number(b.longitude)) * 111 * Math.cos(Number(a.latitude) * Math.PI / 180);
    return Math.hypot(latKm, lonKm);
}

// Searches the stored name in the wanted language (Open-Meteo) and keeps the result closest to the stored coordinates,
// since many places share a name. Nothing close enough means no translation, and the stored names keep showing.
async function lookUp(place, lang) {
    try {
        const res = await fetchWithTimeout(`/api/Suggest_Location?q=${encodeURIComponent(place.city ?? place.name)}&lang=${lang}`);
        if (!res.ok) {
            return null;
        }
        const { suggestions = [] } = await res.json();
        const nearest = suggestions
            .map((suggestion) => ({ suggestion, distance: distanceKm(place, suggestion) }))
            .filter(({ distance }) => distance <= MAX_MATCH_DISTANCE_KM)
            .sort((a, b) => a.distance - b.distance)[0]?.suggestion;
        return nearest ? { city: nearest.name, country: nearest.country, region: nearest.region || '' } : null;
    } catch (error) {
        console.error('Could not translate the place names:', error);
        return null;
    }
}

// Resolves once this one place has its translation for the active language, skipping the line of paced lookups. Failures are ignored.
export async function translateNow(place) {
    const lang = i18next.language;
    if (lang === 'en' || !place || !hasCoordinates(place) || loadNames()[placeKey(place)]?.[lang]) {
        return;
    }
    const translated = await lookUp(place, lang);
    if (translated) {
        const all = loadNames();
        const key = placeKey(place);
        all[key] = { ...all[key], [lang]: translated };
        saveNames(all);
        window.dispatchEvent(new CustomEvent(PLACE_NAMES_EVENT));
    }
}

// Saves names already known in the active language (e.g. from a city suggestion), so no lookup is needed for them
export function rememberTranslation(place, translated) {
    const lang = i18next.language;
    if (lang === 'en' || !hasCoordinates(place) || !translated?.city) {
        return;
    }
    const all = loadNames();
    const key = placeKey(place);
    all[key] = { ...all[key], [lang]: { city: translated.city, country: translated.country, region: translated.region || '' } };
    saveNames(all);
    window.dispatchEvent(new CustomEvent(PLACE_NAMES_EVENT));
}

let queue = Promise.resolve();

// Looks up whatever translations are missing for the active language, one place at a time, and announces each result.
// The first places in the list are done first.
export function translatePlaces(places) {
    const lang = i18next.language;
    if (lang === 'en') {
        return;
    }

    const missing = [];
    const seen = new Set();
    const names = loadNames();
    for (const place of places) {
        if (!place || !hasCoordinates(place) || !(place.city ?? place.name)) {
            continue;
        }
        const key = placeKey(place);
        // A translation saved before regions existed has none, so a place that has a region is looked up again
        if (!seen.has(key) && (!names[key]?.[lang] || (place.region && names[key][lang].region === undefined))) {
            seen.add(key);
            missing.push(place);
        }
    }

    queue = queue.then(async () => {
        for (const place of missing) {
            if (i18next.language !== lang) {
                break;
            }
            const known = loadNames()[placeKey(place)]?.[lang];
            if (known && !(place.region && known.region === undefined)) {
                continue;
            }
            const translated = await lookUp(place, lang);
            if (translated) {
                const all = loadNames();
                const key = placeKey(place);
                all[key] = { ...all[key], [lang]: translated };
                saveNames(all);
                window.dispatchEvent(new CustomEvent(PLACE_NAMES_EVENT));
            }
            await sleep(REQUEST_GAP_MS);
        }
    });
}
