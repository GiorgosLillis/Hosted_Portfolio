import { useState, useEffect, useRef, memo, React } from 'react';
import '../../css/card.css'
import {
    formatters, getUvIndexWarning, getHumidityWaring, getWindSpeedWarning, getWindDirection, getPM10Warning, getPM2_5Warning,
    getCarbonMonoxideWarning, getNitrogenDioxideWarning, getOzoneWarning, getSulphurDioxideWarning, useScrollEffect, useVisibleCards, RainChance
} from './functions';
import { useIntersectionObserver } from './useIntersectionObserver';
import DayChart from './day-chart.jsx';
import { useTranslation } from 'react-i18next';
import { conditionLabel } from '../common/i18n.js';

// Full detail panel shown when an hourly card is clicked, weather + air quality with warning icons where relevant
const HourDetails = ({ hour, onClose, Unit }) => {
    const closeButtonRef = useRef(null);
    const { t } = useTranslation();

    // This component stays mounted the whole time (it just renders null when there's no
    // selected hour), so focus-on-open has to key off `hour` itself, not run once on mount
    useEffect(() => {
        if (hour) {
            closeButtonRef.current?.focus();
        }
    }, [hour]);

    if (!hour) return null;

    const handleKeyDown = (event) => {
        if (event.key === 'Escape') {
            onClose();
        }
    };

    const ItemPropWeather = 'list-item col-6 col-md-4 col-lg-12 d-flex justify-content-start';
    const ItemPropAQI = 'list-item col-4 col-md-3 col-lg-12 d-flex justify-content-start';
    const ItemMargin = 'ms-2 ms-md-0 me-md-3 d-flex align-items-center';

    return (
        <>
            <div className='h-100 hour-details ' onKeyDown={handleKeyDown}>
                <button ref={closeButtonRef} onClick={onClose} className="btn-close btn-close-white" aria-label={t('close')}></button>
                <h3 className="mt-3 mb-4 mb-xl-5">{formatters.time(hour.timestamp)}</h3>
                <h4 className="my-3 ">{t('fc-details-weather')}</h4>
                <ul className="list-unstyled d-flex flex-row flex-wrap justify-content-start align-items-start mb-2 mb-lg-3 mb-xl-4">
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-temperature', { value: formatters.temperature(hour.temp, Unit) })}</p></li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-feels-like', { value: formatters.temperature(hour.apparentTemperature, Unit) })}</p></li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-condition', { value: conditionLabel(hour.code, hour.condition) })}</p></li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-humidity', { value: hour.humidity })}</p>{getHumidityWaring(hour.humidity)}</li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-wind-direction', { value: getWindDirection(hour.windDirection) })}</p></li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-wind-speed', { value: formatters.windSpeed(hour.windSpeed, Unit) })}</p>{getWindSpeedWarning(hour.windSpeed)}</li>
                    <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-uv', { value: hour.uvIndex })}</p>{getUvIndexWarning(hour.uvIndex)}</li>
                    {hour.precipitationProbability != null && (
                        <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-rain-chance', { value: Math.round(hour.precipitationProbability) })}</p></li>
                    )}
                    {hour.precipitation != null && (
                        <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-precipitation', { value: hour.precipitation })}</p></li>
                    )}
                </ul>
                <h4 className="my-3">{t('fc-details-air')}</h4>
                <ul className="list-unstyled d-flex flex-row flex-wrap justify-content-start align-items-start">
                    {!hour?.airQuality ? (
                        <li className={ItemPropWeather}><p className={ItemMargin}>{t('fc-no-air')}</p></li>
                    ) : (
                        <>
                            <li className={ItemPropAQI}><p className={ItemMargin}>PM10: {hour.airQuality.pm10}</p>{getPM10Warning(hour.airQuality.pm10)}</li>
                            <li className={ItemPropAQI}><p className={ItemMargin}>PM2.5: {hour.airQuality.pm2_5}</p>{getPM2_5Warning(hour.airQuality.pm2_5)}</li>
                            <li className={ItemPropAQI}><p className={ItemMargin}>CO: {hour.airQuality.carbonMonoxide}</p>{getCarbonMonoxideWarning(hour.airQuality.carbonMonoxide)}</li>
                            <li className={ItemPropAQI}><p className={ItemMargin}>NO2: {hour.airQuality.nitrogenDioxide}</p>{getNitrogenDioxideWarning(hour.airQuality.nitrogenDioxide)}</li>
                            <li className={ItemPropAQI}><p className={ItemMargin}>O3: {hour.airQuality.ozone}</p>{getOzoneWarning(hour.airQuality.ozone)}</li>
                            <li className={ItemPropAQI}><p className={ItemMargin}>SO2: {hour.airQuality.sulphurDioxide}</p>{getSulphurDioxideWarning(hour.airQuality.sulphurDioxide)}</li>
                        </>
                    )}
                </ul>
            </div>
        </>
    );
};

