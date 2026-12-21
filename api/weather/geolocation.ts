import { setCorsHeaders, getClientIp, enforceRateLimits, fetchWithTimeout, sendStatus } from '../lib/http.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Two geocoders: Nominatim (OpenStreetMap) only turns the user's coordinates into a place, once a day per visitor.
// Every search by name goes to Open-Meteo's geocoder (GeoNames), since Nominatim's policy forbids autocomplete and allows 1 request a second.

// Nominatim's usage policy requires a descriptive User-Agent
const NOMINATIM_HEADERS = {
  'User-Agent': 'Hosted Portfolio App - (https://www.giorgoslillis.com/)'
};

async function queryNominatim(url: string) {
  const response = await fetchWithTimeout(url, 8000, { headers: NOMINATIM_HEADERS });
  const data = await response.json() as any;
  return { response, data };
}

// Languages the site is translated into, anything else falls back to English
const SUPPORTED_LANGS = ['en', 'el'];
const pickLanguage = (lang: unknown) => (typeof lang === 'string' && SUPPORTED_LANGS.includes(lang) ? lang : 'en');

// Nominatim files whole municipalities under "city" for some countries (Greece: "Municipal Unit of Tripoli"), drop that wording
const ADMIN_PREFIX = /^(Municipal Unit|Municipality|Community|Regional Unit|Region|Prefecture|Perfecture) of\s+/i;
const ADMIN_SUFFIX = /\s+(Community|Municipal Unit|Municipality)$/i;

function cleanPlaceName(name?: string) {
  return name?.replace(ADMIN_PREFIX, '').replace(ADMIN_SUFFIX, '').trim() || undefined;
}

// Nominatim doesn't always return a "city" field, hence the fallback chain, from the most to the least specific place
function extractLocation(address: any) {
  const place = [address.city, address.town, address.village, address.hamlet, address.municipality, address.city_district, address.county]
    .map(cleanPlaceName)
    .find(Boolean);

  return {
    country_name: address.country,
    country: address.country_code.toUpperCase(),
    city: place,
    state: cleanPlaceName(address.state)
  };
}

// Shared IP rate limit + 24h edge cache, 30 requests per minute per IP by default
async function applyGeoRateLimit(req: VercelRequest, res: VercelResponse, keyPrefix: string, limit = 30): Promise<boolean> {
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=3600');
  const ip = getClientIp(req);
  return enforceRateLimits(res, [`${keyPrefix}:${ip}`, limit, 60]);
}

const OPEN_METEO_GEOCODING = 'https://geocoding-api.open-meteo.com/v1';
const MAX_SUGGESTIONS = 10; // the client shows one, the rest let a typed region or country pick another

function toPlace(result: any) {
  return {
    id: result.id,
    name: result.name,
    region: result.admin1 || '',
    country: result.country,
    countryCode: result.country_code,
    latitude: result.latitude,
    longitude: result.longitude,
  };
}

// City name or its start -> matching places, named in the requested language (Greek letters only match with lang=el).
// Serves the suggestions while typing, the Enter search and the translation of stored places.
async function suggestLocation(req: VercelRequest, res: VercelResponse) {
  if (!(await applyGeoRateLimit(req, res, 'suggest_location_attempt', 120))) return; // typing, plus translating a list of saved cities one by one

  const { q, lang } = req.query;
  if (typeof q !== 'string' || q.trim().length < 2 || q.length > 100) {
    return sendStatus(res, 400, 'suggest-query-invalid', "The search text must be 2 to 100 characters.");
  }

  try {
    const url = `${OPEN_METEO_GEOCODING}/search?name=${encodeURIComponent(q.trim())}&count=${MAX_SUGGESTIONS}&language=${pickLanguage(lang)}&format=json`;
    const response = await fetchWithTimeout(url, 8000);
    const data = await response.json() as any;

    if (!response.ok) {
      console.error("Open-Meteo geocoding error:", data?.reason || response.statusText);
      return sendStatus(res, response.status, 'geocode-failed', 'Failed to look up city suggestions.');
    }

    // A result without a country (e.g. in Antarctica) can't be shown or saved like the others
    const suggestions = (data.results || []).filter((result: any) => result.name && result.country).map(toPlace);
    res.status(200).json({ suggestions });

  } catch (err) {
    console.error("City suggestion proxy error:", err);
    sendStatus(res, 500, 'geocode-error', "Server error while looking up city suggestions.");
  }
}

// Suggestion id -> the place with its English names, which is what gets stored
async function placeLocation(req: VercelRequest, res: VercelResponse) {
  if (!(await applyGeoRateLimit(req, res, 'place_location_attempt'))) return;

  const { id } = req.query;
  if (typeof id !== 'string' || !/^\d{1,10}$/.test(id)) {
    return sendStatus(res, 400, 'place-id-invalid', "Invalid place id.");
  }

  try {
    const response = await fetchWithTimeout(`${OPEN_METEO_GEOCODING}/get?id=${id}&language=en`, 8000);
    const data = await response.json() as any;

    if (!response.ok || !data?.name || !data?.country) {
      return sendStatus(res, response.ok ? 404 : response.status, 'city-not-found', "City not found.");
    }

    res.status(200).json(toPlace(data));

  } catch (err) {
    console.error("Place lookup proxy error:", err);
    sendStatus(res, 500, 'geocode-error', "Server error while looking up the place.");
  }
}

// Coordinates -> city/country name
async function reverseLocation(req: VercelRequest, res: VercelResponse) {
  if (!(await applyGeoRateLimit(req, res, 'reverse_location_attempt'))) return;

  const { lat, lon } = req.method === 'GET' ? req.query : req.body;

  const parsedLat = parseFloat(lat);
  if (isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
    return sendStatus(res, 400, 'invalid-latitude', "Invalid latitude. Must be a number between -90 and 90.");
  }

  const parsedLon = parseFloat(lon);
  if (isNaN(parsedLon) || parsedLon < -180 || parsedLon > 180) {
    return sendStatus(res, 400, 'invalid-longitude', "Invalid longitude. Must be a number between -180 and 180.");
  }

  // About 1 km, the browser already rounds but an exact position must never reach Nominatim
  const roundedLat = Math.round(parsedLat * 100) / 100;
  const roundedLon = Math.round(parsedLon * 100) / 100;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${roundedLat}&lon=${roundedLon}&addressdetails=1&accept-language=en`; // always English, the name cleanup above relies on it, the client translates it afterwards
    const { response, data } = await queryNominatim(url);

    if (!response.ok || data.error) {
      console.error("OpenStreetMap Reverse Geocoding API error:", data.error || response.statusText);
      return sendStatus(res, response.status, 'geocode-failed', data.error || 'Failed to reverse geocode coordinates.');
    }

    res.status(200).json(extractLocation(data.address));

  } catch (err) {
    console.error("Reverse Geocoding proxy error:", err);
    sendStatus(res, 500, 'geocode-error', "Server error during reverse geocoding.");
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const { action } = req.query;

  if (action === 'reverse') {
    return reverseLocation(req, res);
  } else if (action === 'suggest') {
    return suggestLocation(req, res);
  } else if (action === 'place') {
    return placeLocation(req, res);
  }

  return sendStatus(res, 400, 'unknown-action', "Unknown or missing geolocation action.");
}
