import React, { useEffect, useRef, useState } from 'react';
import Favorites from './favorite.jsx';
import Recent from './recent.jsx';
import { useTranslation } from 'react-i18next';
import { syncNavbarHeight } from '../common/i18n.js';
import { getCitySuggestions, pickTopSuggestion, MIN_SUGGESTION_LENGTH } from '../weather/weather-api.js';

const buildHourOptions = (language) => Array.from({ length: 24 }, (_, hour) => ({
    value: hour,
    label: new Date(2000, 0, 1, hour).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
}));

// Touch screens have no Tab key and their keyboards suggest words already, so the grey suggestions are desktop only
const suggestionsEnabled = () => !window.matchMedia?.('(pointer: coarse)').matches;

// An input with the rest of a suggestion drawn after the typed text in grey. Clicking the grey part accepts it too.
const GhostInput = ({ inputRef, id, value, ghost, onChange, onKeyDown, onAccept, label, maxLength }) => (
    <div className="ghost-field">
        <input
            ref={inputRef}
            type="text"
            className="form-control fs-5"
            id={id}
            value={value}
            placeholder={ghost ? '' : label}
            aria-label={label}
            maxLength={maxLength}
            autoComplete="off"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
        />
        {ghost && (
            <div className="ghost-text fs-5" aria-hidden="true">
                <span className="ghost-typed">{value}</span>
                <span
                    className="ghost-rest"
                    // mousedown instead of click, so the input keeps focus
                    onMouseDown={(e) => {
                        e.preventDefault();
                        onAccept();
                    }}
                >{ghost}</span>
            </div>
        )}
    </div>
);

// City, optional state/region and country search inputs, submits on Enter.
// The best match for what is typed shows as grey text in all three, Tab (or → at the end of the text) fills them in.
const Search = ({ city, onCityChange, state, onStateChange, country, onCountryChange, onSearch, onAcceptSuggestion, onClose }) => {
    const cityInputRef = useRef(null);
    const lookupTimer = useRef(null);
    const latestQuery = useRef('');
    const [suggestions, setSuggestions] = useState([]);
    const { t } = useTranslation();

    const topMatch = pickTopSuggestion(suggestions, city, state, country);
    const cityGhost = topMatch ? topMatch.name.slice(city.length) : '';
    const stateGhost = topMatch ? topMatch.region.slice(state.length) : '';
    const countryGhost = topMatch ? topMatch.country.slice(country.length) : '';
    const hasGhost = cityGhost !== '' || stateGhost !== '' || countryGhost !== '';

    // Moves focus into the panel the moment it opens
    useEffect(() => {
        cityInputRef.current?.focus();
        return () => clearTimeout(lookupTimer.current);
    }, []);

    // Looks up once typing pauses, and drops an answer that arrives after the text has changed
    const handleCityChange = (value) => {
        onCityChange(value);
        clearTimeout(lookupTimer.current);
        latestQuery.current = value;
        if (!suggestionsEnabled() || value.trim().length < MIN_SUGGESTION_LENGTH) {
            setSuggestions([]);
            return;
        }
        lookupTimer.current = setTimeout(async () => {
            try {
                const found = await getCitySuggestions(value);
                if (latestQuery.current === value) {
                    setSuggestions(found);
                }
            } catch (err) {
                console.error('City suggestions failed:', err);
            }
        }, 300);
    };

    const acceptSuggestion = () => {
        onCityChange(topMatch.name);
        onStateChange(topMatch.region);
        onCountryChange(topMatch.country);
        onAcceptSuggestion(topMatch);
    };

    const handleKeyDown = (event) => {
        const { selectionStart, selectionEnd, value } = event.target;
        const caretAtEnd = selectionStart === value.length && selectionEnd === value.length;
        if (hasGhost && ((event.key === 'Tab' && !event.shiftKey) || (event.key === 'ArrowRight' && caretAtEnd))) {
            event.preventDefault();
            acceptSuggestion();
        } else if (event.key === 'Enter') {
            onSearch(city, country, state);
        } else if (event.key === 'Escape') {
            onClose();
        }
    };

    return (
        <section
            id="search-section"
            className="search-section-visible d-flex justify-content-end"
        >
            <GhostInput
                inputRef={cityInputRef}
                id="city-input"
                label={t('fc-enter-city')}
                value={city}
                ghost={cityGhost}
                onChange={handleCityChange}
                onKeyDown={handleKeyDown}
                onAccept={acceptSuggestion}
            />
            <GhostInput
                id="state-input"
                label={t('fc-enter-state')}
                value={state}
                ghost={stateGhost}
                maxLength={100}
                onChange={onStateChange}
                onKeyDown={handleKeyDown}
                onAccept={acceptSuggestion}
            />
            <GhostInput
                id="country-input"
                label={t('fc-enter-country')}
                value={country}
                ghost={countryGhost}
                onChange={onCountryChange}
                onKeyDown={handleKeyDown}
                onAccept={acceptSuggestion}
            />
            {/* The grey text is hidden from screen readers, this announces the same suggestion */}
            <span className="visually-hidden" aria-live="polite">
                {hasGhost ? t('fc-suggestion-hint', { place: [topMatch.name, topMatch.region, topMatch.country].filter(Boolean).join(', ') }) : ''}
            </span>
        </section>
    );
};

