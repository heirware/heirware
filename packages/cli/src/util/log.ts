const color = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code: number) => (s: string) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
export const green = wrap(32);
export const red = wrap(31);
export const yellow = wrap(33);
export const dim = wrap(2);
export const bold = wrap(1);

let quiet = false;
let displayRoot: string | null = null;

/** Mute routine ✔/i/! lines (errors and steps still show). */
export function setQuiet(q: boolean): void {
  quiet = q;
}

/** Show paths under `root` as `<label>/…` (keeps drill output readable). */
export function setDisplayRoot(root: string | null, label = "drill"): void {
  displayRoot = root ? `${root}|${label}` : null;
}

function shorten(msg: string): string {
  if (!displayRoot) return msg;
  const [root, label] = displayRoot.split("|") as [string, string];
  return msg.split(root).join(label);
}

export const ok = (msg: string) => !quiet && console.log(`${green("✔")} ${shorten(msg)}`);
export const warn = (msg: string) => !quiet && console.log(`${yellow("!")} ${shorten(msg)}`);
export const fail = (msg: string) => console.error(`${red("✖")} ${shorten(msg)}`);
export const step = (msg: string) => console.log(`\n${bold(shorten(msg))}`);
export const info = (msg: string) => !quiet && console.log(`  ${dim(shorten(msg))}`);
/** Always printed, even when quiet. */
export const say = (msg: string) => console.log(shorten(msg));
