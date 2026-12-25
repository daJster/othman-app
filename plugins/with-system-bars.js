const { withAndroidStyles } = require('@expo/config-plugins');

/**
 * Let the app paint the system bar areas.
 *
 * Android 10+ draws a contrast scrim behind the navigation bar when the bar is
 * transparent, and that scrim follows the *system* theme. The app pins its own
 * theme, so a phone in light mode with the app in dark mode showed a white
 * strip under the tab bar — the "white edges" that made every page look like it
 * ended early. Turning the enforcement off leaves the bar transparent, and the
 * app's own ground (the root view, painted from the theme token) fills it.
 *
 * The status bar's contrast is turned off for the same reason: it is already
 * transparent and the app paints behind it.
 *
 * This is a resource-level change, so it is applied by `expo prebuild` rather
 * than at runtime; the JS side cannot disable a system scrim.
 */
module.exports = function withSystemBars(config) {
  return withAndroidStyles(config, (cfg) => {
    const resources = cfg.modResults.resources;
    const theme = (resources.style ?? []).find(
      (style) => style.$?.name === 'AppTheme',
    );

    if (!theme) return cfg;

    theme.item = theme.item ?? [];

    const setItem = (name, value) => {
      const existing = theme.item.find((item) => item.$?.name === name);

      if (existing) {
        existing._ = value;
      } else {
        theme.item.push({ _: value, $: { name } });
      }
    };

    setItem('android:enforceNavigationBarContrast', 'false');
    setItem('android:enforceStatusBarContrast', 'false');

    return cfg;
  });
};
