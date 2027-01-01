/** What the harness left in ~/.claude before it was a plugin. */
export const SKILLS = ['forge', 'land', 'polish', 'calibrate'];
export const OLD_HOOKS = ['protect-tests', 'stop-check'].map((name) => `bash ~/.claude/harness/bin/${name}.sh`);

/** Every hook that runs the harness from before the plugin, also if someone wrote it in their own way. */
export function harnessHooks(settings) {
  const groups = Object.values(settings?.hooks ?? {}).flat();
  const commands = groups.flatMap((group) => group?.hooks ?? []).map((hook) => String(hook?.command ?? ''));
  return commands.filter((command) => /(?:^|[\s/"'])harness\/bin\/(?:protect-tests|stop-check)\.sh/.test(command));
}
