import { CheckboxField, NumberField, SelectField, type SelectOption } from '../../ui';
import type { OutputFormat } from './formats';
import { MAX_SIDE, type FormatChoice, type ResizeMode, type Settings } from './settings';

const formatOptions: readonly SelectOption<FormatChoice>[] = [
  { value: 'same', label: 'Same as input' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
  { value: 'avif', label: 'AVIF' },
];

const resizeOptions: readonly SelectOption<ResizeMode>[] = [
  { value: 'none', label: 'Keep size' },
  { value: 'fit', label: 'Fit within' },
  { value: 'percent', label: 'Percentage' },
  { value: 'exact', label: 'Exact size' },
];

export interface SettingsFormProps {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
  /** Formats the current files will be saved in, for the quality fields to show. */
  targets: ReadonlySet<OutputFormat>;
  disabled: boolean;
}

export function SettingsForm({ settings: s, onChange, targets, disabled }: SettingsFormProps) {
  const reencode = !s.stripOnly;
  const exactMissing = s.resize === 'exact' && (s.width === null || s.height === null);
  const fitMissing = s.resize === 'fit' && s.width === null && s.height === null;
  return (
    <>
      <CheckboxField
        label="Remove metadata only"
        hint="JPEG, PNG and WebP files keep their image data and color profile. Nothing is re-encoded."
        id="image-strip"
        checked={s.stripOnly}
        disabled={disabled}
        onChange={(stripOnly) => onChange({ stripOnly })}
      />
      {reencode && (
        <>
          <SelectField
            label="Format"
            id="image-format"
            value={s.format}
            options={formatOptions}
            disabled={disabled}
            hint={s.format === 'same' ? 'HEIC files are saved as JPEG.' : undefined}
            onChange={(format) => onChange({ format })}
          />
          {targets.has('jpeg') && (
            <NumberField
              label="JPEG quality"
              id="image-jpeg-quality"
              min={0}
              max={100}
              value={s.jpegQuality}
              disabled={disabled}
              onChange={(jpegQuality) => onChange({ jpegQuality })}
            />
          )}
          {targets.has('webp') && (
            <>
              {!s.webpLossless && (
                <NumberField
                  label="WebP quality"
                  id="image-webp-quality"
                  min={0}
                  max={100}
                  value={s.webpQuality}
                  disabled={disabled}
                  onChange={(webpQuality) => onChange({ webpQuality })}
                />
              )}
              <CheckboxField
                label="Lossless WebP"
                id="image-webp-lossless"
                checked={s.webpLossless}
                disabled={disabled}
                onChange={(webpLossless) => onChange({ webpLossless })}
              />
            </>
          )}
          {targets.has('avif') && (
            <div class="image-pair">
              <NumberField
                label="AVIF quality"
                id="image-avif-quality"
                min={0}
                max={100}
                value={s.avifQuality}
                disabled={disabled}
                onChange={(avifQuality) => onChange({ avifQuality })}
              />
              <NumberField
                label="AVIF speed"
                hint="0 is slowest and smallest, 10 fastest."
                id="image-avif-speed"
                min={0}
                max={10}
                value={s.avifSpeed}
                disabled={disabled}
                onChange={(avifSpeed) => onChange({ avifSpeed })}
              />
            </div>
          )}
          {targets.has('png') && (
            <NumberField
              label="PNG optimization level"
              hint="0 is fastest and 6 compresses most. PNG is always lossless."
              id="image-png-level"
              min={0}
              max={6}
              value={s.pngLevel}
              disabled={disabled}
              onChange={(pngLevel) => onChange({ pngLevel })}
            />
          )}
          <SelectField
            label="Resize"
            id="image-resize"
            value={s.resize}
            options={resizeOptions}
            disabled={disabled}
            onChange={(resize) => onChange({ resize })}
          />
          {(s.resize === 'fit' || s.resize === 'exact') && (
            <div class="image-pair">
              <NumberField
                label="Width"
                id="image-width"
                unit="px"
                nullable
                min={1}
                max={MAX_SIDE}
                value={s.width}
                disabled={disabled}
                error={exactMissing && s.width === null ? 'Enter a width.' : undefined}
                onChange={(width) => onChange({ width })}
              />
              <NumberField
                label="Height"
                id="image-height"
                unit="px"
                nullable
                min={1}
                max={MAX_SIDE}
                value={s.height}
                disabled={disabled}
                error={exactMissing && s.height === null ? 'Enter a height.' : undefined}
                onChange={(height) => onChange({ height })}
              />
            </div>
          )}
          {s.resize === 'fit' && (
            <p class="ui-hint image-under">
              {fitMissing
                ? 'Enter a width, a height or both.'
                : 'Proportions are kept. A side left empty is not limited.'}
            </p>
          )}
          {s.resize === 'exact' && (
            <p class="ui-hint image-under">The edges are cropped to keep proportions.</p>
          )}
          {s.resize === 'percent' && (
            <NumberField
              label="Percentage"
              id="image-percent"
              unit="%"
              min={1}
              max={1000}
              value={s.percent}
              disabled={disabled}
              onChange={(percent) => onChange({ percent })}
            />
          )}
          {s.resize !== 'none' && (
            <CheckboxField
              label="Allow enlarging"
              id="image-enlarge"
              checked={s.enlarge}
              disabled={disabled}
              onChange={(enlarge) => onChange({ enlarge })}
            />
          )}
        </>
      )}
    </>
  );
}
