import type { ReactNode } from 'react';
import type { Recording } from '@/lib/bbb/types';
import type { ExportOptions } from '@/lib/render/options';

interface Props {
  recording: Recording;
  value: ExportOptions;
  onChange: (next: ExportOptions) => void;
  disabled?: boolean;
}

export function OptionsForm({ recording, value, onChange, disabled }: Props) {
  const set = <K extends keyof ExportOptions>(key: K, v: ExportOptions[K]) => onChange({ ...value, [key]: v });
  const hasChat = recording.chat.length > 0;

  return (
    <fieldset className="options" disabled={disabled}>
      <Group title="Video">
        <Radio
          name="mode"
          options={[
            ['slides', 'Slides + audio'],
            ['webcam', 'Slides + audio + webcam'],
          ]}
          value={value.includeWebcam ? 'webcam' : 'slides'}
          onChange={(v) => set('includeWebcam', v === 'webcam')}
        />
        {value.includeWebcam && (
          <>
            <Select
              label="Webcam position"
              value={value.webcamPosition}
              options={[
                ['bottom-right', 'Bottom right'],
                ['bottom-left', 'Bottom left'],
                ['top-right', 'Top right'],
                ['top-left', 'Top left'],
                ['side', 'Sidebar'],
              ]}
              onChange={(v) => set('webcamPosition', v)}
            />
            {value.webcamPosition !== 'side' && (
              <Range
                label="Webcam size"
                min={0.12}
                max={0.4}
                step={0.01}
                value={value.webcamSize}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => set('webcamSize', v)}
              />
            )}
          </>
        )}
      </Group>

      <Group title="Chat">
        <Check
          label={hasChat ? 'Show chat messages' : 'Show chat messages (none in this recording)'}
          checked={value.includeChat}
          onChange={(v) => set('includeChat', v)}
        />
        {value.includeChat && (
          <>
            <Select
              label="Style"
              value={value.chatStyle}
              options={[
                ['overlay', 'Overlay (fades out)'],
                ['sidebar', 'Sidebar'],
              ]}
              onChange={(v) => set('chatStyle', v)}
            />
            {value.chatStyle === 'overlay' && (
              <Range
                label="Message lifetime"
                min={0}
                max={120}
                step={5}
                value={value.chatLifetime}
                format={(v) => (v === 0 ? 'forever' : `${v}s`)}
                onChange={(v) => set('chatLifetime', v)}
              />
            )}
            <Range
              label="Text size"
              min={0.7}
              max={1.6}
              step={0.05}
              value={value.chatFontScale}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => set('chatFontScale', v)}
            />
          </>
        )}
        {(value.includeChat || value.webcamPosition === 'side') && (
          <Select
            label="Chat / sidebar side"
            value={value.side}
            options={[
              ['left', 'Left'],
              ['right', 'Right'],
            ]}
            onChange={(v) => set('side', v)}
          />
        )}
      </Group>

      <Group title="Presentation">
        <Check label="Whiteboard annotations" checked={value.includeAnnotations} onChange={(v) => set('includeAnnotations', v)} />
        <Check label="Presenter cursor" checked={value.includeCursor} onChange={(v) => set('includeCursor', v)} />
        <Check
          label="Screen sharing"
          checked={value.includeDeskshare}
          onChange={(v) => set('includeDeskshare', v)}
        />
      </Group>

      <Group title="Output">
        <Select
          label="Resolution"
          value={String(value.height)}
          options={[
            ['720', '720p'],
            ['1080', '1080p'],
          ]}
          onChange={(v) => set('height', Number(v) as ExportOptions['height'])}
        />
        <Select
          label="Frame rate"
          value={String(value.fps)}
          options={[
            ['10', '10 fps (smallest)'],
            ['15', '15 fps'],
            ['24', '24 fps'],
            ['30', '30 fps'],
          ]}
          onChange={(v) => set('fps', Number(v))}
        />
        <Select
          label="Format"
          value={value.format}
          options={[
            ['mp4', 'MP4'],
            ['webm', 'WebM'],
          ]}
          onChange={(v) => set('format', v)}
        />
      </Group>
    </fieldset>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="group">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Radio<T extends string>(props: {
  name: string;
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="radio">
      {props.options.map(([v, label]) => (
        <label key={v} className="check">
          <input type="radio" name={props.name} checked={props.value === v} onChange={() => props.onChange(v)} />
          {label}
        </label>
      ))}
    </div>
  );
}

function Select<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Range(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="field">
      <span>
        {props.label} <em>{props.format(props.value)}</em>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}
