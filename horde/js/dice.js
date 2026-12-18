// Dice: which there are, and a roll in words. Pure; the rolls themselves come from the client, inside the ROLL action.
export const DICE = [2, 4, 6, 8, 10, 12, 20];
/** How many dice one roll may have. */
export const DICE_MAX = 20;
/** What one die shows: a coin has sides rather than numbers. */
export const sideOf = (v, coin) => (coin ? (v === 1 ? 'Heads' : 'Tails') : String(v));
export const totalOf = r => r.rolls.reduce((n, v) => n + v, 0);
/** "rolls 2d6: 3 and 5, 8 in all", "flips a coin: heads". `r`: { die, rolls, coin }; `you`: for "You roll…". */
export function rollWords({ die, rolls, coin }, you = false) {
  const n = rolls.length, each = rolls.map(v => sideOf(v, coin).toLowerCase()), list = n > 1 ? `${each.slice(0, -1).join(', ')} and ${each.at(-1)}` : each[0];
  if (coin) return `flip${you ? '' : 's'} ${n > 1 ? `${n} coins` : 'a coin'}: ${list}`;
  return `roll${you ? '' : 's'} ${n > 1 ? n : 'a '}d${die}: ${list}${n > 1 ? `, ${totalOf({ rolls })} in all` : ''}`;
}
