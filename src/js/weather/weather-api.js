import i18next from '../common/i18n.js';
import { fetchWithTimeout } from '../common/fetchWithTimeout.js';
import { isSameLocation } from './location-match.js';

// About 1 km: plenty for a forecast and a city name, keeps exact positions off the server and lets nearby visitors share one edge-cached response
export const roundCoordinate = (value) => Math.round(Number(value) * 100) / 100;

const LOCATION_CACHE_KEY = 'LocationInfo';
const LOCATION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const WEATHER_CACHE_KEY = 'WeatherInfo';

function getCurrentPositionPromise() {
  return new Promise((resolve, reject) => {
    const options = {
      enableHighAccuracy: false,
      timeout: 5000,
      maximumAge: 0
    };
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function getFreshCachedLocation() {
  const cachedLocation = JSON.parse(localStorage.getItem(LOCATION_CACHE_KEY));
  return cachedLocation && Date.now() - cachedLocation.timestamp < LOCATION_CACHE_TTL_MS ? cachedLocation : null;
}

export async function getLocationPermission() {
  try {
    return (await navigator.permissions?.query({ name: 'geolocation' })) ?? null;
  } catch {
    return null;
  }
}

// The user's location decision for the whole site, 'accepted', 'declined' or none yet, so a yes or no on one page holds on the other.
// Set by locateUser itself (a position or a browser refusal) and by the home page's Reject.
const LOCATION_CHOICE_KEY = 'locationChoice';
export const getLocationChoice = () => localStorage.getItem(LOCATION_CHOICE_KEY);
export const setLocationChoice = (choice) => localStorage.setItem(LOCATION_CHOICE_KEY, choice);

//Check for already given permission
export async function canLocateWithoutPrompt() {
  const state = (await getLocationPermission())?.state;
  if (state === undefined) {
    return getFreshCachedLocation() !== null; // No Permissions API: the cache is the only sign of an earlier yes
  }
  if (state !== 'granted') {
    localStorage.removeItem(LOCATION_CACHE_KEY);
  }
  return state === 'granted';
}

// Whether a page should load the user's location without being asked: permission already given, or the user accepted before
// on either page. A browser that didn't keep that permission then shows its own prompt.
export async function shouldLocateOnLoad() {
  if (await canLocateWithoutPrompt()) {
    return true;
  }
  return getLocationChoice() === 'accepted' && (await getLocationPermission())?.state !== 'denied';
}

// Browser geolocation -> reverse geocoded city/country (Nominatim)
export async function getLocation() {
  const cachedLocation = getFreshCachedLocation();

  if (cachedLocation) {
    console.log("Location info is fresh and viable, using from localStorage");
    return cachedLocation;
  }
  else {
    console.log("Location info is older than 24 hours or not found, fetching new data");
    let locationInfo = await locateUser();
    return locationInfo;
  }
}

export const MIN_SUGGESTION_LENGTH = 3;
export const MIN_SEARCH_LENGTH = 2; // Open-Meteo matches 2 letters as an exact name, enough for a search but not for suggestions
const suggestionCache = new Map();

// Places whose name starts with the typed text, named in the site language
export async function getCitySuggestions(query, minLength = MIN_SUGGESTION_LENGTH, language = i18next.language) {
  const text = query.trim();
  if (text.length < minLength) {
    return [];
  }
  const lang = language === 'el' ? 'el' : 'en';
  const cacheKey = `${lang}|${text.toLowerCase()}`;
  if (suggestionCache.has(cacheKey)) {
    return suggestionCache.get(cacheKey);
  }

  const res = await fetchWithTimeout(`/api/Suggest_Location?q=${encodeURIComponent(text)}&lang=${lang}`);
  if (!res.ok) {
    throw new Error(i18next.t('http-error', { status: res.status }));
  }
  const { suggestions } = await res.json();
  suggestionCache.set(cacheKey, suggestions);
  return suggestions;
}

// Case and accent insensitive
const fold = (text) => (text || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export function pickTopSuggestion(suggestions, city, state, country) {
  if (city.trim().length < MIN_SUGGESTION_LENGTH) {
    return null;
  }
  return suggestions.find((place) =>
    fold(place.name).startsWith(fold(city)) &&
    fold(place.region).startsWith(fold(state)) &&
    fold(place.country).startsWith(fold(country))
  ) || null;
}

// Whether the boxes still hold exactly an accepted suggestion
export function isSamePlaceText(place, city, state, country) {
  const same = (a, b) => fold(a).trim() === fold(b).trim();
  return place !== null && same(place.name, city) && same(place.region, state) && same(place.country, country);
}

export function pickSearchedCity(suggestions, city, state, country) {
  const typedCountry = fold(country).trim();
  return suggestions.find((place) =>
    fold(place.name).trim() === fold(city).trim() &&
    fold(place.region).startsWith(fold(state).trim()) &&
    (fold(place.country).startsWith(typedCountry) || fold(place.countryCode) === typedCountry)
  ) || null;
}

// Manual city/state/country search -> the matching suggestion, or a "not found" error
export async function findSearchedCity(city, country = '', state = '') {
  const suggestions = await getCitySuggestions(city, MIN_SEARCH_LENGTH);
  const match = pickSearchedCity(suggestions, city, state, country);
  if (!match) {
    throw new Error(i18next.t('city-not-found-search'));
  }
  return match;
}

// Stored places keep their English names, so a suggestion shown in another language is looked up again by its id
export async function getCanonicalPlace(suggestion) {
  if (i18next.language === 'en') {
    return suggestion;
  }
  const res = await fetchWithTimeout(`/api/Place_Location?id=${encodeURIComponent(suggestion.id)}`);
  if (!res.ok) {
    throw new Error(i18next.t('http-error', { status: res.status }));
  }
  return res.json();
}

// A suggestion as the rest of the page stores and shows places. If the English names can't be fetched, the shown ones are kept.
export async function getStoredPlace(suggestion) {
  let place = suggestion;
  try {
    place = await getCanonicalPlace(suggestion);
  } catch (err) {
    console.error('Could not get the English place names, keeping the shown ones:', err);
  }
  return {
    city: place.name,
    country: place.country,
    countryCode: place.countryCode,
    region: place.region || '',
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

// Browser geolocation + reverse geocoding
async function locateUser() {
  try {
    const position = await getCurrentPositionPromise();
    setLocationChoice('accepted');
    const lat = roundCoordinate(position.coords.latitude);
    const lon = roundCoordinate(position.coords.longitude);

    const res = await fetchWithTimeout(`/api/Reverse_Location?lat=${lat}&lon=${lon}`);

    if (!res.ok) {
      throw new Error(i18next.t('http-error', { status: res.status }));
    }

    const locationData = await res.json();
    if (!locationData || !locationData.country || !locationData.city) {
      throw new Error(i18next.t('location-failed'));
    }

    const locationInfo = {
      latitude: lat,
      longitude: lon,
      country: locationData.country_name,
      countryCode: locationData.country,
      city: locationData.city,
      region: locationData.state || '',
      timestamp: new Date().getTime(),
    };

    localStorage.setItem(LOCATION_CACHE_KEY, JSON.stringify(locationInfo));
    console.log("Location data saved to localStorage");
    return locationInfo;

  } catch (err) {
    // Geolocation errors have a .code, network/API errors don't
    if (err.code) {
      let message;
      switch (err.code) {
        case err.PERMISSION_DENIED:
          setLocationChoice('declined');
          message = i18next.t('geo-denied');
          break;
        case err.POSITION_UNAVAILABLE:
          message = i18next.t('geo-unavailable');
          break;
        case err.TIMEOUT:
          message = i18next.t('geo-timeout');
          break;
        default:
          message = i18next.t('geo-unknown');
      }
      console.error(message);
      throw new Error(message);
    } else {
      console.error(`🔴 Network or server error: ${err.message}`);
      throw new Error(`${err.message}`);
    }
  }
}

// Calls the /api/weather proxy and caches the result for an hour
export async function fetchWeather(locationInfo) {
  try {
    const lat = roundCoordinate(locationInfo.latitude);
    const lon = roundCoordinate(locationInfo.longitude);
    const res = await fetchWithTimeout(`/api/weather?lat=${lat}&lon=${lon}`);

    if (!res.ok) {
      throw new Error(i18next.t('http-error', { status: res.status }));
    }

    const weatherData = await res.json();
    if (!weatherData) {
      return false;
    }

    const weatherInfo = {
      current: weatherData.current,
      hourly: weatherData.hourly,
      daily: weatherData.daily,
      time: Date.now(),
      city: locationInfo.city,
      country: locationInfo.country,
      latitude: locationInfo.latitude,
      longitude: locationInfo.longitude,
    };

    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(weatherInfo));
    console.log("Weather data saved to localStorage");
    return weatherInfo;
  } catch (err) {
    throw new Error(i18next.t('weather-fetch-error'));
  }
}

// Returns the cached weather only if it's still fresh AND for the same city, otherwise null
export function getCachedWeather(currentLocationInfo) {
  if (isWeatherDataFresh()) {
    const weather_temp = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY));
    if (currentLocationInfo && isSameLocation(weather_temp, currentLocationInfo)) {
      console.log('Using cached weather for current location info');
      return weather_temp;
    }
  }
  return null;
}

export function isWeatherDataFresh() {
  const cachedWeather = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY));
  const currentTime = new Date().getTime();
  const HOUR_IN_MILLIS = 60 * 60 * 1000;

  return cachedWeather && (currentTime - cachedWeather.time < HOUR_IN_MILLIS);
}









