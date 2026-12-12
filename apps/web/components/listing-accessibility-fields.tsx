import { useId } from 'react';
import {
  accessibilityFieldLabels,
  accessibilityGroups,
  accessibilityLegend,
  accessibilityWidthLabels,
} from '../lib/listing-accessibility';
import type { FieldIssues } from '../lib/listing-form-validation';
import type { PropertyField } from './listing-property-fields';
import styles from './listing-checklist.module.css';

export default function ListingAccessibilityFields({
  fields,
  attributes,
  issues,
  onFieldChange,
}: {
  fields: readonly PropertyField[];
  attributes: Record<string, unknown>;
  issues: FieldIssues;
  onFieldChange?: ((code: string, value: string) => void) | undefined;
}) {
  const id = useId();
  if (!fields.length) return null;
  return (
    <fieldset className={styles.accessibilityFields}>
      <legend>{accessibilityLegend}</legend>
      {accessibilityGroups.map(({ key, label, codes, hint }) => {
        const groupFields = fields.filter(({ code }) => codes.includes(code));
        if (!groupFields.length) return null;
        const hintId = hint ? id + '-' + key : undefined;
        return (
          <fieldset key={key} className={styles.accessibilityGroup}>
            <legend>{label}</legend>
            {hint && (
              <p className={styles.accessibilityHint} id={hintId}>
                {hint}
              </p>
            )}
            <div className={styles.accessibilityGrid}>
              {groupFields.map((field) => {
                const value = String(attributes[field.code] ?? '');
                const error = issues[field.code];
                const errorId = id + '-' + field.code;
                return (
                  <div key={field.code}>
                    <label>
                      {accessibilityFieldLabels[field.code] ?? field.name}
                      <select
                        name={field.code}
                        aria-invalid={Boolean(error) || undefined}
                        aria-describedby={
                          [hintId, error && errorId]
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                        {...(onFieldChange
                          ? {
                              value,
                              onChange: (event) =>
                                onFieldChange(field.code, event.target.value),
                            }
                          : { defaultValue: value })}
                      >
                        <option value="">Не знаю</option>
                        {field.kind === 'boolean' ? (
                          <>
                            <option value="true">Да</option>
                            <option value="false">Нет</option>
                          </>
                        ) : (
                          field.options.map((option) => (
                            <option key={option} value={option}>
                              {accessibilityWidthLabels[option] ?? option}
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                    {error && (
                      <small className={styles.help} id={errorId}>
                        {error}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </fieldset>
  );
}
