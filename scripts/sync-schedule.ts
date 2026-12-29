/**
 * npm run sync:on [-- 60]      npm run sync:off
 *
 * Has Windows run `npm run sync` every 30 minutes, or as many as you say, while you are logged on: on
 * battery too, and without a window. sync:off takes the task out again and leaves nothing behind.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import process from 'node:process';
import { onWindows, powershell } from './windows.ts';

const TASK = 'Canopy Strider sync';
const [USUAL, LEAST, MOST] = [30, 5, 1440]; // minutes

// No time limit, which could fall in the middle of an update: what might hang, the fetch and the notification, has a limit of its own.
const ON = `
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument '--headless cmd.exe /d /c npm run --silent sync -- --notify' -WorkingDirectory $env:SYNC_ROOT
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $env:SYNC_MINUTES)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
Register-ScheduledTask -TaskName $env:SYNC_TASK -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null`;
const OFF = `
$task = Get-ScheduledTask -TaskName $env:SYNC_TASK -ErrorAction SilentlyContinue
if ($task) { $task | Unregister-ScheduledTask -Confirm:$false; 'taken out' }`;

function schedule(want: string, every: string): string {
  if (!onWindows) throw new Error('這個指令只能在 Windows 用。其他系統請用 cron 定時執行 npm run sync。');
  const minutes = Number(every);
  if (!Number.isInteger(minutes) || minutes < LEAST || minutes > MOST) throw new Error(`間隔要是 ${LEAST} 到 ${MOST} 之間的整數（分鐘），收到的是「${every}」。`);
  const { ok, out } = powershell(want === 'on' ? ON : OFF, { SYNC_TASK: TASK, SYNC_ROOT: process.cwd(), SYNC_MINUTES: every });
  if (!ok) throw new Error(`工作排程器沒有接受：${out}`);
  if (want === 'on') return `背景檢查已啟用：每 ${minutes} 分鐘一次，一分鐘後先跑第一次。\n結果在 sync-reports/latest.md；停用：npm run sync:off。\n搬動或改名這個資料夾之後，要再執行一次 npm run sync:on。`;
  return out ? '背景檢查已停用，工作排程器裡的項目也移除了。' : '背景檢查本來就沒有啟用。';
}

const [want = '', every = String(USUAL)] = process.argv.slice(2) as string[];
try {
  console.log(schedule(want, every));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
