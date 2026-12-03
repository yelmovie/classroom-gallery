export const MAX_STROKES = 160;
export const MAX_POINTS = 6000;
export const MIN_PEN_WIDTH = 1;
export const MAX_PEN_WIDTH = 32;

export function hasArtworkMessage(value) {
  return typeof value === 'string' && /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);
}
