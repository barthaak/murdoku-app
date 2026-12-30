// Going from screen to screen (the address after # says which one is shown; app.js shows it).

// How many screens deep we are inside the app, kept in each history entry: the phone's back button goes back
// through them like the browser's back button does, and only leaves the app from the home screen.
export let navDepth = -1;
export function trackDepth() {
  const st = history.state || {};
  if (typeof st.murdokuDepth !== 'number') history.replaceState({ ...st, murdokuDepth: navDepth + 1 }, '');
  navDepth = history.state.murdokuDepth;
}

let show = () => {};
// app.js says how the current address is shown
export const onRoute = (fn) => { show = fn; };
export const route = () => show();
export const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
// redraw the current page without jumping back to the top (after moving puzzles between folders)
export const refresh = () => { const y = scrollY; route(); scrollTo(0, y); };
