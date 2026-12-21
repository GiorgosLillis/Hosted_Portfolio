// main-index.js - Refactored to use new API functions
import { getLocation, shouldLocateOnLoad, getLocationPermission, fetchWeather, getCachedWeather, getLocationChoice, setLocationChoice } from '../weather/weather-api.js';
import { localName, translatePlaces, PLACE_NAMES_EVENT } from '../weather/place-names.js';
import i18next, { conditionLabel } from '../common/i18n.js';

export const current_weather = document.getElementById('current_weather');
export const location = document.getElementById('location');


let loaded = null;
let askingForLocation = false;

function createElement(tag, className, text) {
    const el = document.createElement(tag);
    if (className) {
        el.className = className;
    }
    if (text !== undefined) {
        el.textContent = text;
    }
    return el;
}

function buildCurrentWeather(temperature, condition, icon, time) {
    const fragment = document.createDocumentFragment();

    const current = createElement('div', 'col-12 col-md-6 d-flex align-items-center justify-content-center py-1 mb-2 mb-md-0');
    const img = createElement('img', 'weather-icon me-3 py-1 px-0');
    img.src = icon;
    img.alt = condition;
    current.append(img, createElement('span', 'mx-3', condition), createElement('span', 'ms-3', `${temperature}°C`));

    const updated = createElement('div', 'col-12 col-md-6 py-1');
    const timeText = new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    updated.append(createElement('span', '', i18next.t('last-update', { time: timeText })));

    fragment.append(current, updated);
    return fragment;
}

// Rejected or blocked: the home page simply has no weather widget
function hideWidget() {
    askingForLocation = false;
    loaded = null;
    location.classList.add('d-none');
    current_weather.classList.add('d-none');
}

function renderLocationPrompt() {
    location.textContent = i18next.t('home-location-prompt');
    const accept = createElement('button', 'btn btn-lighten location-choice border border-2 border-white', i18next.t('location-accept'));
    accept.type = 'button';
    accept.addEventListener('click', loadWeather);
    const reject = createElement('button', 'btn location-choice btn-danger border border-2 border-danger', i18next.t('location-reject'));
    reject.type = 'button';
    reject.addEventListener('click', () => {
        setLocationChoice('declined');
        hideWidget();
    });
    // Side by side, stacked on phones at the same width
    const buttons = createElement('div', 'd-flex flex-column flex-sm-row align-items-stretch justify-content-center gap-3');
    buttons.append(accept, reject);
    current_weather.replaceChildren(buttons);
}

function render() {
    current_weather.classList.toggle('location-ask', askingForLocation);
    if (askingForLocation) {
        renderLocationPrompt();
        return;
    }
    if (!loaded) {
        return;
    }
    const { locationInfo, weatherInfo } = loaded;
    if (weatherInfo && weatherInfo.current) {
        location.textContent = i18next.t('home-greeting', localName(locationInfo));
        current_weather.replaceChildren(buildCurrentWeather(
            weatherInfo.current.temperature,
            conditionLabel(weatherInfo.current.code, weatherInfo.current.condition),
            weatherInfo.current.icon,
            weatherInfo.time
        ));
    } else {
        current_weather.textContent = i18next.t('weather-unavailable');
    }
}

// Small weather teaser shown on the home page, uses the same API client as the full weather page
async function loadWeather() {
    askingForLocation = false;
    current_weather.classList.remove('location-ask');
    location.textContent = i18next.t('get-location');
    current_weather.replaceChildren(createElement('span', '', i18next.t('loading')));
    try {
        const locationInfo = await getLocation();
        let weatherInfo = getCachedWeather(locationInfo);
        if (weatherInfo) {
            console.log("Weather info is fresh, displaying from localStorage");
        } else {
            console.log("Weather info is older than 1 hour or not found, fetching new data");
            weatherInfo = await fetchWeather(locationInfo);
        }

        loaded = { locationInfo, weatherInfo };
        render();
        translatePlaces([locationInfo]);
    } catch (err) {
        console.error("An error occurred during initialization:", err);
        // Blocking it in the browser's own prompt counts as "Reject" (locateUser has already saved that)
        if (err.message === i18next.t('geo-denied')) {
            hideWidget();
            return;
        }
        current_weather.textContent = err.message;
    }
}

// Asks only while the user hasn't decided on either page: an earlier yes loads the weather, an earlier no drops the widget
async function init() {
    // From here on this script owns both texts, the page-wide translator must not overwrite them
    location.removeAttribute('data-i18n');
    current_weather.removeAttribute('data-i18n-html');
    if (await shouldLocateOnLoad()) {
        await loadWeather();
    } else if (getLocationChoice() === 'declined' || (await getLocationPermission())?.state === 'denied') {
        hideWidget();
    } else {
        askingForLocation = true;
        render();
    }
}

// Shows the translated text right away
i18next.on('languageChanged', () => {
    render();
    if (loaded) {
        translatePlaces([loaded.locationInfo]);
    }
});
window.addEventListener(PLACE_NAMES_EVENT, render);

document.addEventListener('DOMContentLoaded', () => {
    init();
});