// Individual hourly forecast card component
const HourlyForecastCard = memo(({ hour, onClick, Unit, isVisible }) => {
    const { t } = useTranslation();
    const [ref, isIntersecting] = useIntersectionObserver({ threshold: 0.1 });
    // == null, not falsy: 0° is a real temperature
    if (!hour || !hour.time || hour.temp == null || !hour.icon) {
        return <div className="p-4">{t('fc-no-hourly')}</div>;
    }

    return (
        <button type="button" ref={ref} tabIndex={isVisible ? 0 : -1} aria-hidden={!isVisible} className={`card-button-reset d-flex justify-content-center align-items-center card-fade-in ${isIntersecting ? 'is-visible' : ''}`} onClick={onClick} aria-label={t('fc-hourly-aria')}>
            <div className="card text-white card-daily mb-3 daily-card col-12 rounded-3">
                <div className="card-body text-center py-2 px-0 d-flex flex-column justify-content-center align-items-center">
                    <h4 className="card-title mb-1">{formatters.time(hour.timestamp)}</h4>
                    <img
                        src={hour.icon}
                        alt={conditionLabel(hour.code, hour.condition)}
                        className="weather-icon my-2"
                    />
                    <p className="card-text mb-0">{formatters.temperature(hour.temp, Unit)}</p>
                    <RainChance value={hour.precipitationProbability} />
                </div>
            </div>
        </button>
    );
});

// The empty case is decided here, so every hook of the carousel runs on every render, in the same order
export function HourlyForecast(props) {
    const { t } = useTranslation();
    if (!props.hourlyForecast || props.hourlyForecast.length === 0) {
        return <div className="p-4">{t('fc-no-hourly-forecast')}</div>;
    }
    return <HourlyCarousel {...props} />;
}

