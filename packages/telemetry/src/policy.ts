/**
 * E6 has no analytics or error-report collector, and none is planned for release 1. Product analytics and error
 * reports are cut, not made optional: with this off, no client, report queue or transport is created, whatever the
 * user's choice or the build variant. Turning it on later is a new decision with its own collector, not a switch.
 */
export const ANALYTICS_AVAILABLE = false;
