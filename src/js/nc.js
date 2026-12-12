// The visitor's choice to leave data under non-commercial licences out of the site.
import { store } from './store.js';

export const hidingNC = () => typeof localStorage !== 'undefined' && store.pref('hideNC') === true;
export const setHidingNC = (hide) => store.pref('hideNC', hide);
