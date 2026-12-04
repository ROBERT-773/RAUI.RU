import { mediaHref } from '../lib/listing-external-media';
import {
  serviceLabels,
  specializationLabels,
  type ProfessionalFields,
} from '../lib/professional-directory';

export function ProfessionalFacts({
  profile,
  regions,
}: {
  profile: ProfessionalFields & { kind: 'agent' | 'agency' };
  regions?: { code: string; name: string }[];
}) {
  const districts = profile.districts?.map(({ regionCode, name }) => {
    const region = regions?.find((item) => item.code === regionCode);
    return region ? name + ' (' + region.name + ')' : name;
  });
  const facts = [
    [profile.kind === 'agency' ? 'О компании' : 'О себе', profile.about],
    [
      'Услуги',
      profile.services?.map((value) => serviceLabels[value]).join(', '),
    ],
    [
      'Специализация',
      profile.specializations
        ?.map((value) => specializationLabels[value])
        .join(', '),
    ],
    ['Адрес офиса', profile.officeAddresses?.join('; ')],
    ['Районы работы', districts?.join(', ')],
    ['ИНН агентства', profile.kind === 'agency' ? profile.publicInn : null],
  ].filter(([, value]) => value);
  const website =
    profile.kind === 'agency' ? mediaHref(profile.websiteUrl) : undefined;
  if (facts.length === 0 && !website) return null;
  return (
    <dl>
      {website && (
        <div>
          <dt>Сайт агентства</dt>
          <dd>
            <a href={website} rel="noopener noreferrer" target="_blank">
              {new URL(website).host}
            </a>
          </dd>
        </div>
      )}
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
