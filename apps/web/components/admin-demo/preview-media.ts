export const endpoint = '/api/admin-preview';
export const photoUrl = (name: string) =>
  '/api/admin-preview?photo=' + encodeURIComponent(name);
const faces: Record<string, number> = {
  Роберт: 1,
  'Мария Соколова': 5,
  'Дмитрий Волков': 6,
  'Ирина Белова': 2,
  'Анна Крылова': 8,
  'Михаил Лебедев': 4,
  'Ольга Морозова': 7,
  'Алексей Орлов': 11,
  'Павел Власов': 9,
  'Елена Кузнецова': 0,
  'Алина Миронова': 10,
};

export const previewMedia = {
  photoUrl,
  portrait(name: string) {
    const n = Object.hasOwn(faces, name) ? faces[name] : undefined;
    if (n === undefined) return;
    return {
      backgroundImage: 'url(/admin-demo-portraits.webp)',
      backgroundPosition:
        ((n % 4) * 100) / 3 + '% ' + Math.floor(n / 4) * 50 + '%',
    };
  },
};
