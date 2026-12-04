import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const validator = fileURLToPath(new URL('./ValidateBpmn.java', import.meta.url));
const options = { timeout: 10_000, killSignal: 'SIGKILL' };
const legacyVersion = /^(?:java|openjdk) version "(?:1\.[1-8]|9|10)(?:\.\d+)*(?:_\d+)?(?:-[\w.-]+)?(?:\+\d+(?:-[\w.-]+)?)?"(?:\s|$)/m;

async function sourceLaunchUnavailable() {
  let stdout;
  try {
    ({ stdout } = await exec('java', [validator, '--probe'], options));
  } catch (error) {
    if (error.code === 'ENOENT') return 'java was not found.';
    if (error.code === 1 && !error.killed) {
      if (/^(?:Exception in thread "main" )?java\.lang\.InternalError: Module jdk\.compiler not in boot Layer\r?$/m.test(error.stderr)) {
        return 'The Java runtime cannot launch source files because jdk.compiler is absent from the boot layer.';
      }
      // Legacy launchers can report the source filename as a missing class in any locale.
      const version = await exec('java', ['-version'], options).catch(() => null);
      if (version && legacyVersion.test(`${version.stdout}\n${version.stderr}`)) {
        return 'Java source-file launch requires Java 11 or later.';
      }
    }
    throw error;
  }
  if (stdout.trim() !== 'ValidateBpmn source launch OK') {
    throw new Error('Unexpected output from the Java source-file probe: ' + stdout);
  }
}

export async function validateBpmnWithJaxp(schema, ...files) {
  const unavailable = await sourceLaunchUnavailable();
  if (unavailable) return unavailable;
  await exec('java', [validator, schema, ...files], options);
}
