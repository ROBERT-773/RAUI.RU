export type RoomDetail = { area?: number; layout?: 'isolated' | 'passage' };

export const roomLayoutLabels = {
  isolated: 'Изолированная',
  passage: 'Проходная',
} as const;

export function roomAreaSummary(
  rooms: readonly RoomDetail[],
  kitchen: string | undefined,
  bathroom: string | undefined,
  total: string,
) {
  const area = (value: string | undefined) => {
    const number = Number(value?.replace(',', '.'));
    return Number.isFinite(number) && number > 0 ? number : 0;
  };
  const rounded = (value: number) => Math.round(value * 100) / 100 || 0;
  const roomSum = rooms.reduce((sum, room) => sum + (room.area ?? 0), 0);
  const sum = roomSum + area(kitchen) + area(bathroom);
  const full = area(total);
  return {
    rooms: rounded(roomSum),
    sum: rounded(sum),
    remainder: full > 0 ? rounded(full - sum) : undefined,
  };
}

export function readRoomDetails(value: unknown): RoomDetail[] {
  if (typeof value !== 'string' || value.length > 2000) return [];
  try {
    const rows: unknown = JSON.parse(value);
    if (!Array.isArray(rows) || rows.length > 40) return [];
    return rows.map((row: RoomDetail | null) => {
      const { area, layout } = row ?? {};
      return {
        ...(typeof area === 'number' && area > 0 && area <= 1000 && { area }),
        ...(layout && Object.hasOwn(roomLayoutLabels, layout) && { layout }),
      };
    });
  } catch {
    return [];
  }
}
