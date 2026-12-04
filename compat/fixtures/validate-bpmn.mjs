import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const validator = fileURLToPath(new URL('./ValidateBpmn.java', import.meta.url));
const options = { timeout: 10_000, killSignal: 'SIGKILL' };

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
      // Legacy launchers treat the source filename as a main class name.
      const lines = error.stderr.split(/\r?\n/);
      if ([validator, validator.replaceAll('/', '.')].some(name => lines.includes(`Error: Could not find or load main class ${name}`))) {
        const version = await exec('java', ['-version'], options);
        if (/^(?:java|openjdk) version "(?:1\.[1-8]|9|10)(?=[._+\-" ])/m.test(version.stderr)) {
          return 'Java source-file launch requires Java 11 or later.';
        }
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
