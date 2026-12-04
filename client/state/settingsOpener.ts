let openSettingsFn: (() => void) | null = null;

export function bindSettingsOpener(fn: (() => void) | null): void {
  openSettingsFn = fn;
}

export function openThreadMapSettings(): void {
  openSettingsFn?.();
}
