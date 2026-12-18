import { formatDuration } from '../../route/tracking';
import { travelDuration } from '../../modes/travelTime';
import type { RouteTimes } from '../../modes/travelTime';
import type { Mode } from '../../modes/modeTransitions';

/**
 * The destination card's second time (NAV-15): the main line shows the current mode, this shows the
 * other one ("6 min on foot" while biking, "2 min by bike" otherwise).
 */
export function otherModeTime(route: RouteTimes, mode: Mode): string {
  return mode === 'bike'
    ? `${formatDuration(travelDuration(route, 'walk'))} on foot`
    : `${formatDuration(travelDuration(route, 'bike'))} by bike`;
}

/** Label of the fly-over skip button: the Esc hint only where there is a keyboard (MOB-09). */
export function skipLabel(touch: boolean): string {
  return touch ? 'Skip flyover' : 'Skip flyover (Esc)';
}
