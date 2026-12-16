import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  type Actor,
  CurrentActor,
  parse,
  Public,
  uuid,
} from '../../common/security';
import { Database, type Sql } from '../database/database';
import { uploadSchema, validateImage } from '../media/media';
import { ObjectStorage } from '../media/storage';
import { Organizations } from '../organizations/organizations';
import {
  canManagePersonalCard,
  visibleProfessionals,
} from './public-profile-visibility';
import {
  type CertificateDocument,
  prepareProfessionalCertificate,
  professionalCertificateInput,
  professionalCertificateVisibility,
} from './certificate-files';

export const professionalImageInput = uploadSchema
  .pick({ filename: true, mime: true, base64: true })
  .extend({ expectedImageId: uuid.nullable() })
  .strict();
const objectKey = (imageId: string) => `profile-images/${imageId}.webp`;
type Profile = { id: string; imageId: string | null };
type CertificateFile = {
  image: Buffer | null;
  objectKey: string | null;
  mediaType: CertificateDocument['mediaType'];
};
const certificateFileFields = `c.image,c.object_key AS "objectKey",c.media_type AS "mediaType"`;
const certificateDocumentFields = `id,published,media_type AS "mediaType",title`;

@Injectable()
export class ProfessionalProfileImages {
  constructor(
    private readonly db: Database,
    private readonly organizations: Organizations,
    private readonly storage: ObjectStorage,
  ) {}

  private async editor(
    sql: Sql,
    actor: Actor,
    agencyId?: string,
  ): Promise<Profile> {
    // Match the profile editor's user → organization → membership → profile lock order.
    const [user] = await this.db.rows<{ role: string }>(
      `SELECT role FROM users WHERE id=$1 AND active
       AND (registration_approval_state='approved' OR
            ($2::boolean AND role='agent' AND registration_approval_state='pending'))
       FOR SHARE`,
      [actor.id, !agencyId],
      sql,
    );
    if (
      !user ||
      (!agencyId &&
        !(await canManagePersonalCard(sql, { id: actor.id, role: user.role })))
    )
      throw new ForbiddenException();
    if (agencyId) {
      const permission = await this.organizations.permission(
        actor,
        agencyId,
        true,
        sql,
      );
      if (permission.kind !== 'agency') throw new ForbiddenException();
    }
    const column = agencyId ? 'agency_id' : 'agent_id';
    const [row] = await this.db.rows<Profile>(
      `SELECT id,image_id AS "imageId" FROM public_professional_profiles WHERE ${column}=$1 FOR UPDATE`,
      [agencyId ?? actor.id],
      sql,
    );
    if (!row) throw new NotFoundException('Сначала сохраните профиль.');
    return row;
  }

  private expectImage(profile: Profile, version: string | null) {
    if (profile.imageId !== version)
      throw new ConflictException(
        'Изображение уже изменилось. Обновите профиль.',
      );
  }

