// What counts as a phone (spec: "Phone screen layout"). theme.css,
// panel.css and the keyboard repeat these strings in their @media rules.

/** A narrow screen, or a touch screen at most 500 px tall (a phone turned sideways is ~900 px wide). */
export const PHONE_QUERY = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';

/** A phone in landscape: the keyboard goes beside the sheet instead of under it. */
export const PHONE_LANDSCAPE_QUERY = '(pointer: coarse) and (orientation: landscape) and (max-height: 500px)';

export const isPhoneScreen = (): boolean => matchMedia(PHONE_QUERY).matches;
