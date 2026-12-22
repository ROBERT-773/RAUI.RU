import type { Metadata } from 'next';
import { assumesTenantFee } from '../../../lib/rental-facts';
import {
  commercialListingTypes,
  isLongRentHousing,
  rentalMoveInAmount,
} from '@raui/types/product';
import { portalPreviewImage } from '../../../components/public-page-meta';
import {
  dealLabel,
  formatListingPrice,
  localizedListingTitle,
} from '../../../lib/labels';
import { commercialLand } from '../../../lib/listing-attribute-fields';
import { listingImageAlt } from '../../../lib/listing-image-alt';
import type { PhotoScene } from '../../../lib/listing-photo-order';
import { catalogRegionByCode } from '../../../lib/region-catalog';
import { site, type Detail } from '../../../lib/server';

function text(input: string, limit: number) {
  const clean = input.trim().replace(/\s+/g, ' ');
  const chars = Array.from(clean);
  if (chars.length <= limit) return clean;
  const cut = chars.slice(0, limit - 1).join('');
  const space = cut.lastIndexOf(' ');
  return (
    (space > limit * 0.6 ? cut.slice(0, space) : cut).replace(/[,. —]+$/, '') +
    '…'
  );
}

function number(value: unknown) {
  const n =
    typeof value === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
      ? Number(value.replace(',', '.'))
      : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

const sceneNames = {
  room: 'Комната',
  kitchen: 'Кухня',
  bathroom: 'Санузел',
  hallway: 'Прихожая',
  balcony: 'Балкон',
  window_view: 'Вид из окна',
  facade: 'Фасад дома',
  entrance: 'Подъезд',
  elevator: 'Лифт',
  surroundings: 'Окрестности',
} satisfies Record<PhotoScene, string>;

function images(data: Detail, kind: 'photo' | 'floor_plan') {
  const usable = data.media.flatMap(
    ({ id, kind: mediaKind, variants, scene }) => {
      if (mediaKind !== kind || !/^[\w-]+$/.test(id)) return [];
      for (const size of ['large', 'small'] as const) {
        const file = variants[size];
        if (!file || !(file.width > 0 && file.height > 0)) continue;
        return [
          {
            id,
            scene,
            src: '/api/v1/media/' + id + '/' + size,
            width: file.width,
            height: file.height,
            ...(variants.small && {
              thumbnail: '/api/v1/media/' + id + '/small',
            }),
          },
        ];
      }
      return [];
    },
  );
  return usable.map(({ scene, ...item }, index) => ({
    ...item,
    alt: listingImageAlt(
      localizedListingTitle(data.title),
      data.property.formatted,
      index,
      usable.length,
      kind,
      kind === 'photo' &&
        typeof scene === 'string' &&
        Object.hasOwn(sceneNames, scene)
        ? sceneNames[scene]
        : undefined,
    ),
  }));
}

const commercialObjects = {
  Офис: 'офис',
  Коворкинг: 'коворкинг',
  Склад: 'склад',
  'Торговая площадь': 'торговую площадь',
  'Помещение свободного назначения': 'помещение свободного назначения',
  Здание: 'здание',
  Производство: 'производственное помещение',
  'Коммерческая земля': 'коммерческую землю',
  'Готовый бизнес': 'готовый бизнес',
  Общепит: 'помещение под общепит',
  Гостиница: 'гостиницу',
  'Стрит-ритейл': 'стрит-ритейл',
  'Помещение в БЦ': 'помещение в БЦ',
} satisfies Record<(typeof commercialListingTypes)[number], string>;

function kindFor({
  property: { category_code: category, attributes },
  houseOffer,
}: Detail) {
  switch (category) {
    case 'land':
      return ['Place', 'участок'] as const;
    case 'apartment':
    case 'secondary':
    case 'new_build':
      return ['Apartment', 'квартиру'] as const;
    case 'aparthotel':
      return ['Apartment', 'апартаменты'] as const;
    case 'room':
      return ['Room', 'комнату'] as const;
    case 'house':
      return ['House', houseOffer === 'part' ? 'часть дома' : 'дом'] as const;
    case 'townhouse':
      return ['House', 'таунхаус'] as const;
    case 'parking':
      if (attributes.parking_unit_type === 'garage')
        return ['Place', 'гараж'] as const;
      if (attributes.parking_unit_type === 'box')
        return ['Place', 'гаражный бокс'] as const;
      if (attributes.parking_unit_type === 'parking_space')
        return ['Place', 'машино-место'] as const;
      return ['Place', 'гараж или машино-место'] as const;
    case 'commercial': {
      const kind = commercialListingTypes.find(
        (value) => value === attributes.commercial_property_type,
      );
      return [
        'Place',
        kind ? commercialObjects[kind] : 'коммерческую недвижимость',
      ] as const;
    }
    default:
      return ['Place', 'недвижимость'] as const;
  }
}

export function listingPresentation(data: Detail) {
  const {
    category_code: category,
    attributes,
    latitude,
    longitude,
    locality,
    formatted,
    region_code,
  } = data.property;
  const canonical = site + '/listings/' + encodeURIComponent(data.id);
  const photos = images(data, 'photo');
  const plans = images(data, 'floor_plan');
  const cover = photos[0];
  const image = cover && site + cover.src;
  const land =
    category === 'land' ||
    (category === 'commercial' &&
      attributes.commercial_property_type === commercialLand);
  const [type, noun] = kindFor(data);
  const apartment = noun === 'квартиру';
  const rooms =
    type === 'Apartment' || type === 'House'
      ? number(attributes.rooms)
      : undefined;
  const count =
    rooms !== undefined && Number.isSafeInteger(rooms) && rooms > 0
      ? rooms
      : undefined;
  const size = number(
    category === 'room'
      ? attributes.room_area
      : land
        ? (attributes.land_area ?? attributes.area)
        : attributes.area,
  );
  const area = size && size > 0 ? size : undefined;
  const price = number(data.price);
  const cost =
    price && price > 0 ? formatListingPrice(price, data.dealType) : '';
  const subject =
    apartment && rooms === 0
      ? 'студию'
      : apartment && count
        ? count + '-комнатную квартиру'
        : noun;
  const action =
    data.dealType === 'sale'
      ? 'Купить'
      : data.dealType === 'short_rent'
        ? 'Снять посуточно'
        : 'Снять';
  const region = catalogRegionByCode(
    region_code ?? (locality === 'Москва' ? 'moscow' : null),
  );
  // Keep the locality visible before long administrative addresses. Preserve
  // street and building even if the source sends them before the city.
  const city = locality?.trim();
  const street = city
    ? formatted
        .split(',')
        .map((part) => part.trim())
        .filter(
          (part) =>
            part &&
            part !== region?.name &&
            part !== 'Россия' &&
            part.replace(/^(?:г\.?|город|городской округ)\s+/iu, '') !== city,
        )
        .join(', ')
    : formatted.trim();
  const location = [city, street].filter(Boolean).join(', ');
  const offer = [
    action + ' ' + subject,
    area && area.toLocaleString('ru-RU') + ' м²',
  ]
    .filter(Boolean)
    .join(' ');
  const where = text(location, Math.max(23, 76 - offer.length - cost.length));
  const title = [[offer, where].filter(Boolean).join(', '), cost, 'РАУИ']
    .filter(Boolean)
    .join(' — ');
  const headline = localizedListingTitle(data.title.trim()) || offer;
  const housingRent = isLongRentHousing(data.dealType, category);
  const moveIn = housingRent
    ? rentalMoveInAmount(data.price, data.rentalTerms)
    : null;
  const source =
    data.sellerType &&
    {
      owner: 'Собственник',
      agent: 'Агент',
      agency: 'Агентство',
      developer: 'Застройщик',
      other: '',
    }[data.sellerType];
  const description = text(
    [
      [dealLabel(data.dealType), text(headline, housingRent ? 36 : 62)]
        .filter(Boolean)
        .join(' — '),
      cost.replace(/\.$/, ''),
      housingRent &&
        (moveIn === null
          ? 'Сумму при заселении уточните у автора'
          : 'При заселении ' +
            moveIn.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) +
            ' ₽' +
            (data.rentalTerms?.utilitiesIncluded === true ? '' : ' без ЖКУ')),
      housingRent && source,
      moveIn !== null &&
        assumesTenantFee(data.rentalTerms) &&
        'Уточните, кто платит комиссию',
      text(location, 65),
      data.description,
    ]
      .filter(Boolean)
      .join('. '),
    160,
  );
  const metadata: Metadata = {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      locale: 'ru_RU',
      siteName: 'РАУИ',
      url: canonical,
      title,
      description,
      images: [
        cover && image
          ? {
              url: image,
              width: cover.width,
              height: cover.height,
              alt: cover.alt,
            }
          : portalPreviewImage(),
      ],
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(cover && image && { images: [{ url: image, alt: cover.alt }] }),
    },
    robots: { index: true, follow: true },
  };
  const floor = number(attributes.floor);
  const located =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0);
  const item = {
    '@type': type,
    '@id': canonical + '#property',
    name: headline,
    image,
    address: {
      '@type': 'PostalAddress',
      addressCountry: 'RU',
      addressRegion: region?.name,
      addressLocality: city || undefined,
      streetAddress: street || undefined,
    },
    ...(located && { geo: { '@type': 'GeoCoordinates', latitude, longitude } }),
    ...(type !== 'Place' && {
      numberOfRooms: count,
      ...(Number.isSafeInteger(floor) && { floorLevel: String(floor) }),
      ...(area && {
        floorSize: {
          '@type': 'QuantitativeValue',
          value: area,
          unitCode: 'MTK',
        },
      }),
    }),
    ...(type === 'Place' &&
      area && {
        additionalProperty: {
          '@type': 'PropertyValue',
          name: land ? 'Площадь участка' : 'Площадь',
          value: area,
          unitCode: 'MTK',
        },
      }),
  };
  const sale = data.dealType === 'sale';
  const structured = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: headline,
    url: canonical,
    inLanguage: 'ru-RU',
    description: data.description.trim() || description,
    image,
    mainEntity: { '@id': item['@id'] },
    offers: {
      '@type': 'Offer',
      url: canonical,
      businessFunction:
        'http://purl.org/goodrelations/v1#' + (sale ? 'Sell' : 'LeaseOut'),
      ...(cost && {
        price,
        priceCurrency: 'RUB',
        ...(!sale && {
          priceSpecification: {
            '@type': 'UnitPriceSpecification',
            price,
            priceCurrency: 'RUB',
            unitCode: data.dealType === 'short_rent' ? 'DAY' : 'MON',
          },
        }),
      }),
      itemOffered: item,
    },
  };
  return { metadata, structured, headline, region, photos, plans, land };
}
