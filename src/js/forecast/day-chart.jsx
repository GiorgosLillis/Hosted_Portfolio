import { useTranslation } from 'react-i18next';
import { formatters } from './functions';

// Vertical bands of the 0-100 drawing box: the temperature line on top, the rain chance bars along the bottom
const LINE_TOP = 18;
const LINE_BOTTOM = 62;
const RAIN_MAX_HEIGHT = 30;

// Temperature line and rain chance bars for one day, with the hours shown in the cards highlighted.
// The drawing stretches to any width, so labels are HTML placed by percentage instead of SVG text.
export default function DayChart({ hours, Unit, highlightFrom, highlightTo }) {
    const { t } = useTranslation();
    const temps = hours.map((hour) => hour.temp).filter((temp) => temp != null);
    if (temps.length < 2) {
        return null;
    }

    const count = hours.length;
    const min = Math.min(...temps);
    const max = Math.max(...temps);
    const xOf = (index) => ((index + 0.5) / count) * 100;
    const yOf = (temp) => LINE_BOTTOM - ((temp - min) / (max - min || 1)) * (LINE_BOTTOM - LINE_TOP);

    const points = hours
        .map((hour, index) => (hour.temp == null ? null : `${xOf(index)},${yOf(hour.temp)}`))
        .filter(Boolean)
        .join(' ');
    const maxIndex = hours.findIndex((hour) => hour.temp === max);
    const minIndex = hours.findIndex((hour) => hour.temp === min);
    const axisHours = hours
        .map((hour, index) => ({ hour, index, hourOfDay: new Date(hour.timestamp).getHours() }))
        .filter(({ hourOfDay }) => hourOfDay % 3 === 0);
    const barWidth = 100 / count;

    return (
        <figure
            className="day-chart mx-auto mb-0"
            role="img"
            aria-label={t('fc-chart-aria', { min: formatters.temperature(min, Unit), max: formatters.temperature(max, Unit) })}
        >
            <div className="day-chart-plot" aria-hidden="true">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
                    {highlightTo > highlightFrom && (
                        <rect
                            className="day-chart-window"
                            x={(highlightFrom / count) * 100}
                            y="0"
                            width={((highlightTo - highlightFrom) / count) * 100}
                            height="100"
                        />
                    )}
                    {hours.map((hour, index) => (hour.precipitationProbability > 0 && (
                        <rect
                            key={hour.timestamp}
                            className="day-chart-rain"
                            x={index * barWidth + barWidth * 0.15}
                            y={100 - hour.precipitationProbability * (RAIN_MAX_HEIGHT / 100)}
                            width={barWidth * 0.7}
                            height={hour.precipitationProbability * (RAIN_MAX_HEIGHT / 100)}
                        />
                    )))}
                    <polyline className="day-chart-line" points={points} />
                </svg>
                <span className="day-chart-label" style={{ left: `${xOf(maxIndex)}%`, top: `${yOf(max)}%` }}>
                    {formatters.temperature(max, Unit)}
                </span>
                {minIndex !== maxIndex && (
                    <span className="day-chart-label is-low" style={{ left: `${xOf(minIndex)}%`, top: `${yOf(min)}%` }}>
                        {formatters.temperature(min, Unit)}
                    </span>
                )}
            </div>
            <div className="day-chart-axis" aria-hidden="true">
                {/* Every 3 hours, phones only fit every 6 */}
                {axisHours.map(({ hour, index, hourOfDay }) => (
                    <span
                        key={hour.timestamp}
                        className={hourOfDay % 6 === 0 ? '' : 'd-none d-md-block'}
                        style={{ left: `${xOf(index)}%` }}
                    >
                        {formatters.time(hour.timestamp)}
                    </span>
                ))}
            </div>
            <figcaption className="day-chart-legend d-flex justify-content-center gap-3 mt-1" aria-hidden="true">
                <span><span className="swatch-line me-1"></span>{t('fc-chart-temperature')}</span>
                <span><span className="swatch-rain me-1"></span>{t('fc-rain-chance-label')}</span>
            </figcaption>
        </figure>
    );
}
