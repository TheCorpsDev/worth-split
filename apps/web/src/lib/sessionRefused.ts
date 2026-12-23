/**
 * Sent when any request finds the session closed (expired, or ended from
 * another device): `App` then checks it and asks for the password, instead of
 * leaving a screen where every action fails.
 */
export const SESSION_REFUSED='worth-split:session-refused';