function HourlyCarousel({ hourlyForecast, Unit, dailyForecast, onDetailsOpen, closeDetails }) {
    const { t } = useTranslation();
    const visibleCards = useVisibleCards();
    const cardWidth = 100 / visibleCards;
    const [selectedHour, setSelectedHour] = useState(null);
    const scrollRef = useScrollEffect(selectedHour !== null);
    const lastClickedCardRef = useRef(null);

    const handleHourClick = (hour, event) => {
        lastClickedCardRef.current = event.currentTarget;
        setSelectedHour(hour);
        onDetailsOpen?.();
    };

    // The parent asks for the details to close when another side panel opens
    useEffect(() => {
        if (closeDetails) {
            setSelectedHour(null);
        }
    }, [closeDetails]);

    const handleCloseDetails = () => {
        setSelectedHour(null);
        lastClickedCardRef.current?.focus();
    };

    // Pick the card of the hour next to current time for any day selected
    const [startIndex, setStartIndex] = useState(() => {
        const now = new Date();
        const firstDate = new Date(hourlyForecast[0].timestamp);
        const lastDate = new Date(hourlyForecast[hourlyForecast.length - 1].timestamp);
        const isSingleDay = firstDate.getFullYear() === lastDate.getFullYear() &&
            firstDate.getMonth() === lastDate.getMonth() &&
            firstDate.getDate() === lastDate.getDate();

        const initialIndex = isSingleDay
            ? hourlyForecast.findIndex((hour) => new Date(hour.timestamp).getHours() >= now.getHours())
            : hourlyForecast.findIndex((hour) => new Date(hour.timestamp).getTime() >= now.getTime());

        return initialIndex === -1 ? hourlyForecast.length : initialIndex;
    });

    // Snaps forward to the next multiple of the card count, so the carousel aligns on a 4 (or 6) hour boundary
    const handleNextHours = () => {
        let i = startIndex + 1;
        while (i % visibleCards !== 0 && i < hourlyForecast.length) {
            i++;
        }
        const maxStart = Math.max(0, hourlyForecast.length - visibleCards);
        setStartIndex(Math.min(Math.max(i, 0), maxStart));
    };

    const handlePreviousHours = () => {
        let i = startIndex - 1;
        while (i > 0 && i % visibleCards !== 0) {
            i--;
        }
        setStartIndex(i);
    };

    const [touchStartX, setTouchStartX] = useState(0);
    const handleTouchStart = (e) => {
        setTouchStartX(e.touches[0].clientX);
    };

    const handleTouchEnd = (e) => {
        const touchEndX = e.changedTouches[0].clientX;
        const swipeDistance = touchStartX - touchEndX;
        const swipeThreshold = 50; // Minimum distance for a recognized swipe

        if (swipeDistance > swipeThreshold) {
            handleNextHours();
        } else if (swipeDistance < -swipeThreshold) {
            handlePreviousHours();
        }
    };


    const visibleHours = hourlyForecast.slice(startIndex, startIndex + visibleCards);
    if (visibleHours.length === 0) {
        return <div className="p-4">{t('fc-no-more-hourly')}</div>;
    }

    const currentDayTimestamp = visibleHours[0].timestamp;
    const currentDayDate = new Date(currentDayTimestamp);

    const dailyDataForCurrentDay = dailyForecast.find(day => {
        const dayDate = new Date(day.date);
        return dayDate.getFullYear() === currentDayDate.getFullYear() &&
            dayDate.getMonth() === currentDayDate.getMonth() &&
            dayDate.getDate() === currentDayDate.getDate();
    });

    const formattedDate = `${currentDayDate.getDate()}/${currentDayDate.getMonth() + 1}/${currentDayDate.getFullYear()}`;

    // The chart covers the day of the first card on screen, the cards' hours are highlighted on it
    const isCurrentDay = (hour) => new Date(hour.timestamp).toDateString() === currentDayDate.toDateString();
    const dayStart = hourlyForecast.findIndex(isCurrentDay);
    const dayHours = hourlyForecast.filter(isCurrentDay);
    const highlightFrom = startIndex - dayStart;
    const highlightTo = Math.min(highlightFrom + visibleCards, dayHours.length);

    let sunrise = null;
    let sunset = null;

    if (dailyDataForCurrentDay) {
        sunrise = formatters.time(dailyDataForCurrentDay.sunrise);
        sunset = formatters.time(dailyDataForCurrentDay.sunset);
    }

    return (
        <>
            <h2 className='mx-auto mb-2'>{formattedDate}</h2>
            {sunrise && sunset && (
                <h3 className='mx-auto mb-2' id='day-duration'>{t('fc-sun', { sunrise, sunset })}</h3>
            )}
            <div className="row justify-content-center mx-0 mt-2">
                <div className="col-12 col-md-10 col-lg-8 col-xl-6">
                    <DayChart hours={dayHours} Unit={Unit} highlightFrom={highlightFrom} highlightTo={highlightTo} />
                </div>
            </div>
            <section ref={scrollRef} className="row d-flex flex-row justify-content-center align-items-center daily-row my-3 mx-0">
                <div className='col-1 col-lg-2 d-none d-md-flex justify-content-end'>
                    <button
                        className="btn btn-link p-0 text-white col-4 nav-button"
                        disabled={startIndex === 0}
                        onClick={handlePreviousHours}
                        aria-label={t('fc-prev-hours')}>
                        <i className="bi bi-caret-left-fill" aria-hidden="true"
                            style={{ fontSize: '30px', textShadow: '2px 2px 4px rgba(0,0,0,0.5)' }}>
                        </i>
                    </button>

                </div>
                <div
                    className="col-12 col-md-10 col-lg-8 col-xl-6"
                    style={{ overflow: 'hidden' }}
                    onTouchStart={!selectedHour ? handleTouchStart : null}
                    onTouchEnd={!selectedHour ? handleTouchEnd : null}
                >
                    <div
                        style={{
                            display: 'flex',
                            transition: 'transform 0.3s ease-in-out',
                            transform: `translateX(-${startIndex * cardWidth}%)`,
                        }}
                    >
                        {hourlyForecast.map((hour, index) => (
                            <div key={index} style={{ flex: `0 0 ${cardWidth}%`, padding: '0 15px' }}>
                                <HourlyForecastCard
                                    hour={hour}
                                    onClick={(event) => handleHourClick(hour, event)}
                                    Unit={Unit}
                                    isVisible={index >= startIndex && index < startIndex + visibleCards}
                                />
                            </div>
                        ))}
                    </div>
                </div>
                <div className='col-1 col-lg-2 d-none d-md-flex justify-content-start'>
                    <button
                        className="btn btn-link p-0 text-white col-4 nav-button"
                        disabled={startIndex + visibleCards >= hourlyForecast.length}
                        onClick={handleNextHours}
                        aria-label={t('fc-next-hours')}>
                        <i className="bi bi-caret-right-fill" aria-hidden="true"
                            style={{ fontSize: '30px', textShadow: '2px 2px 4px rgba(0,0,0,0.5)' }}>
                        </i>
                    </button>
                </div>
            </section>
            <div className="hour-details-container">
                <HourDetails hour={selectedHour} onClose={handleCloseDetails} Unit={Unit} />
            </div>
        </>

    );
}

export default HourlyForecast;