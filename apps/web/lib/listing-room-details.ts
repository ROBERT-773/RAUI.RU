export type RoomDetail = { area?: number; layout?: 'isolated' | 'passage' };

export const roomLayoutLabels = {
  isolated: 'Изолированная',
  passage: 'Проходная',
} as const;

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