  async upload(actor: Actor, body: unknown, agencyId?: string) {
    const input = parse(professionalImageInput, body);
    await this.db.transaction(async (sql) =>
      this.expectImage(
        await this.editor(sql, actor, agencyId),
        input.expectedImageId,
      ),
    );
    const original = Buffer.from(input.base64, 'base64');
    await validateImage(original, input.mime, input.filename);
    const bytes = await sharp(original, { limitInputPixels: 40_000_000 })
      .autoOrient()
      .resize({
        width: 512,
        height: 512,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer()
      .catch(() => {
        throw new BadRequestException('Не удалось прочитать изображение.');
      });
    const imageId = randomUUID();
    return this.storeProfileObject(
      imageId,
      objectKey(imageId),
      bytes,
      'image/webp',
      'Не удалось сохранить изображение.',
      () =>
        this.db.transaction(async (sql) => {
          const profile = await this.editor(sql, actor, agencyId);
          this.expectImage(profile, input.expectedImageId);
          await this.consumeProfileUpload(
            sql,
            imageId,
            'Срок загрузки истёк. Загрузите изображение повторно.',
          );
          await sql.query(
            'UPDATE public_professional_profiles SET image_id=$2 WHERE id=$1',
            [profile.id, imageId],
          );
          return { imageId };
        }),
    );
  }

  private async storeProfileObject<T>(
    id: string,
    key: string,
    bytes: Buffer,
    mediaType: CertificateDocument['mediaType'],
    failure: string,
    commit: () => Promise<T>,
  ) {
    // Reserve the new object before writing. A lost storage or commit response
    // leaves either the reference or a durable, retryable cleanup reservation.
    await this.db.rows(
      "INSERT INTO professional_photo_cleanup(media_id,object_keys,available_at) VALUES($1,$2,clock_timestamp()+interval '1 day')",
      [id, [key]],
    );
    try {
      await this.storage.put(key, bytes, mediaType).catch(() => {
        throw new ServiceUnavailableException(failure);
      });
      return await commit();
    } catch (error) {
      // On an ambiguous commit a promoted reference has no reservation to release.
      await this.db
        .rows(
          'UPDATE professional_photo_cleanup SET available_at=clock_timestamp() WHERE media_id=$1 AND NOT cleaning',
          [id],
        )
        .catch(() => console.error('profile_object_cleanup_deferred'));
      throw error;
    }
  }

  private async consumeProfileUpload(sql: Sql, id: string, expired: string) {
    const consumed = await sql.query(
      'DELETE FROM professional_photo_cleanup WHERE media_id=$1 AND NOT cleaning AND available_at>clock_timestamp()',
      [id],
    );
    if (!consumed.rowCount) throw new ConflictException(expired);
  }

  async addCertificate(actor: Actor, body: unknown, agencyId?: string) {
    const input = parse(professionalCertificateInput, body);
    await this.db.transaction((sql) => this.editor(sql, actor, agencyId));
    const { bytes, mediaType } = await prepareProfessionalCertificate(input);
    const id = randomUUID();
    const key = `profile-certificates/${id}.${mediaType === 'application/pdf' ? 'pdf' : 'webp'}`;
    return this.storeProfileObject(
      id,
      key,
      bytes,
      mediaType,
      'Не удалось сохранить сертификат.',
      () =>
        this.db.transaction(async (sql) => {
          const profile = await this.editor(sql, actor, agencyId);
          await this.consumeProfileUpload(
            sql,
            id,
            'Срок загрузки истёк. Загрузите сертификат повторно.',
          );
          const [added] = await this.db.rows<CertificateDocument>(
            `INSERT INTO professional_certificates(id,profile_id,media_type,object_key,title)
           SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM professional_certificates WHERE profile_id=$2)<10
           RETURNING ${certificateDocumentFields}`,
            [id, profile.id, mediaType, key, input.title || null],
            sql,
          );
          if (!added)
            throw new ConflictException(
              'Можно добавить до десяти сертификатов.',
            );
          return added;
        }),
    );
  }

  async setCertificateVisibility(
    actor: Actor,
    rawId: string,
    body: unknown,
    agencyId?: string,
  ) {
    const id = parse(uuid, rawId);
    const { published } = parse(professionalCertificateVisibility, body);
    return this.db.transaction(async (sql) => {
      const profile = await this.editor(sql, actor, agencyId);
      const [updated] = await this.db.rows<CertificateDocument>(
        `UPDATE professional_certificates SET published=$3 WHERE profile_id=$1 AND id=$2
         RETURNING ${certificateDocumentFields}`,
        [profile.id, id, published],
        sql,
      );
      if (!updated) throw new NotFoundException();
      return updated;
    });
  }
  async removeCertificate(actor: Actor, id: string, agencyId?: string) {
    return this.db.transaction(async (sql) => {
      const profile = await this.editor(sql, actor, agencyId);
      await sql.query(
        'DELETE FROM professional_certificates WHERE profile_id=$1 AND id=$2',
        [profile.id, parse(uuid, id)],
      );
      return { removed: true };
    });
  }
  private async serveCertificate(
    lookup: () => Promise<CertificateFile | undefined>,
    res: Response,
  ) {
    const file = await lookup();
    if (!file) throw new NotFoundException();
    let bytes = file.image;
    if (file.objectKey) {
      try {
        bytes = await this.storage.get(file.objectKey);
      } catch {
        if (!(await lookup())) throw new NotFoundException();
        throw new ServiceUnavailableException(
          'Сертификат временно недоступен.',
        );
      }
      // Recheck because storage may have returned after deletion, hiding or loss of access.
      if (!(await lookup())) throw new NotFoundException();
    }
    if (!bytes?.length)
      throw new ServiceUnavailableException('Сертификат временно недоступен.');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (file.mediaType === 'application/pdf')
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="certificate.pdf"',
      );
    res.type(file.mediaType).send(bytes);
  }

  ownerCertificate(
    actor: Actor,
    rawId: string,
    res: Response,
    agencyId?: string,
  ) {
    const id = parse(uuid, rawId);
    return this.serveCertificate(
      () =>
        this.db.transaction(async (sql) => {
          const profile = await this.editor(sql, actor, agencyId);
          const [file] = await this.db.rows<CertificateFile>(
            `SELECT ${certificateFileFields} FROM professional_certificates c WHERE c.profile_id=$1 AND c.id=$2`,
            [profile.id, id],
            sql,
          );
          return file;
        }),
      res,
    );
  }

  certificate(id: string, certificate: string, res: Response) {
    const args = [parse(uuid, id), parse(uuid, certificate)];
    return this.serveCertificate(
      async () =>
        (
          await this.db.rows<CertificateFile>(
            `SELECT ${certificateFileFields} FROM professional_certificates c
         WHERE c.id=$2 AND c.published AND EXISTS(SELECT 1 ${visibleProfessionals} AND p.id=$1 AND p.id=c.profile_id)`,
            args,
          )
        )[0],
      res,
    );
  }

  async remove(actor: Actor, id: string, agencyId?: string) {
    const version = parse(uuid, id);
    return this.db.transaction(async (sql) => {
      const profile = await this.editor(sql, actor, agencyId);
      this.expectImage(profile, version);
      await sql.query(
        'UPDATE public_professional_profiles SET image_id=NULL WHERE id=$1',
        [profile.id],
      );
      return { imageId: null };
    });
  }

  private async image(
    id: string,
    allowed: () => Promise<boolean>,
    res: Response,
  ) {
    if (!(await allowed())) throw new NotFoundException();
    let bytes: Buffer;
    try {
      bytes = await this.storage.get(objectKey(id));
    } catch {
      if (!(await allowed())) throw new NotFoundException();
      throw new ServiceUnavailableException('Изображение временно недоступно.');
    }
    // Visibility can change during remote storage access.
    if (!(await allowed())) throw new NotFoundException();
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(bytes);
  }
  content(actor: Actor, id: string, res: Response, agencyId?: string) {
    const version = parse(uuid, id);
    return this.image(
      version,
      () =>
        this.db.transaction(
          async (sql) =>
            (await this.editor(sql, actor, agencyId)).imageId === version,
        ),
      res,
    );
  }
  publicContent(id: string, version: string, res: Response) {
    const args = [parse(uuid, id), parse(uuid, version)];
    return this.image(
      args[1]!,
      async () =>
        (
          await this.db.rows(
            `SELECT 1 ${visibleProfessionals} AND p.id=$1 AND p.image_id=$2 LIMIT 1`,
            args,
          )
        ).length > 0,
      res,
    );
  }
}

@Controller('v1/search')
export class ProfessionalProfileImageController {
  constructor(private readonly images: ProfessionalProfileImages) {}
  @Put(['professional-profile/image', 'professional-profile/agency/:id/image'])
  upload(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Param('id') agencyId?: string,
  ) {
    return this.images.upload(actor, body, agencyId);
  }
  @Delete([
    'professional-profile/image/:imageId',
    'professional-profile/agency/:id/image/:imageId',
  ])
  remove(
    @CurrentActor() actor: Actor,
    @Param('imageId') id: string,
    @Param('id') agencyId?: string,
  ) {
    return this.images.remove(actor, id, agencyId);
  }
  @Get([
    'professional-profile/image/:imageId',
    'professional-profile/agency/:id/image/:imageId',
  ])
  content(
    @CurrentActor() actor: Actor,
    @Param('imageId') id: string,
    @Res() res: Response,
    @Param('id') agencyId?: string,
  ) {
    return this.images.content(actor, id, res, agencyId);
  }
  @Post([
    'professional-profile/certificates',
    'professional-profile/agency/:agencyId/certificates',
  ])
  addCertificate(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
    @Param('agencyId') agencyId?: string,
  ) {
    return this.images.addCertificate(actor, body, agencyId);
  }
  @Patch([
    'professional-profile/certificates/:cert',
    'professional-profile/agency/:agencyId/certificates/:cert',
  ])
  setCertificateVisibility(
    @CurrentActor() actor: Actor,
    @Param('cert') cert: string,
    @Body() body: unknown,
    @Param('agencyId') agencyId?: string,
  ) {
    return this.images.setCertificateVisibility(actor, cert, body, agencyId);
  }
  @Get([
    'professional-profile/certificates/:cert',
    'professional-profile/agency/:agencyId/certificates/:cert',
  ])
  ownerCertificate(
    @CurrentActor() actor: Actor,
    @Param('cert') cert: string,
    @Res() res: Response,
    @Param('agencyId') agencyId?: string,
  ) {
    return this.images.ownerCertificate(actor, cert, res, agencyId);
  }
  @Delete([
    'professional-profile/certificates/:cert',
    'professional-profile/agency/:agencyId/certificates/:cert',
  ])
  removeCertificate(
    @CurrentActor() actor: Actor,
    @Param('cert') cert: string,
    @Param('agencyId') agencyId?: string,
  ) {
    return this.images.removeCertificate(actor, cert, agencyId);
  }
  @Public()
  @Get('professionals/:id/certificates/:cert')
  certificate(
    @Param('id') id: string,
    @Param('cert') cert: string,
    @Res() res: Response,
  ) {
    return this.images.certificate(id, cert, res);
  }
  @Public()
  @Get('professionals/:id/image/:imageId')
  publicImage(
    @Param('id') id: string,
    @Param('imageId') version: string,
    @Res() res: Response,
  ) {
    return this.images.publicContent(id, version, res);
  }
}
