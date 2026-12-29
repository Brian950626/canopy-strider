/** What only Windows can do for the sync: a notification, and the Task Scheduler. Both through the PowerShell that every Windows has. */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { spawnSync } from 'node:child_process';
// @ts-expect-error see above
import { env, platform } from 'node:process';

export const onWindows = platform === 'win32';

/** Long enough for a slow start of PowerShell, and an end to one that hangs. */
const LIMIT_MS = 60_000;

/** The values reach the script as environment variables, so that nothing in them can be taken for code. Any error ends it, and only an error. */
export function powershell(script: string, values: Record<string, string>): { ok: boolean; out: string } {
  const setup = "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8;";
  const done = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${setup} ${script}; exit 0`], { encoding: 'utf8', timeout: LIMIT_MS, windowsHide: true, env: { ...env, ...values } });
  const ok = done.status === 0;
  return { ok, out: ((ok ? done.stdout : done.stderr || done.error?.message) ?? '').trim() };
}

/** Windows shows notifications only for programs it knows, so this one goes out in PowerShell's name. A new one takes the place of the last. */
const TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$text.Item(0).AppendChild($xml.CreateTextNode($env:SYNC_TITLE)) | Out-Null
$text.Item(1).AppendChild($xml.CreateTextNode($env:SYNC_TEXT)) | Out-Null
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$toast.Tag = 'canopy-strider-sync'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast)`;

export function notify(title: string, text: string): boolean {
  return onWindows && powershell(TOAST, { SYNC_TITLE: title, SYNC_TEXT: text }).ok;
}
