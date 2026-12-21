import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { LoadingIndicator, ErrorMessage, setBackgroundImage, isFavorite, WarningMessage, formatPlace } from './functions.jsx';
import { buildPlaceLink, parsePlaceLink, isLinkedPlace, findLinkedPlace } from '../weather/place-links.js';
import CurrentWeather from './current-weather.jsx';
import { fetchWeather, getLocation, shouldLocateOnLoad, getCachedWeather, findSearchedCity, getStoredPlace, isSamePlaceText } from '../weather/weather-api.js';
import { translatePlaces, rememberTranslation } from '../weather/place-names.js';
import { isSameLocation } from '../weather/location-match.js';
import { useTranslation } from 'react-i18next';
import WeatherForecast from './daily-card.jsx';
import ViewToggle from './view-toggle.jsx';
import HourlyForecast from './hourly-card.jsx';
import Header from './search.jsx';
import LocationPrompt from './location-prompt.jsx';
import { loadRecents, addRecents, clearRecents, fetchAccountRecents } from '../weather/recent.js';
import { saveCityList, loadCityList } from './memory-handle.js';
import { isPushSupported, getExistingSubscription, subscribeToWeatherAlerts, unsubscribeFromWeatherAlerts, getStoredNotifyHour, updateAlertLanguage } from '../weather/push-notifications.js';
import { showToast } from '../common/toast.js';
import i18next from '../common/i18n.js';

const MAX_FAVORITES = 100;
const MAX_FAVORITE_TEXT_LENGTH = 100;

const t = (key, options) => i18next.t(key, options);

const LAST_LOCATION_KEY = 'lastViewedLocation';

