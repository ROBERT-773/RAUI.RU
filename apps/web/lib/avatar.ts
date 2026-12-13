const palette = [
  ['#e1edfc', '#184777'],
  ['#dff2ec', '#145649'],
  ['#eee9f8', '#504079'],
  ['#f9eddb', '#704919'],
] as const;

export function avatarAppearance(name: string) {
  const initials =
    name
      .trim()
      .split(/\s+/u)
      .slice(0, 2)
      .map((word) => word.match(/\p{L}/u)?.[0] ?? '')
      .join('')
      .toLocaleUpperCase('ru') || 'Р';
  const colors =
    palette[
      Array.from(initials).reduce(
        (sum, letter) => sum + (letter.codePointAt(0) ?? 0),
        0,
      ) % palette.length
    ]!;
  return { initials, background: colors[0], color: colors[1] };
}

export function centerAvatarCrop(
  width: number,
  height: number,
  zoom: number,
  horizontal: number,
  vertical: number,
) {
  const size = Math.min(width, height) / zoom;
  return {
    x: (width - size) * horizontal,
    y: (height - size) * vertical,
    size,
  };
}
