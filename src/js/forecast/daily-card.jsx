import React, { memo } from 'react';
import '../../css/card.css'
import { formatters, useScrollEffect, useVisibleCards, RainChance } from './functions';
import { useIntersectionObserver } from './useIntersectionObserver';
import { useTranslation } from 'react-i18next';
import { conditionLabel } from '../common/i18n.js';

// Individual daily forecast card component
const DailyForecastCard = memo(({ day, onClick, Unit, isVisible }) => {
    const [ref, isIntersecting] = useIntersectionObserver({ threshold: 0.1 });
    const { t } = useTranslation();

    // == null, not falsy: 0° is a real temperature
    if (!day || !day.date || day.tempMax == null || day.tempMin == null) {
        return <div className="p-4">{t('fc-no-daily')}</div>;
    }
    // Format the date as "DD//MM"
    const date = new Date(day.date);
    let Day = date.getDate();
    let month = date.getMonth() + 1;
    let formattedDate = `${Day}/${month}`;

    return (
        // Off-screen cards must be untabbable
        <button type="button" ref={ref} tabIndex={isVisible ? 0 : -1} aria-hidden={!isVisible} className={`card-button-reset d-flex justify-content-center align-items-center card-fade-in ${isIntersecting ? 'is-visible' : ''}`} onClick={onClick} aria-label={t('fc-daily-aria')}>
            <div className="card text-white card-daily mb-3 daily-card col-12 rounded-3">
                <div className="card-body text-center py-2 px-0 d-flex flex-column justify-content-center align-items-center">
                    <h4 className="card-title mb-1">{formattedDate}</h4>
                    <img
                        src={day.icon}
                        alt={conditionLabel(day.code, day.condition)}
                        className="weather-icon my-2"
                    />
                    <div className='d-flex flex-column flex-md-row justify-content-around align-items-center mt-1 w-100'>
                        <p className="card-text mb-0">{formatters.temperature(day.tempMin, Unit)}</p>
                        <p className="card-text mb-0">{formatters.temperature(day.tempMax, Unit)}</p>
                    </div>
                    <RainChance value={day.precipitationProbability} />
                </div>
            </div>
        </button>

    );
});

// The empty case is decided here, so every hook of the carousel runs on every render, in the same order
export function WeatherForecast(props) {
    const { t } = useTranslation();
    if (!props.dailyForecast || props.dailyForecast.length === 0) {
        return <div className="p-4">{t('fc-no-daily-forecast')}</div>;
    }
    return <DailyCarousel {...props} />;
}

// Horizontally scrollable carousel of 4 days at a time (6 on wide screens), navigable by arrow buttons, swipe, or scroll
function DailyCarousel({ dailyForecast, onDayClick, Unit }) {
    const { t } = useTranslation();
    const visibleCards = useVisibleCards();
    const scrollRef = useScrollEffect();
    const [startIndex, setStartIndex] = React.useState(0);
    const [touchStartX, setTouchStartX] = React.useState(0);
    // Growing the window from 4 to 6 cards could leave empty slots at the end, so the start is pulled back
    const firstShown = Math.min(startIndex, Math.max(0, dailyForecast.length - visibleCards));
    const cardWidth = 100 / visibleCards;

    // Swipe left/right on mobile moves the carousel one day at a time
    const handleTouchStart = (e) => {
        setTouchStartX(e.touches[0].clientX);
    };

    const handleTouchEnd = (e) => {
        const touchEndX = e.changedTouches[0].clientX;
        const swipeDistance = touchStartX - touchEndX;
        const swipeThreshold = 50; // Minimum distance for a recognized swipe

        if (swipeDistance > swipeThreshold && firstShown + visibleCards < dailyForecast.length) {
            setStartIndex(firstShown + 1);
        } else if (swipeDistance < -swipeThreshold && firstShown > 0) {
            setStartIndex(firstShown - 1);
        }
    };

    // Display weeek range as "DD/MM/YYYY - DD/MM/YYYY"
    const firstDayOfWeek = new Date(dailyForecast[0].date);
    const lastDayOfWeek = new Date(dailyForecast[dailyForecast.length - 1].date);
    const WeekStart = `${firstDayOfWeek.getDate().toString()}/${(firstDayOfWeek.getMonth() + 1).toString()}/${firstDayOfWeek.getFullYear().toString()}`;
    const WeekEnd = `${lastDayOfWeek.getDate().toString()}/${(lastDayOfWeek.getMonth() + 1).toString()}/${lastDayOfWeek.getFullYear().toString()}`;
    const formattedWeekRange = `${WeekStart} - ${WeekEnd}`;

    return (
        <>
            <h2 className='mx-auto mb-0'>{formattedWeekRange}</h2>
            <section ref={scrollRef} className="row d-flex flex-row justify-content-center align-items-center daily-row my-3 mx-0">
                <div className='col-1 col-lg-2 d-none d-md-flex justify-content-end'>
                    <button
                        className="btn btn-link p-0 text-white col-4 nav-button"
                        disabled={firstShown === 0}
                        onClick={() => setStartIndex(firstShown - 1)}
                        aria-label={t('fc-prev-hours')}>
                        <i className="bi bi-caret-left-fill" aria-hidden="true"
                            style={{ fontSize: '30px', textShadow: '2px 2px 4px rgba(0,0,0,0.5)' }}>
                        </i>
                    </button>

                </div>
                <div
                    className="col-12 col-md-10 col-lg-8 col-xl-6 "
                    style={{ overflow: 'hidden' }}
                    onTouchStart={handleTouchStart}
                    onTouchEnd={handleTouchEnd}
                >
                    <div
                        style={{
                            display: 'flex',
                            transition: 'transform 0.3s ease-in-out',
                            transform: `translateX(-${firstShown * cardWidth}%)`,
                        }}
                    >
                        {dailyForecast.map((day, index) => (
                            <div key={index} style={{ flex: `0 0 ${cardWidth}%`, padding: '0 15px' }}>
                                <DailyForecastCard
                                    day={day}
                                    onClick={() => onDayClick(day)}
                                    Unit={Unit}
                                    isVisible={index >= firstShown && index < firstShown + visibleCards}
                                />
                            </div>
                        ))}
                    </div>
                </div>
                <div className='col-1 col-lg-2 d-none d-md-flex justify-content-start'>
                    <button
                        className="btn btn-link p-0 text-white col-4 nav-button"
                        disabled={firstShown + visibleCards >= dailyForecast.length}
                        onClick={() => setStartIndex(firstShown + 1)}
                        aria-label={t('fc-next-hours')}>
                        <i className="bi bi-caret-right-fill" aria-hidden="true"
                            style={{ fontSize: '30px', textShadow: '2px 2px 4px rgba(0,0,0,0.5)' }}>
                        </i>
                    </button>
                </div>
            </section>
        </>
    );
}

export default WeatherForecast;