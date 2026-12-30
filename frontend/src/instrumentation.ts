/** Next runs this once, before the server takes requests. The public pages work without most settings, so it only warns. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { configurationProblems } = await import("@server/config");
  for (const problem of configurationProblems(process.env)) console.error("Check the server settings: " + problem + ".");
}
