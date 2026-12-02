module.exports = {
  apps: [
    {
      name: "web",
      cwd: "./app",
      script: "npm",
      args: "run dev",
      watch: false,
      autorestart: true,
    },
    {
      name: "worker",
      cwd: "./worker",
      script: "npm",
      args: "run dev",
      watch: false,
      autorestart: true,
      // Graceful shutdown matters here — the worker owns live browser sessions.
      // Never tune this so aggressively that context.close() gets cut off mid-flush.
      kill_timeout: 15000,
    },
  ],
};
