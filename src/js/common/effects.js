import AOS from 'aos';
import 'aos/dist/aos.css';
// Registers the data-bs-toggle="collapse" handler the navbar relies on
import 'bootstrap/js/dist/collapse';
import { setTheme, getSavedTheme, getSystemPreferredTheme } from './theme.js';

// Scroll-in animations for the home page
AOS.init({
  startEvent: 'DOMContentLoaded',
  once: true,
  duration: 1000,
  easing: 'ease-in-out',
  mirror: false,
  anchorPlacement: 'top-bottom'
});


// Theme buttons carry data-theme instead of an inline onclick, which the Content-Security-Policy blocks
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-theme]');
  if (button) {
    setTheme(button.dataset.theme);
  }
});

const savedTheme = getSavedTheme();
if (savedTheme) {
  setTheme(savedTheme);
} else {
  const systemPreference = getSystemPreferredTheme();
  setTheme(systemPreference);
}


// Only react to OS theme changes if the user hasn't explicitly set one themselves
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
  if (!getSavedTheme()) {
    if (e.matches) {
      setTheme('dark');
    } else {
      setTheme('default');
    }
  }
});

// Live date/time display on the home page
const current_date = document.getElementById('current-date');
const current_time = document.getElementById('current-time');

if (current_date && current_time) {
  let date = new Date();
  let options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  current_date.innerHTML = date.toLocaleDateString('en-GB', options);

  const showTime = () => {
    current_time.innerHTML = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  };
  showTime();
  setInterval(showTime, 1000);
}




