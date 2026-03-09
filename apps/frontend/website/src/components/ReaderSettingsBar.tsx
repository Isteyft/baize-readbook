import type { ReaderSettings } from '@baize/types'

interface ReaderSettingsBarProps {
    settings: ReaderSettings
    onChange: (next: ReaderSettings) => void
}

export function ReaderSettingsBar({ settings, onChange }: ReaderSettingsBarProps) {
    return (
        <div className="settings-row">
            <label>
                字号
                <input
                    type="range"
                    min={14}
                    max={30}
                    value={settings.fontSize}
                    onChange={event =>
                        onChange({
                            ...settings,
                            fontSize: Number(event.target.value),
                        })
                    }
                />
                <span>{settings.fontSize}px</span>
            </label>
            <label>
                行高
                <input
                    type="range"
                    min={1.4}
                    max={2.4}
                    step={0.1}
                    value={settings.lineHeight}
                    onChange={event =>
                        onChange({
                            ...settings,
                            lineHeight: Number(event.target.value),
                        })
                    }
                />
                <span>{settings.lineHeight.toFixed(1)}</span>
            </label>
            <label>
                主题
                <select
                    value={settings.theme}
                    onChange={event =>
                        onChange({
                            ...settings,
                            theme: event.target.value as ReaderSettings['theme'],
                        })
                    }
                >
                    <option value="light">浅色</option>
                    <option value="paper">纸张</option>
                    <option value="dark">深色</option>
                </select>
            </label>
        </div>
    )
}
