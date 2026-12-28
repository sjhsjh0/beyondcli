import { actions, check, queue } from "./queue.mjs";
import { setup } from "./native.mjs";
import { demo } from "./demo.mjs";

process.umask(0o077);
try {
  const [op = "demo", ...rest] = process.argv.slice(2);
  check(!rest.length, "use_stdin");
  let result;
  if (op === "tools")
    result = {
      commands: ["demo", "tools", "status", "apply", "dots", "setup", "dots-demo"],
      common: "op id request rev",
      actions,
      dispatched: false,
      remoteWrite: false,
    };
  else if (op === "demo") result = demo();
  else if (op === "setup" || op === "dots") {
    result = { ...setup(), reason: "native_host_required",
      next: "Open a fresh Dot with the account plugin enabled and ask Set up Project K.",
      dispatched: false, remoteWrite: false };
    process.exitCode = 2;
  }
  else if (op === "dots-demo") result = (await import("./simulation.mjs")).simulate();
  else if (op === "status") result = queue(process.cwd());
  else {
    check(op === "apply", "unknown_command");
    const input = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      check(bytes <= 16384, "input_too_large");
      input.push(chunk);
    }
    result = queue(
      process.cwd(),
      JSON.parse(Buffer.concat(input).toString("utf8")),
    );
  }
  console.log(JSON.stringify(await result, null, 2));
} catch (error) {
  const reason = /^[a-z_]+$/.test(error.message)
    ? error.message
    : "invalid_request_or_storage";
  console.error(
    JSON.stringify({ error: reason, dispatched: false, remoteWrite: false }),
  );
  process.exitCode = 1;
}
