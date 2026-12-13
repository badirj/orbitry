/** Storage key for the chosen theme. Light is the default; only "dark" is stored. */
export const THEME_KEY = 'orbitry:theme';

/** Runs before the page paints, so a dark-theme user never sees a light flash. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}`;
