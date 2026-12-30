import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { loadConfig } from '../../config';
export const listingMapping = {
  settings: {
    analysis: {
      filter: {
        raui_synonyms: { type: 'synonym', synonyms: ['квартира, апартаменты'] },
      },
      analyzer: {
        raui_text: {
          tokenizer: 'standard',
          filter: [
            'lowercase',
            'raui_synonyms',
            'russian_stop',
            'russian_stemmer',
          ],
        },
      },
      normalizer: { fold: { type: 'custom', filter: ['lowercase'] } },
    },
  },
  mappings: {
    dynamic: 'strict',
    properties: {
      id: { type: 'keyword' },
      title: { type: 'text', analyzer: 'raui_text' },
      description: { type: 'text', analyzer: 'raui_text' },
      address: { type: 'text', analyzer: 'raui_text' },
      street_sort: { type: 'keyword' },
      category: { type: 'keyword' },
      deal_type: { type: 'keyword' },
      sale_type: { type: 'keyword' },
      house_offer: { type: 'keyword' },
      commercial_lease_type: { type: 'keyword' },
      prepayment: { type: 'keyword' },
      long_rent_duration: { type: 'keyword' },
      move_in_amount: { type: 'double' },
      no_commission: { type: 'boolean' },
      availability_confirmed_at: { type: 'date' },
      new_build_completion_status: { type: 'keyword' },
      new_build_completion_year: { type: 'integer' },
      new_build_finish: { type: 'keyword' },
      new_build_sale_contract: { type: 'keyword' },
      has_photos: { type: 'boolean' },
      region_code: { type: 'keyword' },
      locality: { type: 'keyword' },
      district: { type: 'keyword' },
      seller_type: { type: 'keyword' },
      developer_id: { type: 'keyword' },
      complex_id: { type: 'keyword' },
      source_type: { type: 'keyword' },
      price: { type: 'double' },
      price_per_m2: { type: 'double' },
      area: { type: 'double' },
      published_at: { type: 'date' },
      bonus_bumped_at: { type: 'date' },
      location: { type: 'geo_point' },
      attributes: {
        type: 'nested',
        properties: {
          code: { type: 'keyword' },
          number: { type: 'double' },
          keyword: { type: 'keyword' },
          boolean: { type: 'boolean' },
        },
      },
    },
  },
};
// Built-in Russian analyzer's components must be declared for custom analyzers.
Object.assign(listingMapping.settings.analysis.filter, {
  russian_stop: { type: 'stop', stopwords: '_russian_' },
  russian_stemmer: { type: 'stemmer', language: 'russian' },
});
@Injectable()
export class SearchIndex {
  readonly config = loadConfig();
  readonly alias = this.config.OPENSEARCH_ALIAS;
  async request(path: string, method = 'GET', body?: unknown) {
    try {
      const response = await fetch(this.config.OPENSEARCH_URL + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.OPENSEARCH_TOKEN
            ? { Authorization: 'Bearer ' + this.config.OPENSEARCH_TOKEN }
            : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('search_status_' + response.status);
      return (await response.json()) as Record<string, unknown>;
    } catch {
      throw new ServiceUnavailableException('Search temporarily unavailable');
    }
  }
  async exists() {
    try {
      await this.request('/' + this.alias);
      return true;
    } catch {
      return false;
    }
  }
  async initialize() {
    if (await this.exists()) {
      // Expand existing strict mappings before workers emit the new field.
      await this.request('/' + this.alias + '/_mapping', 'PUT', {
        properties: {
          sale_type: listingMapping.mappings.properties.sale_type,
          house_offer: listingMapping.mappings.properties.house_offer,
          commercial_lease_type:
            listingMapping.mappings.properties.commercial_lease_type,
          prepayment: listingMapping.mappings.properties.prepayment,
          long_rent_duration:
            listingMapping.mappings.properties.long_rent_duration,
          move_in_amount: listingMapping.mappings.properties.move_in_amount,
          no_commission: listingMapping.mappings.properties.no_commission,
          availability_confirmed_at:
            listingMapping.mappings.properties.availability_confirmed_at,
          new_build_completion_status:
            listingMapping.mappings.properties.new_build_completion_status,
          new_build_completion_year:
            listingMapping.mappings.properties.new_build_completion_year,
          new_build_finish: listingMapping.mappings.properties.new_build_finish,
          new_build_sale_contract:
            listingMapping.mappings.properties.new_build_sale_contract,
          has_photos: listingMapping.mappings.properties.has_photos,
          region_code: listingMapping.mappings.properties.region_code,
          street_sort: listingMapping.mappings.properties.street_sort,
          developer_id: listingMapping.mappings.properties.developer_id,
          complex_id: listingMapping.mappings.properties.complex_id,
          bonus_bumped_at: listingMapping.mappings.properties.bonus_bumped_at,
        },
      });
      return;
    }
    const name = this.alias + '-v3-' + Date.now();
    await this.request('/' + name, 'PUT', listingMapping);
    await this.request('/_aliases', 'POST', {
      actions: [
        { add: { index: name, alias: this.alias, is_write_index: true } },
      ],
    });
  }
  async write(
    id: string,
    revision: string,
    document: unknown,
    target = this.alias,
  ) {
    // Tombstones preserve external versions and prevent an old retry resurrecting a removed document.
    const payload = document ?? {
      id,
      title: '',
      description: '',
      address: '',
      category: '__deleted',
    };
    // Map queries read the sorted keyword instead of loading the stored _id.
    if (typeof payload !== 'object' || !('id' in payload) || payload.id !== id)
      throw new Error('Search document ID mismatch');
    const path =
      '/' +
      target +
      '/_doc/' +
      id +
      '?version_type=external_gte&version=' +
      revision +
      '&refresh=false';
    await this.request(path, 'PUT', payload);
  }
}
