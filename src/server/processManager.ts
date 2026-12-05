import { execFile, spawn, type ChildProcess } from 'node:child_process';

export interface TrackedExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  killed: boolean;
}

const activeProcesses = new Set<ChildProcess>();
let shutdownHooksInstalled = false;

export function terminateProcessTree(child: ChildProcess | null | undefined): void {
  if (!child || child.killed) return;
  const pid = child.pid;
  try {
    if (process.platform === 'win32' && typeof pid === 'number' && pid > 0) {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined);
    } else {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          if (!child.killed) child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 350).unref();
    }
  } catch {
    // ignore
  }
}

export function registerChildProcess(child: ChildProcess): void {
  installProcessShutdownHooks();
  activeProcesses.add(child);
  const cleanup = () => {
    activeProcesses.delete(child);
  };
  child.once('exit', cleanup);
  child.once('close', cleanup);
  child.once('error', cleanup);
}

export function cleanupAllChildProcesses(): void {
  for (const child of activeProcesses) {
    terminateProcessTree(child);
  }
  activeProcesses.clear();
}

export function installProcessShutdownHooks(): void {
  if (shutdownHooksInstalled) return;
  shutdownHooksInstalled = true;
  process.once('exit', cleanupAllChildProcesses);
  process.once('SIGTERM', () => {
    cleanupAllChildProcesses();
  });
  process.once('SIGINT', () => {
    cleanupAllChildProcesses();
  });
}

export function getActiveChildProcessCount(): number {
  return activeProcesses.size;
}

export function spawnTrackedStream(
  command: string,
  args: string[],
  options?: {
    signal?: AbortSignal;
    windowsHide?: boolean;
  }
): ChildProcess {
  const child = spawn(command, args, {
    shell: false,
    windowsHide: options?.windowsHide ?? true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  registerChildProcess(child);

  if (options?.signal) {
    if (options.signal.aborted) {
      terminateProcessTree(child);
    } else {
      const onAbort = () => terminateProcessTree(child);
      options.signal.addEventListener('abort', onAbort, { once: true });
      child.once('close', () => {
        options.signal?.removeEventListener('abort', onAbort);
      });
    }
  }
  return child;
}

export async function runTrackedProcess(
  command: string,
  args: string[],
  options?: {
    timeoutMs?: number;
    maxBufferBytes?: number;
    signal?: AbortSignal;
  }
): Promise<TrackedExecResult> {
  const timeoutMs = options?.timeoutMs ?? 15000;
  const maxBufferBytes = options?.maxBufferBytes ?? 16 * 1024 * 1024;

  return new Promise<TrackedExecResult>((resolve, reject) => {
    if (options?.signal?.aborted) {
      resolve({ stdout: '', stderr: 'aborted', exitCode: -1, timedOut: false, killed: true });
      return;
    }

    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    registerChildProcess(child);

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let totalStdout = 0;
    let totalStderr = 0;
    let settled = false;
    let timedOut = false;
    let killed = false;

    const finish = (code: number, err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
      if (err && totalStdout === 0 && totalStderr === 0 && !timedOut && !killed) {
        reject(err);
        return;
      }
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: code,
        timedOut,
        killed,
      });
    };

    const onAbort = () => {
      killed = true;
      terminateProcessTree(child);
    };

    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      killed = true;
      terminateProcessTree(child);
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      totalStdout += chunk.length;
      if (totalStdout <= maxBufferBytes) {
        stdoutChunks.push(chunk);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      totalStderr += chunk.length;
      if (totalStderr <= maxBufferBytes / 2) {
        stderrChunks.push(chunk);
      }
    });

    child.on('error', (err) => {
      finish(-1, err);
    });

    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : -1);
    });
  });
}