// Top-level weather page component, owns all the state and wires the search/favorites/daily/hourly views together
function Forecast() {
    const [weatherData, setWeatherData] = useState(null);
    const [locationInfo, setLocationInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [warning, setWarning] = useState(null);
    const [lastUpdate, setLastUpdate] = useState(null);
    const [viewMode, setViewMode] = useState('daily');
    const [Unit, setUnit] = useState('celsius');
    const [selectedDayHourly, setSelectedDayHourly] = useState(null);
    const [selectedDate, setSelectedDate] = useState(null);
    const [favorites, setFavorites] = useState([]);
    const [openPanel, setOpenPanel] = useState(null); // null, 'search', 'favorites' or 'recent'
    const [searchCity, setSearchCity] = useState('');
    const [searchCountry, setSearchCountry] = useState('');
    const [searchState, setSearchState] = useState('');
    const [acceptedSuggestion, setAcceptedSuggestion] = useState(null);
    const [isPushSubscribed, setIsPushSubscribed] = useState(false);
    const [isPushLoading, setIsPushLoading] = useState(false);
    const [notifyHour, setNotifyHour] = useState(getStoredNotifyHour());
    const [recent, setRecent] = useState(loadRecents);
    const { i18n } = useTranslation();

    // Weather for the browser's current geolocation
    const initializeWeather = async () => {
        try {
            setError(null);
            setWarning(null);
            setLoading(true);

            let location;
            location = await getLocation();
            if (!location) {
                throw new Error(t('fc-err-location'));
            }

            let weatherData;
            const cachedWeather = getCachedWeather(location);
            if (cachedWeather !== null) {
                weatherData = cachedWeather;
            }
            else {
                weatherData = await fetchWeather(location);
            }
            if (!weatherData) {
                throw new Error(t('fc-err-fetch'));
            }
            setLocationInfo({ ...location, fromGps: true });
            setWeatherData(weatherData);
            setLastUpdate(new Date(weatherData.time));
            localStorage.setItem(LAST_LOCATION_KEY, JSON.stringify({ ...location, fromGps: true, timestamp: Date.now() }));

        } catch (err) {
            console.error("Weather initialization failed:", err);
            if (weatherData) {
                setWarning(err.message || t('fc-err-fetch-failed'));
            } else {
                setError(err.message || t('fc-err-fetch-failed'));
            }
        } finally {
            setLoading(false);
        }
    };

    // The location button is the only way to the user's own location; the browser asks for permission itself
    const handleUseLocation = () => {
        setOpenPanel(null);
        initializeWeather();
    };

    // The language switcher and the location button would sit over the open search fields
    useEffect(() => {
        document.body.classList.toggle('search-open', openPanel === 'search');
    }, [openPanel]);

    useEffect(() => {
        if (weatherData?.current?.img) {
            setBackgroundImage(weatherData.current.img);
        } else {
            console.warn("weatherData.current.img is undefined. Not setting background image.");
        }
    }, [weatherData?.current?.img]);

    // Reflects whatever this browser is actually subscribed to, not just a localStorage flag
    useEffect(() => {
        if (!isPushSupported()) {
            return;
        }
        let cancelled = false;
        getExistingSubscription().then((subscription) => {
            if (!cancelled) {
                setIsPushSubscribed(subscription !== null);
            }
        });
        return () => {
            cancelled = true;
        };
    }, []);


    const previousLanguage = useRef(i18n.language);
    useEffect(() => {
        if (previousLanguage.current === i18n.language) {
            return;
        }
        previousLanguage.current = i18n.language;
        if (isPushSubscribed) {
            updateAlertLanguage().catch((err) => console.error('Could not update the alert language:', err));
        }
    }, [i18n.language]);

    const handleTogglePush = async () => {
        if (!isPushSupported()) {
            showToast(t('push-unsupported'), 'danger');
            return;
        }

        setIsPushLoading(true);
        try {
            if (isPushSubscribed) {
                await unsubscribeFromWeatherAlerts();
                setIsPushSubscribed(false);
                showToast(t('fc-alerts-off'), 'success');
            } else {
                await subscribeToWeatherAlerts(locationInfo, notifyHour);
                setIsPushSubscribed(true);
                showToast(t('fc-alerts-on'), 'success');
            }
        } catch (err) {
            showToast(err.message || t('toast-something-wrong'), 'danger');
        } finally {
            setIsPushLoading(false);
        }
    };

    // Load saved favorite cities on first render (server if logged in, localStorage otherwise)
    useEffect(() => {
        const initializeFavorites = async () => {
            const list = await loadCityList();
            setFavorites(list);
        };
        initializeFavorites();
    }, []);

    // Listens for the custom "saveFavorites" event 
    useEffect(() => {
        const handleSave = () => saveCityList(favorites);

        document.addEventListener('saveFavorites', handleSave);

        return () => {
            document.removeEventListener('saveFavorites', handleSave);
        };
    }, [favorites]);

    const handleSelectFavorite = (fav) => {
        setOpenPanel(null);
        fetchWeatherDataForCity(fav);
    };

    // Same as un-starring the current city
    const handleRemoveFavorite = (fav) => {
        setFavorites(prev => prev.filter(item => item !== fav));
    };

    const handleSaveFavorites = () => {
        document.dispatchEvent(new CustomEvent('saveFavorites'));
    };

    const handleSelectRecent = (rec) => {
        setOpenPanel(null);
        fetchWeatherDataForCity(rec);
    };

    const togglePanel = (panel) => {
        setOpenPanel(prev => prev === panel ? null : panel);
    };

    // The address bar shows the shareable link of the place on screen, in the current language.
    // The user's own location keeps the plain page address, so reloading finds where they are now.
    useEffect(() => {
        if (!locationInfo) {
            return;
        }
        const path = (!locationInfo.fromGps && buildPlaceLink(locationInfo, i18n.language)) || '/weather.html';
        if (window.location.pathname !== path) {
            window.history.replaceState(null, '', path);
        }
    }, [locationInfo, i18n.language]);

    // The phone's or computer's share menu where there is one, otherwise the link is copied
    const handleShare = async () => {
        const path = buildPlaceLink(locationInfo, i18n.language);
        if (!path) {
            showToast(t('fc-share-unavailable'), 'danger');
            return;
        }
        const url = new URL(path, window.location.origin).href;
        if (navigator.share) {
            try {
                await navigator.share({ title: t('fc-share-title', { place: formatPlace(locationInfo) }), url });
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.error('Sharing failed:', err);
                }
            }
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            showToast(t('fc-link-copied'), 'success');
        } catch {
            showToast(t('fc-share-unavailable'), 'danger');
        }
    };

    // Stored names stay canonical, the translations for what is on screen are fetched on the side (the current city first)
    useEffect(() => {
        translatePlaces([locationInfo, ...recent, ...favorites]);
    }, [locationInfo?.latitude, locationInfo?.longitude, recent, favorites, i18n.language]);

    // Logged in, the account's search history replaces the cached copy shown on first render
    useEffect(() => {
        fetchAccountRecents().then((list) => {
            if (list) {
                setRecent(list);
            }
        });
    }, []);


    // Opens the place a shared link names, or says on the start screen that it wasn't found
    const openLinkedPlace = async (link) => {
        try {
            const place = await findLinkedPlace(link);
            if (!place) {
                throw new Error(t('fc-link-not-found'));
            }
            // Passed as a stored place (English names + coordinates), so its English names aren't remembered as translations
            await fetchWeatherDataForCity({
                name: place.name,
                country: place.country,
                countryCode: place.countryCode,
                region: place.region,
                latitude: place.latitude,
                longitude: place.longitude,
            });
        } catch (err) {
            console.error('Opening the linked place failed:', err);
            setError(err.message);
            setLoading(false);
        }
    };

    // On load: the place a shared link names, otherwise whichever city was last viewed
    useEffect(() => {
        const savedLocation = JSON.parse(localStorage.getItem(LAST_LOCATION_KEY));
        const showSavedLocation = () => fetchWeatherDataForCity({
            name: savedLocation.city,
            country: savedLocation.country,
            countryCode: savedLocation.countryCode,
            region: savedLocation.region,
            latitude: savedLocation.latitude,
            longitude: savedLocation.longitude,
        });

        const link = parsePlaceLink(window.location.pathname);
        if (link) {
            if (savedLocation && !savedLocation.fromGps && isLinkedPlace(savedLocation, link)) {
                showSavedLocation();
            } else {
                openLinkedPlace(link);
            }
            return;
        }

        // A searched city comes back however old, for users with no location permission
        // The user's own location goes through the permission check below, so revoking it is respected.
        if (savedLocation && !savedLocation.fromGps) {
            console.log("Restoring last viewed location from localStorage");
            showSavedLocation();
        } else {
            if (savedLocation) {
                localStorage.removeItem(LAST_LOCATION_KEY);
            }
            shouldLocateOnLoad().then((locate) => {
                if (locate) {
                    initializeWeather();
                } else {
                    setLoading(false);
                }
            });
        }
    }, []);

    const fetchWeatherDataForCity = async ({ name, country, countryCode, state, region, latitude, longitude, suggestion }) => {
        try {
            setError(null);
            setWarning(null);
            setLoading(true);

            let location;
            if (latitude && longitude) {
                location = {
                    city: name,
                    country: country,
                    countryCode: countryCode,
                    region: region,
                    latitude: latitude,
                    longitude: longitude,
                };
            } else {
                const place = suggestion || await findSearchedCity(name, country, state);
                location = await getStoredPlace(place);
                rememberTranslation(location, { city: place.name, country: place.country, region: place.region });
            }

            if (!location) {
                throw new Error(t('fc-err-city-location'));
            }

            let weatherData;
            const cachedWeather = getCachedWeather(location);
            if (cachedWeather !== null) {
                weatherData = cachedWeather;
            }
            else {
                weatherData = await fetchWeather(location);
            }
            if (!weatherData) {
                throw new Error(t('fc-err-fetch'));
            }
            setLocationInfo(location);
            setWeatherData(weatherData);
            setLastUpdate(new Date(weatherData.time));
            localStorage.setItem(LAST_LOCATION_KEY, JSON.stringify({ ...location, timestamp: Date.now() }));
            setRecent(addRecents(location));
        } catch (err) {
            console.error("Weather fetch for city failed:", err);
            if (weatherData) {
                setWarning(err.message || t('fc-err-city-fetch-failed'));
            } else {
                setError(err.message || t('fc-err-city-fetch-failed'));
            }
        } finally {
            setLoading(false);
        }
    };


    // Clicking a day in the daily forecast switches to the hourly view for just that day
    const handleDayClick = (day) => {
        const selectedDate = new Date(day.date);
        const hourlyForSelectedDay = weatherData.hourly.filter(hour => {
            const hourDate = new Date(hour.timestamp);
            return hourDate.getFullYear() === selectedDate.getFullYear() &&
                hourDate.getMonth() === selectedDate.getMonth() &&
                hourDate.getDate() === selectedDate.getDate();
        });
        setSelectedDayHourly(hourlyForSelectedDay);
        setSelectedDate(selectedDate);
        setViewMode('hourly');
    };


    // Shared by both the search icon and pressing Enter in the search inputs. Without a city there is nothing to search for, so nothing happens.
    const handleSearch = (city, country, state = '') => {
        if (city.trim() === '') {
            return;
        }
        setOpenPanel(null);
        if (isSamePlaceText(acceptedSuggestion, city, state, country)) {
            fetchWeatherDataForCity({ suggestion: acceptedSuggestion });
        } else {
            fetchWeatherDataForCity({ name: city, country: country, state: state });
        }
    };

    // Clicking the search icon opens the panel, submits whatever was typed, or closes the panel when no city was typed
    const handleSearchIconClick = () => {
        if (openPanel === 'search' && searchCity.trim() === '') {
            setOpenPanel(null);
        } else if (openPanel === 'search') {
            handleSearch(searchCity, searchCountry, searchState);
        } else {
            setOpenPanel('search');
        }
    };


    // Re-subscribes with the new hour: same endpoint, so the server just updates the existing row
    const handleChangeNotifyHour = async (newHour) => {
        setNotifyHour(newHour);
        if (!isPushSubscribed) {
            return;
        }

        setIsPushLoading(true);
        try {
            await subscribeToWeatherAlerts(locationInfo, newHour);
            showToast(t('fc-alerts-updated'), 'success');
        } catch (err) {
            showToast(err.message || t('toast-something-wrong'), 'danger');
        } finally {
            setIsPushLoading(false);
        }
    };

    if (loading) {
        return <LoadingIndicator />;
    }

    const header = (
        <Header
            onSearch={handleSearch}
            onAcceptSuggestion={setAcceptedSuggestion}
            onToggleFavorites={() => togglePanel('favorites')}
            onToggleSearch={handleSearchIconClick}
            isSearchOpen={openPanel === 'search'}
            isFavoritesOpen={openPanel === 'favorites'}
            favorites={favorites}
            onSelectFavorite={handleSelectFavorite}
            onRemoveFavorite={handleRemoveFavorite}
            onSaveFavorites={handleSaveFavorites}
            searchCity={searchCity}
            onSearchCityChange={(value) => {
                setSearchCity(value);
                setSearchState('');
            }}
            searchState={searchState}
            onSearchStateChange={setSearchState}
            searchCountry={searchCountry}
            onSearchCountryChange={setSearchCountry}
            isPushSubscribed={isPushSubscribed}
            isPushLoading={isPushLoading}
            onTogglePush={handleTogglePush}
            notifyHour={notifyHour}
            onChangeNotifyHour={handleChangeNotifyHour}
            recent={recent}
            isRecentOpen={openPanel === 'recent'}
            onToggleRecent={() => togglePanel('recent')}
            onSelectRecent={handleSelectRecent}
            onClearRecent={() => setRecent(clearRecents())}
        />
    );

    const locationButton = (
        <button type="button" className="location-button" onClick={handleUseLocation} aria-label={t('fc-my-location')}>
            <i className="bi bi-geo-alt-fill" aria-hidden="true"></i>
            <span className="d-none d-sm-inline ms-1">{t('fc-my-location')}</span>
        </button>
    );

    // Nothing to show yet: the start screen, which also shows why a location or search failed
    if (!weatherData) {
        return (
            <>
                {header}
                {locationButton}
                <LocationPrompt error={error} onSearch={() => setOpenPanel('search')} />
            </>
        );
    }

    if (error) {
        return <ErrorMessage error={error} />;
    }

    return (
        <>
            {header}
            {locationButton}

            <div id="main-content">
                <CurrentWeather
                    warning={warning}
                    error={error}
                    locationInfo={locationInfo}
                    weatherData={weatherData}
                    lastUpdate={lastUpdate}
                    Unit={Unit}
                    setUnit={setUnit}
                    isFavorite={isFavorite(locationInfo, favorites)}
                    addToFavorites={() => {
                        if (favorites.length >= MAX_FAVORITES) {
                            showToast(t('fc-favs-full', { max: MAX_FAVORITES }), 'danger');
                            return;
                        }
                        // The server rejects the whole save for one favorite without a name or country, or with one that is too long
                        const { city, country } = locationInfo || {};
                        if (!city || !country || city.length > MAX_FAVORITE_TEXT_LENGTH || country.length > MAX_FAVORITE_TEXT_LENGTH) {
                            showToast(t('fc-favs-name-invalid'), 'danger');
                            return;
                        }
                        const updatedFavorites = [...favorites, { name: locationInfo?.city, country: locationInfo?.country, countryCode: locationInfo?.countryCode, region: locationInfo?.region || undefined, latitude: locationInfo?.latitude, longitude: locationInfo?.longitude }];
                        setFavorites(updatedFavorites);
                    }}
                    removeFromFavorites={() => {
                        setFavorites(favorites.filter(fav => !isSameLocation(fav, locationInfo)));
                    }}
                    onShare={handleShare}
                />
                <div className="flex-grow-1 d-flex flex-column justify-content-end mt-3 mt-lg-4 pt-5">
                    <ViewToggle viewMode={viewMode} setViewMode={setViewMode} />
                    {viewMode === 'daily' ? (
                        <WeatherForecast dailyForecast={weatherData.daily} onDayClick={handleDayClick} Unit={Unit} />
                    ) : (
                        <HourlyForecast
                            hourlyForecast={selectedDayHourly || weatherData.hourly}
                            isToday={selectedDate ? new Date().toDateString() === selectedDate.toDateString() : true}
                            Unit={Unit}
                            dailyForecast={weatherData.daily}
                            onDetailsOpen={() => setOpenPanel(prev => (prev === 'recent' || prev === 'favorites') ? null : prev)}
                            closeDetails={openPanel === 'recent' || openPanel === 'favorites'}
                        />
                    )}
                </div>
            </div>
        </>
    );
}

document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('weather-app');
    if (container) {
        const root = ReactDOM.createRoot(container);
        root.render(<Forecast />);
    } else {
        const newContainer = document.createElement('div');
        newContainer.id = 'weather-app';
        document.body.appendChild(newContainer);

        const root = ReactDOM.createRoot(newContainer);
        root.render(<Forecast />);
    }
});
