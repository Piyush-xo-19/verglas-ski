// Names that everybody can read: what is left of one after tidying, and whether it can go on a public board.

/** letters, figures and a little punctuation, fourteen at most */
export const tidy = s => [...String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ' ').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim()].slice(0, 14).join('').trim();

// Kept short on purpose. IN counts anywhere in a name, ALONE only as a word of its own, so that ordinary names stay possible.
const IN = 'fuck motherf nigger nigga faggot whore slut bitch rapist hitler heilh chutiy madarcho madharcho bhencho behencho bhench bhosdi bhosad gaandu randik lavde lawde'.split(' ');
const ALONE = 'cunt fag rape cum dick cock pussy porn nazi kkk isis gandu gand randi lund lauda loda lodu chod chut jhant bkl mkc shit penis vagina puta puto kike spic chink tranny retard'.split(' ');
const LOOK = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };
const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[0134578]/g, c => LOOK[c]), once = s => s.replace(/(.)\1+/g, '$1');
export function decent(name) {
  const p = plain(name), all = p.replace(/[^a-z]/g, ''), words = [...p.split(/[^a-z]+/), ...plain(name.replace(/([a-z])([A-Z])/g, '$1 $2')).split(/[^a-z]+/), all];
  return !IN.some(w => all.includes(w) || once(all).includes(once(w))) && !ALONE.some(w => words.some(q => q === w || q === w + 's'));
}
