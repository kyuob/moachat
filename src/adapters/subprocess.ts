// Keep stdout and stderr draining concurrently, including during cancellation.
export async function runProcess(argv: string[], input: string, signal: AbortSignal, env = process.env, cwd?: string) {
  signal.throwIfAborted();
  const child = Bun.spawn(argv, {
    env, cwd, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe",
  });
  let force: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    child.kill("SIGTERM");
    force = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
    }, 500);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    const [code, stdout, stderr] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
    ]);
    signal.throwIfAborted();
    return { code, stdout: stdout.trim(), stderr };
  } finally {
    clearTimeout(force);
    signal.removeEventListener("abort", stop);
  }
}
