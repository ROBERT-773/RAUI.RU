import { mediaHref } from '../../lib/listing-external-media';
import {
  site,
  type ProfessionalDirectoryEntry,
  type ProfessionalSummary,
} from '../../lib/server';

export const directoryCrumbs = [
  { label: 'Главная', href: '/' },
  { label: 'Специалисты', href: '/professionals' },
];

export function profilePath(profile: ProfessionalSummary) {
  return '/professionals/' + encodeURIComponent(profile.id);
}

export function profileImage(profile: ProfessionalSummary) {
  if (!profile.imageId) return;
  return (
    site +
    '/api/v1/search' +
    profilePath(profile) +
    '/image/' +
    encodeURIComponent(profile.imageId)
  );
}

export function professionalEntity(profile: ProfessionalDirectoryEntry) {
  const url = site + profilePath(profile);
  const agency = profile.kind === 'agency';
  const image = profileImage(profile);
  // Match ProfessionalFacts. Contact reveals on individual listings are private.
  const website = agency ? mediaHref(profile.websiteUrl) : undefined;
  const offices = profile.officeAddresses?.filter((office) => office.trim());
  return {
    '@id': url + '#professional',
    '@type': agency ? ['Organization', 'RealEstateAgent'] : 'Person',
    name: profile.name,
    url,
    ...(!agency && { jobTitle: 'Агент по недвижимости' }),
    ...(image && { image }),
    ...(agency && image && { logo: image }),
    ...(website && { sameAs: website }),
    ...(offices?.length && { address: offices }),
  };
}