// Top nav bar for the weather page, also owns which panel (search/favorites) is open
const Header = ({
    onSearch,
    onAcceptSuggestion,
    onToggleFavorites,
    onToggleSearch,
    isSearchOpen,
    isFavoritesOpen,
    favorites,
    onSelectFavorite,
    onRemoveFavorite,
    onSaveFavorites,
    searchCity,
    onSearchCityChange,
    searchCountry,
    onSearchCountryChange,
    searchState,
    onSearchStateChange,
    isPushSubscribed,
    isPushLoading,
    onTogglePush,
    notifyHour,
    onChangeNotifyHour,
    isRecentOpen,
    recent,
    onSelectRecent,
    onClearRecent,
    onToggleRecent
}) => {
    const { t, i18n } = useTranslation();
    const hourOptions = buildHourOptions(i18n.language);

    const handleSearchFromPanel = (city, country, state) => {
        onSearch(city, country, state);
    };

    // The language switcher is positioned from the navbar's height, which changes once the alert time appears under the bell
    useEffect(() => {
        syncNavbarHeight();
    }, [isPushSubscribed, i18n.language]);

    const searchToggleRef = useRef(null);
    const favoritesToggleRef = useRef(null);
    const recentToggleRef = useRef(null);

    // Returns focus to the toggle button once its panel closes
    const wasSearchOpen = useRef(isSearchOpen);
    useEffect(() => {
        if (wasSearchOpen.current && !isSearchOpen) {
            searchToggleRef.current?.focus();
        }
        wasSearchOpen.current = isSearchOpen;
    }, [isSearchOpen]);

    const wasFavoritesOpen = useRef(isFavoritesOpen);
    useEffect(() => {
        if (wasFavoritesOpen.current && !isFavoritesOpen) {
            favoritesToggleRef.current?.focus();
        }
        wasFavoritesOpen.current = isFavoritesOpen;
    }, [isFavoritesOpen]);

    const wasRecentOpen = useRef(isRecentOpen);
    useEffect(() => {
        if (wasRecentOpen.current && !isRecentOpen) {
            recentToggleRef.current?.focus();
        }
        wasRecentOpen.current = isRecentOpen;
    }, [isRecentOpen]);

    return (
        <header className="sticky-top">
            <nav id="navbar" className="navbar navbar-expand d-flex align-items-start">
                <section className="container-fluid d-flex justify-content-end align-items-center px-0 py-2">
                    <ul className="navbar-nav d-flex align-items-center flex-row">
                        <li className="nav-item mx-2 mx-md-3 d-flex flex-column align-items-center">
                            <button
                                onClick={onTogglePush}
                                className="icon-button nav-button"
                                aria-label={isPushSubscribed ? t('fc-alerts-disable') : t('fc-alerts-enable')}
                                aria-pressed={isPushSubscribed}
                                disabled={isPushLoading}
                            >
                                <i className={`bi ${isPushSubscribed ? 'bi-bell-fill' : 'bi-bell'}`} aria-hidden="true"></i>
                            </button>
                            {isPushSubscribed && (
                                <select
                                    className="form-select form-select-sm hour-dropdown"
                                    value={notifyHour}
                                    onChange={(e) => onChangeNotifyHour(parseInt(e.target.value, 10))}
                                    disabled={isPushLoading}
                                    aria-label={t('fc-alert-time')}
                                >
                                    {hourOptions.map(({ value, label }) => (
                                        <option key={value} value={value}>{label}</option>
                                    ))}
                                </select>
                            )}
                        </li>
                        <li className="nav-item mx-2 mx-md-3">
                            <button ref={recentToggleRef} onClick={onToggleRecent} className="icon-button nav-button" aria-label={t('fc-recent-aria')} aria-expanded={isRecentOpen} aria-controls="recent-section">
                                <i className="bi bi-clock-history" aria-hidden="true"></i>
                            </button>
                        </li>
                        <li className="nav-item mx-2 mx-md-3">
                            <button onClick={onSaveFavorites} className="icon-button nav-button" aria-label={t('fc-save-favorites')}>
                                <i className="bi bi-cloud-upload-fill" aria-hidden="true"></i>
                            </button>
                        </li>
                        <li className="nav-item mx-2 mx-md-3">
                            <button ref={favoritesToggleRef} onClick={onToggleFavorites} className="icon-button nav-button" aria-label={t('fc-show-favorites')} aria-expanded={isFavoritesOpen} aria-controls="favorite-section">
                                <i className="bi bi-star-fill" aria-hidden="true"></i>
                            </button>
                        </li>
                        <li className="nav-item mx-2 mx-md-3">
                            <button ref={searchToggleRef} onClick={onToggleSearch} className="icon-button nav-button" aria-label={t('fc-search-aria')} aria-expanded={isSearchOpen} aria-controls="search-section">
                                <i className="bi bi-search" aria-hidden="true"></i>
                            </button>
                        </li>

                        <li className="nav-item mx-2 mx-md-3">
                            <a className="icon-button nav-button" href="/profile.html" aria-label={t('fc-profile-aria')} target="_blank" rel="noopener noreferrer">
                                <i className="bi bi-person-fill" aria-hidden="true"></i>
                            </a>
                        </li>
                        <li className="nav-item mx-2 mx-md-3">
                            <a className="icon-button nav-button" href="/index.html" aria-label={t('home-aria')}>
                                <i className="bi bi-house-door-fill" aria-hidden="true"></i>
                            </a>
                        </li>
                    </ul>
                </section>
            </nav>
            {isSearchOpen && (
                <Search
                    city={searchCity}
                    onCityChange={onSearchCityChange}
                    state={searchState}
                    onStateChange={onSearchStateChange}
                    country={searchCountry}
                    onCountryChange={onSearchCountryChange}
                    onSearch={handleSearchFromPanel}
                    onAcceptSuggestion={onAcceptSuggestion}
                    onClose={onToggleSearch}
                />
            )}
            {isFavoritesOpen && (
                <Favorites
                    favorites={favorites}
                    onSelectFavorite={onSelectFavorite}
                    onRemoveFavorite={onRemoveFavorite}
                    onClose={onToggleFavorites}
                />
            )}
            {isRecentOpen && (
                <Recent
                    recent={recent}
                    onSelectRecent={onSelectRecent}
                    onClear={onClearRecent}
                    onClose={onToggleRecent}
                />
            )}
        </header>
    );
};

export default Header;
